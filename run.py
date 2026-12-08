"""Запуск SCORM Studio: у VS Code відкрийте цей файл і натисніть ▶ (або F5).
Потрібні пакети Python встановляться автоматично, браузер відкриється сам."""

import importlib.util, os, socket, subprocess, sys, threading, webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))

# модуль → пакет для встановлення
NEED = {
    "fastapi": "fastapi>=0.110",
    "uvicorn": "uvicorn>=0.27",
    "multipart": "python-multipart>=0.0.9",
    "lxml": "lxml>=5.0",
    "pymupdf": "pymupdf>=1.24.3",
}
print(f"Python {sys.version.split()[0]}: {sys.executable}")
if sys.version_info >= (3, 15):
    print(
        "Увага: це дуже нова версія Python — для неї можуть бути відсутні готові бібліотеки. Рекомендовано Python 3.12 або 3.13."
    )
missing = [pkg for mod, pkg in NEED.items() if importlib.util.find_spec(mod) is None]
if missing:
    if importlib.util.find_spec("pip") is None:  # Python встановлено без pip — додаємо його
        print("Встановлюю pip…")
        subprocess.check_call([sys.executable, "-m", "ensurepip", "--upgrade"])
    print("Встановлюю потрібні пакети (один раз):", ", ".join(missing))
    subprocess.check_call([sys.executable, "-m", "pip", "install", *missing])


def free_port(start=8000):
    """Перший вільний порт, починаючи з 8000 (до 8019)."""
    for p in range(start, start + 20):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", p)) != 0:
                return p
    return start


if __name__ == "__main__":
    import uvicorn

    port = free_port()
    url = f"http://127.0.0.1:{port}"
    print(f"\nSCORM Studio запущено: {url}\nЗупинити: Ctrl+C у цьому терміналі.\n")
    if not (ROOT / "node_modules" / "jsdom").exists():
        print(
            "Підказка: перевірку «проходження в імітованій LMS» вимкнено — потрібні Node.js і команда «npm install».\n"
        )
    threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    uvicorn.run("scormgen.server:app", host="127.0.0.1", port=port, log_level="warning")
