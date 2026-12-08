"""Веб-сервіс SCORM Studio (FastAPI). Кожне заняття зберігається в папці data/lessons/<id>/:
lesson.json — опис заняття, files/ — завантажені матеріали, builds/ — сформовані пакети."""

from __future__ import annotations
import io, json, os, re, shutil, tempfile, threading, time, uuid, zipfile
from pathlib import Path
from urllib.parse import quote

from fastapi import Body, FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .lesson import new_lesson, add_files, check, safe_name, nice_title
from .convert import LessonError, soffice
from .package import build_package
from .check import build_and_check

HERE = Path(__file__).parent
DATA = Path(os.environ.get("SCORMGEN_DATA", "data")).resolve()
(DATA / "lessons").mkdir(parents=True, exist_ok=True)
(DATA / "previews").mkdir(parents=True, exist_ok=True)
os.environ.setdefault("SCORMGEN_CACHE", str(DATA / "cache"))
EXAMPLES = HERE.parent / "examples"
LOCK = threading.Lock()

app = FastAPI(title="SCORM Studio")


@app.middleware("http")
async def always_fresh(request, call_next):
    """Браузер щоразу перевіряє оновлення сторінок і скриптів, тож після оновлення студії не лишаються старі версії."""
    resp = await call_next(request)
    if not request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-cache"
    return resp


app.mount("/static", StaticFiles(directory=HERE / "web"), name="static")
app.mount("/preview", StaticFiles(directory=DATA / "previews"), name="preview")


# ---------------------------------------------------------------- сховище занять
def folder(lid: str) -> Path:
    """Папка заняття; перевіряє формат ідентифікатора (12 шістнадцяткових символів) і наявність заняття."""
    d = DATA / "lessons" / lid
    if not re.fullmatch(r"[a-f0-9]{12}", lid) or not d.exists():
        raise HTTPException(404, "Заняття не знайдено")
    return d


def load(lid: str) -> dict:
    """Читає опис заняття (lesson.json)."""
    return json.loads((folder(lid) / "lesson.json").read_text(encoding="utf-8"))


def store(lid: str, lesson: dict):
    """Записує опис заняття (під блокуванням — одночасні запити не зіпсують файл)."""
    with LOCK:
        (folder(lid) / "lesson.json").write_text(json.dumps(lesson, ensure_ascii=False, indent=1), encoding="utf-8")


def files_of(lid: str) -> list[dict]:
    """Перелік завантажених файлів заняття з розмірами."""
    d = folder(lid) / "files"
    return [{"name": f.name, "size": f.stat().st_size} for f in sorted(d.iterdir()) if f.is_file()]


def state(lid: str) -> dict:
    """Повний стан заняття для редактора: опис, файли, зауваження."""
    L = load(lid)
    return {"lesson": L, "files": files_of(lid), "problems": check(L, {f["name"] for f in files_of(lid)})}


async def save_uploads(uploads: list[UploadFile], dest: Path) -> list[Path]:
    """Зберігає завантажені через форму файли в папку dest під безпечними іменами."""
    dest.mkdir(parents=True, exist_ok=True)
    out = []
    for u in uploads:
        if u.filename:
            p = dest / safe_name(u.filename)
            p.write_bytes(await u.read())
            out.append(p)
    return out


def create(paths: list[Path], title: str) -> dict:
    """Створює нове заняття з файлів; якщо жодного підтримуваного файла немає — помилка 400 з поясненням."""
    lid = uuid.uuid4().hex[:12]
    d = DATA / "lessons" / lid
    (d / "files").mkdir(parents=True)
    L = new_lesson(title)
    r = add_files(L, paths, d / "files")
    if not L["steps"]:
        shutil.rmtree(d, ignore_errors=True)
        raise HTTPException(400, " ".join(r["warnings"][:2]) + " Завантажте PDF, презентацію (PPTX) або відео (MP4).")
    store(lid, L)
    return {"id": lid, **r}


# ---------------------------------------------------------------- маршрути
@app.get("/")
def index():
    """Стартова сторінка студії."""
    return FileResponse(HERE / "web" / "index.html")


@app.post("/api/lessons")
async def create_from_files(files: list[UploadFile] = File(...)):
    """Нове заняття з завантажених файлів; назва — за першим файлом."""
    with tempfile.TemporaryDirectory() as td:
        paths = await save_uploads(files, Path(td))
        return create(paths, nice_title(paths[0].name) if paths else "Нове заняття")


DEMO = EXAMPLES / "demo"
# файли демонстраційного заняття та назви кроків
DEMO_STEPS = [("Vstupne_video.mp4", "Вступне відео"), ("Pamyatka.pdf", "Пам'ятка"), ("Algorytm_dii.pptx", "Алгоритм дій")]


