"""Модель заняття: кроки (PDF, презентація, відео), необов'язковий тест, дизайн, версії SCORM.

Заняття зберігається як звичайний словник (JSON):
{
  "title": "Назва заняття",
  "profiles": ["1.2"],                       # "1.2" — Moodle та ILIAS, "2004" — ILIAS / NATO DEEP
  "steps": [{"id": "s1", "type": "pdf", "title": "Пам'ятка", "file": "lesson.pdf"}],
  "test_enabled": false,
  "test": {"title": "Підсумковий тест", "pass_": 60, "attempts": 0, "questions": [...]},
  "theme": {...}                             # див. default_theme()
}
"""

from __future__ import annotations
import copy, re, shutil
from pathlib import Path

# тип кроку за розширенням файла
STEP_TYPES = {
    ".pdf": "pdf",
    ".pptx": "presentation",
    ".ppt": "presentation",
    ".odp": "presentation",
    ".mp4": "video",
    ".webm": "video",
    ".m4v": "video",
}

# допустимі значення параметрів дизайну
THEME_OPTIONS = {
    "preset": ("classic", "olive", "ocean", "dark", "contrast"),
    "radius": ("sharp", "round", "pill"),
    "btn": ("filled", "outline"),
    "layout": ("auto", "sidebar", "compact"),
    "font": ("system", "serif", "rounded"),
    "nav": ("bottom", "top"),
}


def default_theme() -> dict:
    """Параметри дизайну за замовчуванням (тема «Класична», закруглені залиті кнопки, автоматичний макет)."""
    return {
        "preset": "classic",
        "accent": "",
        "logo": "",
        "header": "",
        "footer": "",
        "radius": "round",
        "btn": "filled",
        "layout": "auto",
        "font": "system",
        "fscale": 1.0,
        "nav": "bottom",
        "progress": True,
        "labels": {},
        "links": [],
    }


def new_lesson(title: str = "Нове заняття") -> dict:
    """Порожнє заняття: без кроків, тест вимкнено, прохідний бал 60 %, версія SCORM 1.2."""
    return {
        "title": title,
        "profiles": ["1.2"],
        "steps": [],
        "test_enabled": False,
        "test": {"title": "Підсумковий тест", "pass_": 60, "attempts": 0, "questions": []},
        "theme": default_theme(),
    }


def nice_title(filename: str) -> str:
    """«02_mij-plan.pdf» → «Mij plan»."""
    s = re.sub(r"^\d+[_\-. ]+", "", Path(filename).stem).replace("_", " ").replace("-", " ").strip()
    return (s[:1].upper() + s[1:]) if s else filename


def safe_name(name: str) -> str:
    """Безпечне ім'я файла: лише букви, цифри, крапка, дефіс, пробіл і дужки — не можна вийти за межі папки заняття."""
    return (re.sub(r"[^\w.\- ()]", "_", Path(name).name, flags=re.U).strip() or "file")[:120]


def add_files(lesson: dict, files: list[Path], assets: Path) -> dict:
    """Копіює файли в папку заняття й додає з них кроки. Повертає {"report": [...], "warnings": [...]}."""
    assets.mkdir(parents=True, exist_ok=True)
    report, warnings = [], []
    used = {s["id"] for s in lesson["steps"]}
    for f in files:
        kind = STEP_TYPES.get(f.suffix.lower())
        if not kind:
            warnings.append(f"«{f.name}»: тип файлу не підтримується (потрібні PDF, PPTX або відео MP4).")
            continue
        name = safe_name(f.name)
        if f.resolve() != (assets / name).resolve():
            shutil.copy2(f, assets / name)
        n = 1
        while f"s{n}" in used:
            n += 1
        used.add(f"s{n}")
        step = {"id": f"s{n}", "type": kind, "title": nice_title(f.name), "file": name}
        if kind == "video":
            step["threshold"] = 90  # частка відео, яку треба переглянути, %
        lesson["steps"].append(step)
        report.append(f"«{f.name}»: додано крок «{step['title']}»")
    return {"report": report, "warnings": warnings}


