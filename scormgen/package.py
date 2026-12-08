"""Формування SCORM-пакета із заняття.

Структура пакета:
  imsmanifest.xml      опис пакета для LMS (одна організація з одним навчальним об'єктом)
  metadata.xml         метадані LOM (назва, мова)
  runtime/             спільний код: shim.js (зв'язок із LMS), components.js, player.js, theme.css, логотип
  player/index.html    сторінка заняття (єдиний SCO)
  player/course-data.js дані заняття: кроки, тест, дизайн
  player/assets/…      сторінки PDF, слайди, відео
"""

from __future__ import annotations
import io, json, os, re, shutil, tempfile, time, zipfile
from pathlib import Path
from lxml import etree

from .convert import LessonError, pdf_pages, presentation_pdf
from .lesson import check, for_package

RUNTIME = Path(__file__).parent / "runtime"
NO_COMPRESS = {".mp4", ".webm", ".m4v"}  # відео вже стиснене: повторне стиснення лише забирає час

NS = {
    "1.2": {
        None: "http://www.imsproject.org/xsd/imscp_rootv1p1p2",
        "adlcp": "http://www.adlnet.org/xsd/adlcp_rootv1p2",
        "xsi": "http://www.w3.org/2001/XMLSchema-instance",
    },
    "2004": {
        None: "http://www.imsglobal.org/xsd/imscp_v1p1",
        "adlcp": "http://www.adlnet.org/xsd/adlcp_v1p3",
        "imsss": "http://www.imsglobal.org/xsd/imsss",
        "xsi": "http://www.w3.org/2001/XMLSchema-instance",
    },
}
SCHEMA_LOCATION = {
    "1.2": "http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd",
    "2004": "http://www.imsglobal.org/xsd/imscp_v1p1 imscp_v1p1.xsd http://www.adlnet.org/xsd/adlcp_v1p3 adlcp_v1p3.xsd http://www.imsglobal.org/xsd/imsss imsss_v1p0.xsd",
}

PAGE = """<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><link rel="stylesheet" href="../runtime/theme.css"></head>
<body><div id="app"></div>
<script src="../runtime/shim.js"></script><script src="course-data.js"></script>
<script src="../runtime/components.js"></script><script src="../runtime/player.js"></script></body></html>"""


def _esc(s: str) -> str:
    """Екранування спецсимволів для вставки назви заняття в HTML."""
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _files(root: Path, sub: Path) -> list[str]:
    """Перелік усіх файлів папки sub відносно кореня пакета (для елементів <file> у маніфесті)."""
    return sorted(str(p.relative_to(root)).replace(os.sep, "/") for p in sub.rglob("*") if p.is_file())


def make_step(step: dict, assets: Path, dest: Path) -> dict:
    """Готує файли кроку в папці dest; повертає опис кроку для плеєра."""
    dest.mkdir(parents=True, exist_ok=True)
    rel = f"assets/{step['id']}/"
    out = {"id": step["id"], "type": step["type"], "title": step["title"]}
    src = assets / step["file"]
    if step["type"] == "video":
        shutil.copy2(src, dest / ("video" + src.suffix.lower()))
        out.update(src=rel + "video" + src.suffix.lower(), threshold=int(step.get("threshold", 90)))
    elif step["type"] == "pdf":
        out["pages"] = [rel + n for n in pdf_pages(src, dest, "p", step["file"])]
    else:  # презентація → PDF → слайди
        out["slides"] = [rel + n for n in pdf_pages(presentation_pdf(src, step["file"]), dest, "s", step["file"])]
    return out


