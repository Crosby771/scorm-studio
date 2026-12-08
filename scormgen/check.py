"""Чотирирівнева перевірка SCORM-пакета.

1 — структура архіву;  2 — правила маніфесту;  3 — проходження заняття в імітованій LMS (Node.js + jsdom);
4 — сумісність і доступність (лише попередження).  Пакет із критичними зауваженнями викладачеві не видається.
"""

from __future__ import annotations
import io, json, posixpath, shutil, subprocess, tempfile, time, zipfile
from dataclasses import dataclass, field
from pathlib import Path
from lxml import etree

HERE = Path(__file__).parent
PRESET_ACCENT = {"classic": "#2f5d9e", "olive": "#4b5a2a", "ocean": "#0b6e8a", "dark": "#2f5d9e", "contrast": "#ffeb3b"}


@dataclass
class Check:
    """Результат однієї перевірки: рівень (1–4), назва, успіх, важливість і пояснення."""

    level: int
    name: str
    ok: bool
    severity: str = "critical"  # critical — пакет не видається; warning, info — лише попередження
    message: str = ""


@dataclass
class Report:
    """Звіт про пакет: усі перевірки та визначена версія SCORM."""

    checks: list = field(default_factory=list)
    profile: str = ""

    def add(self, level, name, ok, severity="critical", message=""):
        """Додає результат однієї перевірки до звіту."""
        self.checks.append(Check(level, name, bool(ok), severity, message))

    @property
    def passed(self):
        """Пакет придатний, якщо немає жодного критичного зауваження."""
        return not [c for c in self.checks if not c.ok and c.severity == "critical"]

    @property
    def warnings(self):
        """Попередження — некритичні зауваження (пакет усе одно видається)."""
        return [c for c in self.checks if not c.ok and c.severity == "warning"]


def _tag(el):
    """Ім'я XML-елемента без простору імен (наприклад, «resource»)."""
    return etree.QName(el).localname if isinstance(el.tag, str) else ""


