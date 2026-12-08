"""Відомості про середовище й обсяг коду (для розділу 3). Запуск: py tools/experiments/env_info.py"""

import json, os, platform, sys
from pathlib import Path
from importlib.metadata import version

ROOT = Path(__file__).resolve().parents[2]
ROLE = {
    "scormgen/lesson.py": "модель заняття, додавання файлів, перевірка коректності",
    "scormgen/convert.py": "PDF → сторінки, презентація → PDF (LibreOffice), кеш",
    "scormgen/package.py": "формування пакета: маніфест, метадані, ZIP",
    "scormgen/check.py": "чотирирівнева перевірка пакета",
    "scormgen/lms_check.js": "імітація LMS і проходження заняття (jsdom)",
    "scormgen/server.py": "веб-сервіс (FastAPI)",
    "scormgen/runtime/shim.js": "зв'язок навчального об'єкта з LMS (SCORM 1.2 / 2004)",
    "scormgen/runtime/components.js": "кроки: відео, PDF, презентація, тест",
    "scormgen/runtime/player.js": "плеєр заняття: навігація, стан, дизайн",
    "scormgen/runtime/theme.css": "оформлення плеєра",
    "scormgen/web/editor.js": "сторінки студії: старт і редактор",
    "scormgen/web/parser.js": "розбір питань, вставлених із Word",
    "scormgen/web/store.js": "стан заняття й автозбереження",
    "scormgen/web/ui.js": "елементи інтерфейсу, логотип, запити до сервера",
    "scormgen/web/style.css": "оформлення студії",
    "run.py": "запуск і встановлення залежностей",
}
count = lambda f: sum(1 for l in (ROOT / f).read_text(encoding="utf-8").splitlines() if l.strip())
mods = [{"file": f, "role": r, "loc": count(f)} for f, r in ROLE.items() if (ROOT / f).exists()]
total = lambda ext: sum(m["loc"] for m in mods if m["file"].endswith(ext))
info = {
    "os": platform.platform(),
    "python": sys.version.split()[0],
    "cores": os.cpu_count(),
    "packages": {p: version(p) for p in ("fastapi", "uvicorn", "pymupdf", "lxml")},
    "modules": mods,
    "loc": {
        "python": total(".py"),
        "javascript": total(".js"),
        "css": total(".css"),
        "tests": count("tests/test_all.py"),
    },
}
Path(__file__).with_name("env.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
print(info["loc"])
[print(f"{m['loc']:5}  {m['file']}") for m in mods]
