"""Е2: мутаційний аналіз перевірки. У правильні пакети навмисно вносяться типові дефекти (мутанти);
рахується, скільки з них виявляють рівні 1–2 (архів і маніфест) і повна перевірка (рівні 1–4).
Запуск: py tools/experiments/mutation.py   Результат: tools/experiments/mutation.json"""

import io, json, re, zipfile
from pathlib import Path
from common import lesson_from, EX
from scormgen.package import build_package
from scormgen.check import check_package


def change(data, fn):
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as zi, zipfile.ZipFile(out, "w") as zo:
        for n in zi.namelist():
            b = fn(n, zi.read(n))
            if b is not None:
                zo.writestr(n, b)
    return out.getvalue()


def sub(file, old, new):  # заміна рядка у файлі пакета (перевіряє, що рядок справді є)
    def f(n, b):
        if n.endswith(file):
            assert old.encode() in b, f"немає «{old[:40]}» у {file}"
            return b.replace(old.encode(), new.encode(), 1)
        return b

    return lambda d: change(d, f)


def add_entry(d, name):
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(d)) as zi, zipfile.ZipFile(out, "w") as zo:
        for n in zi.namelist():
            zo.writestr(n, zi.read(n))
        zo.writestr(name, "x")
    return out.getvalue()


M = [  # (№, категорія, опис, версія SCORM, як зіпсувати)
    (
        "S1",
        "Структура",
        "немає imsmanifest.xml",
        "1.2",
        lambda d: change(d, lambda n, b: None if n == "imsmanifest.xml" else b),
    ),
    (
        "S2",
        "Структура",
        "пошкоджений XML маніфесту",
        "1.2",
        lambda d: change(d, lambda n, b: b[: len(b) // 2] if n == "imsmanifest.xml" else b),
    ),
    (
        "S3",
        "Структура",
        "немає файла навчального матеріалу (відео)",
        "1.2",
        lambda d: change(d, lambda n, b: None if n.endswith(".mp4") else b),
    ),
    (
        "S4",
        "Структура",
        "немає файла плеєра (player.js)",
        "1.2",
        lambda d: change(d, lambda n, b: None if n.endswith("runtime/player.js") else b),
    ),
    ("S5", "Структура", "небезпечний шлях у архіві (../)", "1.2", lambda d: add_entry(d, "../evil.txt")),
    ("S6", "Структура", "пошкоджений ZIP-архів", "1.2", lambda d: d[: int(len(d) * 0.6)]),
    (
        "S7",
        "Структура",
        "посилання на зовнішній ресурс",
        "1.2",
        sub(
            "imsmanifest.xml",
            '<file href="player/index.html"/>',
            '<file href="player/index.html"/><file href="https://example.com/x.js"/>',
        ),
    ),
    ("C1", "Маніфест", "немає версії схеми", "1.2", sub("imsmanifest.xml", "<schemaversion>1.2</schemaversion>", "")),
    (
        "C2",
        "Маніфест",
        "дубль ідентифікатора ресурсу",
        "1.2",
        sub("imsmanifest.xml", 'identifier="RES-PLAYER"', 'identifier="RES-RUNTIME"'),
    ),
    (
        "C3",
        "Маніфест",
        "посилання на неіснуючий ресурс",
        "1.2",
        sub("imsmanifest.xml", 'identifierref="RES-PLAYER"', 'identifierref="RES-X"'),
    ),
    (
        "C4",
        "Маніфест",
        "порожня назва навчального елемента",
        "1.2",
        lambda d: change(
            d, lambda n, b: re.sub(rb"(<item [^>]*>\s*<title>)[^<]*", rb"\1", b) if n == "imsmanifest.xml" else b
        ),
    ),
    (
        "C5",
        "Маніфест",
        "некоректний тип ресурсу",
        "1.2",
        sub("imsmanifest.xml", 'adlcp:scormtype="sco"', 'adlcp:scormtype="lesson"'),
    ),
    (
        "C6",
        "Маніфест",
        "неіснуюча організація за замовчуванням",
        "1.2",
        sub("imsmanifest.xml", 'default="ORG-1"', 'default="ORG-9"'),
    ),
    (
        "C7",
        "Маніфест",
        "залежність від неіснуючого ресурсу",
        "1.2",
        sub("imsmanifest.xml", 'identifierref="RES-RUNTIME"', 'identifierref="RES-Y"'),
    ),
    (
        "C8",
        "Маніфест",
        "невідома версія схеми (SCORM 2004)",
        "2004",
        sub(
            "imsmanifest.xml",
            "<schemaversion>2004 4th Edition</schemaversion>",
            "<schemaversion>CAM 9.9</schemaversion>",
        ),
    ),
    ("B1", "Поведінка", "немає ініціалізації сеансу з LMS", "1.2", sub("runtime/player.js", "  Scorm.init();\n", "\n")),
    (
        "B2",
        "Поведінка",
        "сеанс не завершується (LMSFinish)",
        "1.2",
        sub("runtime/shim.js", 'call("LMSFinish", "Terminate", "");', ""),
    ),
    (
        "B3",
        "Поведінка",
        "немає викликів Commit",
        "1.2",
        sub("runtime/shim.js", 'return String(call("LMSCommit", "Commit", "")) === "true";', "return true;"),
    ),
    (
        "B4",
        "Поведінка",
        "неправильне значення статусу (pass/fail)",
        "1.2",
        sub(
            "runtime/shim.js",
            'S.set("cmi.core.lesson_status", passed ? "passed" : "failed")',
            'S.set("cmi.core.lesson_status", passed ? "pass" : "fail")',
        ),
    ),
    (
        "B5",
        "Поведінка",
        "неправильний формат тривалості сеансу",
        "1.2",
        sub("runtime/shim.js", ': pad(h) + ":" + pad(m) + ":" + pad(x);', ': h + "h";'),
    ),
    (
        "B6",
        "Поведінка",
        "неправильне значення exit",
        "1.2",
        sub("runtime/shim.js", 'S.set("cmi.core.exit", done ? "" : "suspend")', 'S.set("cmi.core.exit", "quit")'),
    ),
    (
        "B7",
        "Поведінка",
        "переповнення suspend_data (> 4096)",
        "1.2",
        sub(
            "runtime/player.js",
            "Scorm.setSuspend(data.length > 3900",
            'Scorm.setSuspend(data + "x".repeat(5000)) || Scorm.setSuspend(data.length > 3900',
        ),
    ),
    (
        "B8",
        "Поведінка",
        "кроки не блокуються",
        "1.2",
        sub("runtime/player.js", "const locked = (k) => !FREE &&", "const locked = (k) => false &&"),
    ),
    (
        "B9",
        "Поведінка",
        "заняття ніколи не завершується",
        "1.2",
        sub("runtime/player.js", "complete = n === steps.length;", "complete = false;"),
    ),
    (
        "B10",
        "Поведінка",
        "тест ніколи не зараховується",
        "1.2",
        sub(
            "runtime/components.js",
            "const ok = chosen.length === q.correct.length && chosen.every((c) => q.correct.includes(c));",
            "const ok = false;",
        ),
    ),
    (
        "B11",
        "Поведінка",
        "прогрес не відновлюється при повторному вході",
        "1.2",
        sub("runtime/player.js", 'const o = JSON.parse(Scorm.getSuspend() || "{}");', "const o = {};"),
    ),
    (
        "B12",
        "Поведінка",
        "синтаксична помилка в плеєрі",
        "1.2",
        sub("runtime/player.js", "function compute() {", "function compute() {{"),
    ),
    (
        "B13",
        "Поведінка",
        "сторінка-«переадресатор» без звернень до LMS",
        "1.2",
        lambda d: change(
            d,
            lambda n, b: (
                b"<html><body><iframe src='https://example.com'></iframe></body></html>"
                if n == "player/index.html"
                else b
            ),
        ),
    ),
    (
        "B14",
        "Поведінка",
        "нечисловий бал",
        "1.2",
        sub("runtime/shim.js", 'S.set("cmi.core.score.raw", percent);', 'S.set("cmi.core.score.raw", "N/A");'),
    ),
    (
        "B15",
        "Поведінка",
        "бал scaled поза межами −1…1 (SCORM 2004)",
        "2004",
        sub(
            "runtime/shim.js",
            'S.set("cmi.score.scaled", (percent / 100).toFixed(4));',
            'S.set("cmi.score.scaled", percent.toFixed(4));',
        ),
    ),
]

L, a = lesson_from([EX / "video.mp4", EX / "lesson.pdf"], test=True)
base = {p: build_package(L, a, p)[0] for p in ("1.2", "2004")}
rows = []
for mid, cat, desc, prof, fn in M:
    d = fn(base[prof])
    full, static = check_package(d), check_package(d, functional=False)
    warn = lambda r: any(not c.ok and c.severity == "warning" and "зовнішні" in c.name for c in r.checks)
    rows.append(
        {
            "id": mid,
            "category": cat,
            "description": desc,
            "profile": prof,
            "detected_full": not full.passed or warn(full),
            "detected_static": not static.passed or warn(static),
            "levels": sorted({c.level for c in full.checks if not c.ok and c.severity == "critical"}),
        }
    )
    print(mid, rows[-1]["detected_static"], rows[-1]["detected_full"], rows[-1]["levels"], flush=True)
good = []  # хибні спрацювання на правильних пакетах
for name, files, test in (
    ("відео+PDF+тест", [EX / "video.mp4", EX / "lesson.pdf"], True),
    ("PDF", [EX / "lesson.pdf"], False),
    ("відео", [EX / "video.mp4"], False),
    ("презентація", [EX / "slides.pptx"], False),
):
    L2, a2 = lesson_from(files, test=test)
    for p in ("1.2", "2004"):
        good.append((f"{name} ({p})", check_package(build_package(L2, a2, p)[0]).passed))
cats = ("Структура", "Маніфест", "Поведінка")
summary = {
    "mutants": len(rows),
    "detected_full": sum(r["detected_full"] for r in rows),
    "detected_static": sum(r["detected_static"] for r in rows),
    "by_category": {
        c: {
            "n": sum(r["category"] == c for r in rows),
            "full": sum(r["category"] == c and r["detected_full"] for r in rows),
            "static": sum(r["category"] == c and r["detected_static"] for r in rows),
        }
        for c in cats
    },
    "correct_packages": len(good),
    "false_positives": sum(not ok for _, ok in good),
    "correct_list": good,
}
Path(__file__).with_name("mutation.json").write_text(
    json.dumps({"rows": rows, "summary": summary}, ensure_ascii=False, indent=1), encoding="utf-8"
)
print(json.dumps({k: v for k, v in summary.items() if k != "correct_list"}, ensure_ascii=False))