def contrast(c1: str, c2: str) -> float:
    """Коефіцієнт контрасту двох кольорів за WCAG."""

    def lum(c):
        """Відносна яскравість кольору за формулою WCAG."""
        v = [int(c[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        v = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
        return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]

    a, b = sorted((lum(c1), lum(c2)), reverse=True)
    return (a + 0.05) / (b + 0.05)


def check_package(data: bytes, functional: bool = True, lesson: dict | None = None) -> Report:
    """Перевіряє ZIP-пакет на чотирьох рівнях. functional=False — без імітації LMS (швидше, для перегляду).
    lesson — опис заняття для перевірки контрасту кольорів (рівень 4).
    """
    rep = Report()
    # ---------- рівень 1: структура архіву
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        bad = z.testzip()
        rep.add(1, "Цілісність ZIP-архіву", bad is None, message=f"пошкоджено: {bad}" if bad else "")
    except zipfile.BadZipFile:
        rep.add(1, "Цілісність ZIP-архіву", False, message="файл не є ZIP-архівом")
        return rep
    names = set(z.namelist())
    rep.add(1, "imsmanifest.xml у корені архіву", "imsmanifest.xml" in names)
    if "imsmanifest.xml" not in names:
        return rep
    try:
        root = etree.fromstring(z.read("imsmanifest.xml"))
        rep.add(1, "Коректність XML маніфесту", True)
    except etree.XMLSyntaxError as e:
        rep.add(1, "Коректність XML маніфесту", False, message=str(e))
        return rep
    every = [el for el in root.iter() if _tag(el)]
    hrefs = [el.get("href") for el in every if _tag(el) in ("file", "resource") and el.get("href")]
    external = [h for h in hrefs if h.startswith(("http://", "https://", "//"))]
    missing = sorted({h for h in hrefs if h not in external and posixpath.normpath(h) not in names})
    rep.add(1, "Усі файли з маніфесту є в архіві", not missing, message=", ".join(missing[:5]))
    rep.add(1, "Немає посилань на зовнішні ресурси", not external, "warning", ", ".join(external[:3]))
    res_ids = {el.get("identifier") for el in every if _tag(el) == "resource"}
    bad_dep = [
        el.get("identifierref") for el in every if _tag(el) == "dependency" and el.get("identifierref") not in res_ids
    ]
    rep.add(1, "Залежності ресурсів існують", not bad_dep, message=", ".join(bad_dep))
    unsafe = [n for n in names if n.startswith("/") or ".." in n.split("/")]
    rep.add(1, "Безпечні шляхи в архіві", not unsafe, message=", ".join(unsafe[:3]))
    # ---------- рівень 2: правила маніфесту
    ver = next((el.text or "" for el in every if _tag(el) == "schemaversion"), "").strip()
    rep.profile = "1.2" if ver == "1.2" else "2004" if ver.startswith("2004") else ""
    rep.add(2, "Версія схеми визначає профіль SCORM (1.2 або 2004)", bool(rep.profile), message=f"знайдено «{ver}»")
    rep.add(2, "Маніфест має ідентифікатор", bool(root.get("identifier")))
    orgs = [el for el in root if _tag(el) == "organizations"]
    org_ids = {el.get("identifier") for el in every if _tag(el) == "organization"}
    rep.add(2, "Організація за замовчуванням існує", bool(orgs) and orgs[0].get("default") in org_ids)
    ids = [el.get("identifier") for el in every if el.get("identifier")]
    rep.add(2, "Ідентифікатори унікальні", len(ids) == len(set(ids)))
    items = [el for el in every if _tag(el) == "item"]
    rep.add(
        2,
        "Кожен елемент посилається на існуючий ресурс",
        all(i.get("identifierref") in res_ids for i in items if i.get("identifierref")),
    )
    rep.add(
        2,
        "Елементи мають назви",
        all((next((c.text for c in i if _tag(c) == "title"), "") or "").strip() for i in items),
    )
    stype = [
        (r.get("href"), next((v for k, v in r.attrib.items() if k.lower().endswith("scormtype")), ""))
        for r in every
        if _tag(r) == "resource"
    ]
    rep.add(
        2,
        "Ресурси мають коректний тип; навчальний об'єкт має точку входу",
        all(t in ("sco", "asset") and (t != "sco" or h) for h, t in stype),
    )
    # ---------- рівень 3: проходження в імітованій LMS
    if functional:
        _functional(z, rep)
    # ---------- рівень 4: сумісність і доступність
    if rep.profile == "2004":
        rep.add(
            4,
            "Сумісність із Moodle",
            False,
            "warning",
            "Moodle підтримує SCORM 2004 лише частково (без секвенування) — для Moodle обирайте 1.2",
        )
    elif rep.profile == "1.2":
        rep.add(4, "Сумісність із Moodle та ILIAS (SCORM 1.2)", True, "info")
    if lesson:
        th = lesson.get("theme", {})
        acc = th.get("accent") or PRESET_ACCENT.get(th.get("preset"), "#2f5d9e")
        cr = contrast(acc, "#000000" if th.get("preset") == "contrast" else "#ffffff")
        rep.add(
            4, f"Контраст кнопок за WCAG AA (≥ 4,5), поточний {cr:.1f}", cr >= 4.5, "warning", "оберіть темніший колір"
        )
    if len(data) > 50 * 1048576:
        rep.add(
            4,
            f"Розмір пакета {len(data) // 1048576} МБ",
            False,
            "warning",
            "перевірте ліміт завантаження файлів у вашій LMS",
        )
    return rep


def _functional(z: zipfile.ZipFile, rep: Report):
    """Рівень 3: розпаковує пакет і запускає lms_check.js у Node.js; без Node.js рівень пропускається з попередженням."""
    node, jsdom = shutil.which("node"), HERE.parent / "node_modules" / "jsdom"
    name = "Проходження заняття в імітованій LMS"
    if not node or not jsdom.exists():
        rep.add(3, name, False, "warning", "пропущено: потрібні Node.js і jsdom (виконайте npm install)")
        return
    with tempfile.TemporaryDirectory() as td:
        z.extractall(td)
        try:
            r = subprocess.run(
                [node, str(HERE / "lms_check.js"), td, rep.profile or "1.2"],
                capture_output=True,
                text=True,
                timeout=180,
                cwd=str(HERE.parent),
            )
            res = json.loads(r.stdout.strip().splitlines()[-1])
        except Exception as e:
            rep.add(3, name, False, "warning", f"не вдалося виконати: {e}")
            return
    rep.add(3, f"{name}: {res['summary']}", not res["problems"], message="; ".join(res["problems"]))


def is_hevc(path: Path) -> bool:
    """Евристика: відео у кодеку H.265 (hvc1/hev1) багато браузерів не відтворюють."""
    try:
        size = path.stat().st_size
        with open(path, "rb") as f:
            head = f.read(2_000_000)
            f.seek(max(0, size - 2_000_000))
            tail = f.read(2_000_000)
        return any(t in head or t in tail for t in (b"hvc1", b"hev1")) and b"avc1" not in head and b"avc1" not in tail
    except OSError:
        return False


def build_and_check(
    lesson: dict, assets: Path, profiles: list[str] | None = None, functional: bool = True
) -> list[dict]:
    """Формує пакети для обраних версій SCORM і перевіряє їх. Повертає [{profile, zip, report, seconds, check_seconds}]."""
    from .package import build_package

    out = []
    for prof in profiles or lesson["profiles"]:
        data, sec = build_package(lesson, assets, prof)
        t = time.perf_counter()
        rep = check_package(data, functional, lesson)
        for s in lesson["steps"]:
            if s["type"] == "video" and is_hevc(assets / s["file"]):
                rep.add(
                    4,
                    f"Відео «{s['title']}» у кодеку H.265",
                    False,
                    "warning",
                    "багато браузерів його не відтворюють; збережіть відео в H.264 (MP4)",
                )
        out.append(
            {"profile": prof, "zip": data, "report": rep, "seconds": sec, "check_seconds": time.perf_counter() - t}
        )
    return out