def manifest(L: dict, profile: str, files: dict) -> bytes:
    """Будує imsmanifest.xml для версії SCORM 1.2 або 2004: одна організація з одним елементом,
    ресурс RES-PLAYER (навчальний об'єкт) і спільний ресурс RES-RUNTIME; за наявності тесту — прохідний бал.
    """
    ns = NS[profile]
    q = lambda p, n: "{%s}%s" % (ns[p], n)
    root = etree.Element(q(None, "manifest"), nsmap=ns)
    root.set("identifier", "LESSON-" + (re.sub(r"[^A-Za-z0-9]+", "-", L["title"]).strip("-")[:40] or "1"))
    root.set("version", "1.0")
    root.set("{%s}schemaLocation" % ns["xsi"], SCHEMA_LOCATION[profile])
    md = etree.SubElement(root, q(None, "metadata"))
    etree.SubElement(md, q(None, "schema")).text = "ADL SCORM"
    etree.SubElement(md, q(None, "schemaversion")).text = "1.2" if profile == "1.2" else "2004 4th Edition"
    etree.SubElement(md, q("adlcp", "location")).text = "metadata.xml"
    orgs = etree.SubElement(root, q(None, "organizations"))
    orgs.set("default", "ORG-1")
    org = etree.SubElement(orgs, q(None, "organization"))
    org.set("identifier", "ORG-1")
    etree.SubElement(org, q(None, "title")).text = L["title"]
    item = etree.SubElement(org, q(None, "item"))
    item.set("identifier", "ITEM-1")
    item.set("identifierref", "RES-PLAYER")
    etree.SubElement(item, q(None, "title")).text = L["title"]
    if L["test_enabled"]:  # прохідний бал тесту = прохідний бал пакета
        p = float(L["test"].get("pass_", 60))
        if profile == "1.2":
            etree.SubElement(item, q("adlcp", "masteryscore")).text = str(int(round(p)))
        else:
            po = etree.SubElement(
                etree.SubElement(etree.SubElement(item, q("imsss", "sequencing")), q("imsss", "objectives")),
                q("imsss", "primaryObjective"),
            )
            po.set("objectiveID", "PASS")
            po.set("satisfiedByMeasure", "true")
            etree.SubElement(po, q("imsss", "minNormalizedMeasure")).text = f"{p / 100:.2f}"
    res = etree.SubElement(root, q(None, "resources"))
    st = "scormtype" if profile == "1.2" else "scormType"
    for rid, href, kind, flist, dep in (
        ("RES-PLAYER", "player/index.html", "sco", files["player"], "RES-RUNTIME"),
        ("RES-RUNTIME", None, "asset", files["runtime"], None),
    ):
        r = etree.SubElement(res, q(None, "resource"))
        r.set("identifier", rid)
        r.set("type", "webcontent")
        r.set(q("adlcp", st), kind)
        if href:
            r.set("href", href)
        for f in flist:
            etree.SubElement(r, q(None, "file")).set("href", f)
        if dep:
            etree.SubElement(r, q(None, "dependency")).set("identifierref", dep)
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", pretty_print=True)


def metadata(L: dict) -> bytes:
    """Мінімальні метадані LOM: назва й мова заняття."""
    lom = "http://ltsc.ieee.org/xsd/LOM"
    E = lambda n: "{%s}%s" % (lom, n)
    root = etree.Element(E("lom"), nsmap={None: lom})
    g = etree.SubElement(root, E("general"))
    s = etree.SubElement(etree.SubElement(g, E("title")), E("string"))
    s.set("language", "uk")
    s.text = L["title"]
    etree.SubElement(g, E("language")).text = "uk"
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", pretty_print=True)


def build_package(lesson: dict, assets: Path, profile: str, preview: bool = False) -> tuple[bytes, float]:
    """Формує ZIP-пакет. Повертає (вміст архіву, час у секундах). Кидає LessonError, якщо заняття некоректне."""
    t0 = time.perf_counter()
    names = {f.name for f in assets.iterdir() if f.is_file()} if assets.exists() else set()
    problems = check(lesson, names)
    if preview:  # у перегляді неповний тест не заважає
        problems = [x for x in problems if x["item"] != "test"]
    if problems:
        e = LessonError(problems[0]["msg"])
        e.problems = problems
        raise e
    L = for_package(lesson, preview)
    with tempfile.TemporaryDirectory() as td:
        out = Path(td)
        rt = out / "runtime"
        pl = out / "player"
        rt.mkdir()
        pl.mkdir()
        for n in ("shim.js", "components.js", "player.js", "theme.css"):
            shutil.copy2(RUNTIME / n, rt / n)
        theme = dict(L["theme"], logo="")
        if L["theme"].get("logo"):
            ext = Path(L["theme"]["logo"]).suffix.lower()
            shutil.copy2(assets / L["theme"]["logo"], rt / ("logo" + ext))
            theme["logo"] = "../runtime/logo" + ext
        steps = [make_step(s, assets, pl / "assets" / s["id"]) for s in L["steps"]]
        if L["test_enabled"]:
            t = L["test"]
            steps.append(
                {
                    "id": "test",
                    "type": "quiz",
                    "title": t.get("title") or "Підсумковий тест",
                    "questions": t["questions"],
                    "pass": float(t.get("pass_", 60)),
                    "attempts": int(t.get("attempts", 0)),
                }
            )
        course = {"title": L["title"], "theme": theme, "steps": steps, "preview": preview}
        (pl / "course-data.js").write_text(
            "window.__COURSE = " + json.dumps(course, ensure_ascii=False).replace("</", "<\\/") + ";", encoding="utf-8"
        )
        (pl / "index.html").write_text(PAGE.format(title=_esc(L["title"])), encoding="utf-8")
        (out / "imsmanifest.xml").write_bytes(
            manifest(L, profile, {"player": _files(out, pl), "runtime": _files(out, rt)})
        )
        (out / "metadata.xml").write_bytes(metadata(L))
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.write(out / "imsmanifest.xml", "imsmanifest.xml")  # маніфест — першим, у корені архіву
            for f in sorted(out.rglob("*")):
                rel = str(f.relative_to(out)).replace(os.sep, "/")
                if f.is_file() and rel != "imsmanifest.xml":
                    z.write(
                        f,
                        rel,
                        compress_type=zipfile.ZIP_STORED if f.suffix.lower() in NO_COMPRESS else zipfile.ZIP_DEFLATED,
                    )
    return buf.getvalue(), time.perf_counter() - t0
