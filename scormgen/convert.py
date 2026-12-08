"""Перетворення матеріалів: PDF → зображення сторінок, презентація → PDF (через LibreOffice).
Результати кешуються, тому повторне формування пакета не повторює ці операції."""

from __future__ import annotations
import hashlib, os, shlex, shutil, subprocess, tempfile, threading
from pathlib import Path


class LessonError(Exception):
    """Зрозуміле викладачеві повідомлення про проблему з матеріалами заняття."""

    def __init__(self, msg: str, item: str | None = None):
        """msg — текст для викладача; item — ідентифікатор кроку або «test», якого стосується помилка."""
        super().__init__(msg)
        self.problems = [{"item": item, "msg": msg}]


_lock = threading.Lock()  # LibreOffice не можна запускати кілька разів одночасно


def cache_dir() -> Path:
    """Папка кешу перетворень (змінна SCORMGEN_CACHE або тимчасова папка системи)."""
    d = Path(os.environ.get("SCORMGEN_CACHE") or (Path(tempfile.gettempdir()) / "scormgen-cache"))
    d.mkdir(parents=True, exist_ok=True)
    return d


def _key(path: Path, kind: str) -> str:
    """Ключ кешу: SHA-1 від шляху, часу зміни й розміру файла — будь-яка зміна файла дає новий ключ."""
    st = path.stat()
    return hashlib.sha1(f"{path.resolve()}|{st.st_mtime_ns}|{st.st_size}|{kind}".encode()).hexdigest()[:24]


def pdf_pages(pdf: Path, dest: Path, prefix: str, shown_name: str) -> list[str]:
    """Рендерить сторінки PDF у JPEG (у папку dest) і повертає їх імена."""
    import pymupdf

    cached = cache_dir() / _key(pdf, "pdf")
    if not (cached / "done").exists():
        try:
            doc = pymupdf.open(str(pdf))
        except Exception:
            raise LessonError(f"Не вдалося прочитати файл «{shown_name}»: він пошкоджений або не є PDF.")
        with doc:
            if doc.needs_pass:
                raise LessonError(f"Файл «{shown_name}» захищений паролем. Зніміть захист і завантажте його знову.")
            if doc.page_count == 0:
                raise LessonError(f"Файл «{shown_name}» не містить сторінок.")
            # менше сторінок — вища якість; великі документи стискаємо сильніше
            zoom, quality = (1.6, 82) if doc.page_count <= 30 else (1.3, 75) if doc.page_count <= 100 else (1.1, 70)
            tmp = cached.with_suffix(".tmp")
            shutil.rmtree(tmp, ignore_errors=True)
            tmp.mkdir()
            for i, page in enumerate(doc, 1):
                pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
                (tmp / f"{i:03d}.jpg").write_bytes(pix.tobytes("jpeg", jpg_quality=quality))
            (tmp / "done").write_text("ok")
            shutil.rmtree(cached, ignore_errors=True)
            tmp.rename(cached)
    names = []
    for f in sorted(cached.glob("*.jpg")):
        shutil.copy2(f, dest / (prefix + f.name))
        names.append(prefix + f.name)
    return names


def soffice() -> list[str]:
    """Команда запуску LibreOffice: змінна SCORMGEN_SOFFICE, PATH або типові місця встановлення."""
    if os.environ.get("SCORMGEN_SOFFICE"):
        return shlex.split(os.environ["SCORMGEN_SOFFICE"])
    for name in ("soffice", "libreoffice"):
        if shutil.which(name):
            return [shutil.which(name)]
    for base in (
        os.environ.get("ProgramFiles"),
        os.environ.get("ProgramFiles(x86)"),
        "C:/Program Files",
        "/Applications/LibreOffice.app/Contents/MacOS",
    ):
        for c in (Path(base or "") / "LibreOffice" / "program" / "soffice.exe", Path(base or "") / "soffice"):
            if base and c.exists():
                return [str(c)]
    return []


def presentation_pdf(pptx: Path, shown_name: str) -> Path:
    """Перетворює презентацію на PDF засобами LibreOffice (з кешем)."""
    cached = cache_dir() / (_key(pptx, "pptx") + ".pdf")
    if cached.exists():
        return cached
    cmd = soffice()
    if not cmd:
        raise LessonError(
            "Презентації перетворюються за допомогою безкоштовного LibreOffice, а його не знайдено. "
            "Встановіть LibreOffice (libreoffice.org) або збережіть презентацію як PDF у PowerPoint і завантажте PDF."
        )
    with _lock, tempfile.TemporaryDirectory() as td:
        try:
            subprocess.run(
                cmd + ["--headless", "--convert-to", "pdf", "--outdir", td, str(pptx)], capture_output=True, timeout=300
            )
        except subprocess.TimeoutExpired:
            raise LessonError(
                f"Перетворення «{shown_name}» триває надто довго. Збережіть презентацію як PDF і завантажте PDF."
            )
        pdfs = list(Path(td).glob("*.pdf"))
        if not pdfs:
            raise LessonError(
                f"LibreOffice не зміг перетворити «{shown_name}». Збережіть презентацію як PDF і завантажте PDF."
            )
        shutil.copy2(pdfs[0], cached)
    return cached
