"""Е1: час формування й розмір пакета залежно від обсягу матеріалу (PDF, PPTX, відео).
Запуск: py tools/experiments/scaling.py   Результат: tools/experiments/scaling.json"""

import json, shutil, statistics as st, subprocess, tempfile, time, os
from pathlib import Path
from common import lesson_from, ROOT

CACHE = Path(tempfile.mkdtemp())
os.environ["SCORMGEN_CACHE"] = str(CACHE)
import pymupdf
from scormgen.package import build_package
from scormgen.check import check_package

W = Path(tempfile.mkdtemp())
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
TEXT = "Навчальний матеріал заняття містить тези, визначення та приклади. " * 12


def make_pdf(n):
    d = pymupdf.open()
    for i in range(1, n + 1):
        p = d.new_page()
        kw = {"fontname": "dj", "fontfile": FONT} if Path(FONT).exists() else {}
        p.insert_text((60, 80), f"Сторінка {i}", fontsize=22, **kw)
        p.insert_textbox(pymupdf.Rect(60, 110, 540, 700), TEXT, fontsize=12, **kw)
    f = W / f"doc_{n}.pdf"
    d.save(str(f))
    return f


def make_video(sec, size, rate):
    f = W / f"video_{sec}.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"testsrc2=duration={sec}:size={size}:rate=25",
            "-f",
            "lavfi",
            "-i",
            f"sine=duration={sec}",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-b:v",
            rate,
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-shortest",
            "-movflags",
            "+faststart",
            str(f),
        ],
        check=True,
        capture_output=True,
    )
    return f


def measure(f, units, functional=False):
    L, a = lesson_from([f])
    r = {
        "file": f.name,
        "units": units,
        "input_mb": round(f.stat().st_size / 1048576, 2),
        "cold": [],
        "warm": [],
        "check": [],
    }
    for _ in range(3):
        shutil.rmtree(CACHE, ignore_errors=True)
        CACHE.mkdir()
        t = time.perf_counter()
        data, _ = build_package(L, a, "1.2")
        r["cold"].append(time.perf_counter() - t)
    for _ in range(3):
        t = time.perf_counter()
        data, _ = build_package(L, a, "1.2")
        r["warm"].append(time.perf_counter() - t)
    if functional:
        for _ in range(2):
            t = time.perf_counter()
            rep = check_package(data)
            r["check"].append(time.perf_counter() - t)
            r["check_ok"] = rep.passed
    r["package_mb"] = round(len(data) / 1048576, 2)
    for k in ("cold", "warm", "check"):
        v = r.pop(k)
        r[k + "_mean"] = round(st.mean(v), 2) if v else None
        r[k + "_sd"] = round(st.pstdev(v), 2) if len(v) > 1 else 0.0
    print(f.name, r["cold_mean"], r["warm_mean"], r["package_mb"], flush=True)
    return r


res = {
    "video": [
        measure(make_video(s, z, b), s)
        for s, z, b in ((10, "640x360", "1M"), (60, "1280x720", "4M"), (120, "1280x720", "8M"))
    ],
    "pdf": [measure(make_pdf(n), n, functional=n <= 50) for n in (5, 20, 50, 100, 200)],
    "pptx": [measure(ROOT / "examples" / "slides.pptx", 3)],
}
subprocess.run(["pkill", "-f", "soffice.bin"])
Path(__file__).with_name("scaling.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
