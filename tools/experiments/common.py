"""Спільні функції для експериментів: заняття з файлів, підготовка середовища."""

import os, shutil, sys, tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
_DEV_SOFFICE = "/mnt/skills/public/docx/scripts/office/soffice.py"  # лише в середовищі розробника
if Path(_DEV_SOFFICE).exists() and not shutil.which("soffice"):
    os.environ.setdefault("SCORMGEN_SOFFICE", "python3 " + _DEV_SOFFICE)
from scormgen.lesson import new_lesson, add_files  # noqa: E402

EX = ROOT / "examples"


def lesson_from(files, title="Експеримент", test=False):
    L, a = new_lesson(title), Path(tempfile.mkdtemp())
    add_files(L, [Path(f) for f in files], a)
    if test:
        L["test_enabled"] = True
        L["test"].update(
            pass_=70,
            attempts=2,
            questions=[
                {"type": "single", "text": "Питання 1?", "options": ["так", "ні"], "correct": [0]},
                {"type": "multiple", "text": "Питання 2?", "options": ["a", "b", "c"], "correct": [0, 2]},
                {"type": "single", "text": "Питання 3?", "options": ["x", "y", "z"], "correct": [2]},
            ],
        )
    return L, a