def clean_questions(questions: list) -> list:
    """Прибирає порожні варіанти й повністю порожні питання; перераховує номери правильних відповідей."""
    out = []
    for q in questions or []:
        opts = q.get("options") or []
        keep = [i for i, o in enumerate(opts) if str(o).strip()]
        new_index = {old: new for new, old in enumerate(keep)}
        text = str(q.get("text", "")).strip()
        if not text and not keep:
            continue
        out.append(
            {
                "type": "multiple" if q.get("type") == "multiple" else "single",
                "text": text,
                "options": [str(opts[i]).strip() for i in keep],
                "correct": sorted({new_index[c] for c in (q.get("correct") or []) if c in new_index}),
            }
        )
    return out


def is_complete(q: dict) -> bool:
    """Питання готове: є текст, ≥ 2 варіанти, правильна відповідь (для «один варіант» — рівно одна)."""
    if not q["text"] or len(q["options"]) < 2 or not q["correct"]:
        return False
    return q["type"] == "multiple" or len(q["correct"]) == 1


def check(lesson: dict, assets: set[str]) -> list[dict]:
    """Перевірка заняття перед формуванням пакета. Повертає список зауважень {"item": id|None, "msg": текст}."""
    pr = []
    add = lambda item, msg: pr.append({"item": item, "msg": msg})
    if not str(lesson.get("title", "")).strip():
        add(None, "Не вказано назву заняття.")
    if not lesson.get("steps"):
        add(None, "Додайте принаймні один файл (PDF, презентацію або відео).")
    for s in lesson.get("steps", []):
        if s.get("type") not in STEP_TYPES.values():
            add(s.get("id"), f"Невідомий тип кроку «{s.get('type')}».")
        elif s.get("file") not in assets:
            add(s.get("id"), f"Файл «{s.get('file')}» не знайдено.")
        if not str(s.get("title", "")).strip():
            add(s.get("id"), "Крок без назви.")
    if not set(lesson.get("profiles") or []) or not set(lesson["profiles"]) <= {"1.2", "2004"}:
        add(None, "Оберіть версію SCORM: 1.2 і/або 2004.")
    if lesson.get("test_enabled"):
        t = lesson.get("test", {})
        qs = clean_questions(t.get("questions"))
        if not qs:
            add(
                "test",
                "Тест увімкнено, але в ньому немає жодного заповненого питання. Додайте питання або вимкніть тест.",
            )
        for n, q in enumerate(qs, 1):
            if not is_complete(q):
                add(
                    "test",
                    f"Питання {n}: "
                    + (
                        "введіть текст."
                        if not q["text"]
                        else (
                            "потрібно щонайменше 2 варіанти."
                            if len(q["options"]) < 2
                            else "позначте правильну відповідь."
                        )
                    ),
                )
        if not 0 <= float(t.get("pass_", 60)) <= 100:
            add("test", "Прохідний бал має бути від 0 до 100.")
        if int(t.get("attempts", 0)) < 0:
            add("test", "Кількість спроб не може бути від'ємною.")
    th = lesson.get("theme", {})
    for key, allowed in THEME_OPTIONS.items():
        if th.get(key, allowed[0]) not in allowed:
            add(None, f"Некоректний параметр оформлення «{key}».")
    if th.get("accent") and not re.fullmatch(r"#[0-9a-fA-F]{6}", th["accent"]):
        add(None, "Колір має бути у форматі #RRGGBB.")
    if th.get("logo") and th["logo"] not in assets:
        add(None, f"Логотип «{th['logo']}» не знайдено.")
    for link in th.get("links") or []:
        if not str(link.get("label", "")).strip() or not re.match(r"^https?://", str(link.get("url", ""))):
            add(None, "Кнопка-посилання потребує назви та адреси, що починається з http:// або https://.")
    return pr


def for_package(lesson: dict, preview: bool = False) -> dict:
    """Копія заняття для формування пакета: лише заповнені питання; у перегляді — лише повні (і тест, якщо такі є)."""
    L = copy.deepcopy(lesson)
    qs = clean_questions(L["test"].get("questions"))
    if preview:
        qs = [q for q in qs if is_complete(q)]
    L["test"]["questions"] = qs
    L["test_enabled"] = bool(L.get("test_enabled") and qs)
    return L