@app.post("/api/sample")
def create_sample():
    """Приклад: заняття «Домедична допомога» — відео, пам'ятка PDF, презентація (якщо встановлено LibreOffice) і тест."""
    steps = [(f, t) for f, t in DEMO_STEPS if not f.endswith(".pptx") or soffice()]
    r = create([DEMO / f for f, _ in steps], "Домедична допомога: зупинка критичної кровотечі")
    L = load(r["id"])
    for step, (_, t) in zip(L["steps"], steps):
        step["title"] = t
    r["report"] = [f"Додано крок «{t}»" for _, t in steps] + ["Додано тест: 3 питання, прохідний бал 70 %, 2 спроби"]
    L["test_enabled"] = True
    L["test"].update({"pass_": 70, "attempts": 2, "questions": json.loads((DEMO / "test.json").read_text(encoding="utf-8"))})
    store(r["id"], L)
    if len(steps) < len(DEMO_STEPS):
        r["warnings"] = r.get("warnings", []) + ["Презентацію «Алгоритм дій» не додано: для PPTX потрібен LibreOffice."]
    return r


@app.get("/api/lessons/{lid}")
def get_lesson(lid: str):
    """Заняття для редактора."""
    return state(lid)


@app.put("/api/lessons/{lid}")
def put_lesson(lid: str, lesson: dict = Body(...)):
    """Автозбереження: зберігає заняття й повертає зауваження до нього."""
    store(lid, lesson)
    return {"problems": check(lesson, {f["name"] for f in files_of(lid)})}


@app.post("/api/lessons/{lid}/files")
async def add_more_files(lid: str, files: list[UploadFile] = File(...)):
    """«Додати файли»: нові кроки в наявному занятті."""
    L = load(lid)
    with tempfile.TemporaryDirectory() as td:
        r = add_files(L, await save_uploads(files, Path(td)), folder(lid) / "files")
    store(lid, L)
    return {**state(lid), **r}


@app.post("/api/lessons/{lid}/logo")
async def upload_logo(lid: str, files: list[UploadFile] = File(...)):
    """Завантаження логотипа для дизайну заняття."""
    saved = await save_uploads(files, folder(lid) / "files")
    return {"name": saved[0].name if saved else "", "files": files_of(lid)}


@app.get("/api/lessons/{lid}/file/{name}")
def get_file(lid: str, name: str):
    """Віддає завантажений файл заняття (наприклад, логотип для перегляду)."""
    f = folder(lid) / "files" / Path(name).name
    if not f.exists():
        raise HTTPException(404)
    return FileResponse(f)


@app.post("/api/lessons/{lid}/preview")
def preview(lid: str):
    """Перегляд: пакет SCORM 1.2 у режимі вільної навігації; кожен перегляд — у новій папці (у Windows відкрите відео не блокує оновлення)."""
    try:
        data, _ = build_package(load(lid), folder(lid) / "files", "1.2", preview=True)
    except LessonError as e:
        return JSONResponse({"error": True, "problems": e.problems})
    stamp = str(int(time.time() * 1000))
    root = DATA / "previews" / lid
    zipfile.ZipFile(io.BytesIO(data)).extractall(root / stamp)
    for old in root.iterdir():
        if old.name != stamp:
            shutil.rmtree(old, ignore_errors=True)
    return {"error": False, "url": f"/preview/{lid}/{stamp}/player/index.html"}


@app.post("/api/lessons/{lid}/build")
def build(lid: str, body: dict = Body(default={})):
    """Формування пакетів для обраних версій SCORM і чотирирівнева перевірка."""
    L = load(lid)
    try:
        results = build_and_check(L, folder(lid) / "files", L["profiles"], body.get("functional", True))
    except LessonError as e:
        return JSONResponse({"error": True, "problems": e.problems})
    out_dir = folder(lid) / "builds"
    out_dir.mkdir(exist_ok=True)
    out = []
    for r in results:
        rep = r["report"]
        if rep.passed:
            (out_dir / f"scorm_{r['profile'].replace('.', '')}.zip").write_bytes(r["zip"])
        out.append(
            {
                "profile": r["profile"],
                "passed": rep.passed,
                "warnings": len(rep.warnings),
                "seconds": r["seconds"] + r["check_seconds"],
                "size_kb": len(r["zip"]) // 1024,
                "checks": [c.__dict__ for c in rep.checks],
                "download": f"/api/lessons/{lid}/download/{r['profile']}" if rep.passed else None,
            }
        )
    return {"error": False, "results": out}


@app.get("/api/lessons/{lid}/download/{profile}")
def download(lid: str, profile: str):
    """Віддає сформований ZIP-пакет; назва файла містить назву заняття (з кирилицею — через filename*)."""
    f = folder(lid) / "builds" / f"scorm_{profile.replace('.', '')}.zip"
    if not f.exists():
        raise HTTPException(404, "Пакет ще не сформовано")
    name = f"{load(lid)['title'][:50]}_scorm{profile.replace('.', '')}.zip"
    ascii_name = name.encode("ascii", "ignore").decode() or "lesson.zip"
    return Response(
        f.read_bytes(),
        media_type="application/zip",
        headers={"Content-Disposition": f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"},
    )
