"""Автоматичні тести. Запуск:  py -m unittest tests.test_all -v
Тести, яким потрібен LibreOffice (презентації) або Node.js (імітація LMS), пропускаються, якщо цих програм немає."""

import io, os, shutil, tempfile, unittest, zipfile
from pathlib import Path

ROOT = Path(__file__).parent.parent
os.environ["SCORMGEN_DATA"] = tempfile.mkdtemp()
_DEV_SOFFICE = "/mnt/skills/public/docx/scripts/office/soffice.py"  # лише в середовищі розробника
if Path(_DEV_SOFFICE).exists():
    os.environ.setdefault("SCORMGEN_SOFFICE", "python3 " + _DEV_SOFFICE)

from scormgen.lesson import new_lesson, add_files, check, clean_questions
from scormgen.convert import LessonError, soffice
from scormgen.package import build_package
from scormgen.check import check_package, build_and_check, is_hevc

EX = ROOT / "examples"
NEED_LO = unittest.skipUnless(soffice(), "потрібен LibreOffice (презентації PPTX)")
NEED_NODE = unittest.skipUnless(
    shutil.which("node") and (ROOT / "node_modules" / "jsdom").exists(), "потрібні Node.js і jsdom (npm install)"
)


def lesson(files=("video.mp4", "lesson.pdf"), with_test=False):
    """Заняття з прикладів; за потреби — з тестом із двох питань."""
    L, a = new_lesson("Тестове заняття"), Path(tempfile.mkdtemp())
    add_files(L, [EX / f for f in files], a)
    if with_test:
        L["test_enabled"] = True
        L["test"].update(
            pass_=70,
            attempts=2,
            questions=[
                {"type": "single", "text": "Перше питання?", "options": ["так", "ні"], "correct": [0]},
                {"type": "multiple", "text": "Друге питання?", "options": ["a", "b", "c"], "correct": [0, 2]},
            ],
        )
    return L, a


def change(data: bytes, fn) -> bytes:
    """Копія ZIP, у якій fn(ім'я, вміст) замінює (або видаляє — None) файли. Так навмисно «ламаємо» пакет."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as zi, zipfile.ZipFile(out, "w") as zo:
        for n in zi.namelist():
            b = fn(n, zi.read(n))
            if b is not None:
                zo.writestr(n, b)
    return out.getvalue()


class Model(unittest.TestCase):
    def test_files_become_steps(self):
        L, a = lesson()
        self.assertEqual([s["type"] for s in L["steps"]], ["video", "pdf"])
        self.assertEqual(check(L, {f.name for f in a.iterdir()}), [])

    def test_unsupported_file_is_reported(self):
        L, a = new_lesson(), Path(tempfile.mkdtemp())
        (a / "x.txt").write_text("x")
        r = add_files(L, [a / "x.txt"], a / "f")
        self.assertEqual(L["steps"], [])
        self.assertTrue(r["warnings"])

    def test_blank_rows_are_ignored(self):
        q = clean_questions(
            [
                {"type": "single", "text": "П?", "options": ["так", "", "ні", ""], "correct": [2]},
                {"type": "single", "text": "", "options": ["", ""], "correct": []},
            ]
        )
        self.assertEqual(
            q, [{"type": "single", "text": "П?", "options": ["так", "ні"], "correct": [1]}]
        )  # номер правильної перераховано

    def test_problems_are_explained(self):
        L, a = lesson()
        L["test_enabled"] = True
        self.assertTrue(
            any("немає жодного заповненого питання" in p["msg"] for p in check(L, {f.name for f in a.iterdir()}))
        )
        L["test"]["questions"] = [{"type": "single", "text": "П?", "options": ["а", "б"], "correct": []}]
        self.assertTrue(any("правильну" in p["msg"] for p in check(L, {f.name for f in a.iterdir()})))
        L["theme"]["links"] = [{"label": "x", "url": "javascript:alert(1)"}]  # небезпечне посилання
        self.assertTrue(any("http" in p["msg"] for p in check(L, {f.name for f in a.iterdir()})))


class Package(unittest.TestCase):
    def test_structure_and_design(self):
        L, a = lesson(with_test=True)
        L["theme"].update(preset="olive", radius="pill", labels={"next": "Вперед"})
        data, _ = build_package(L, a, "1.2")
        z = zipfile.ZipFile(io.BytesIO(data))
        names = z.namelist()
        man = z.read("imsmanifest.xml").decode()
        self.assertEqual(names[0], "imsmanifest.xml")
        self.assertEqual(man.count('adlcp:scormtype="sco"'), 1)
        self.assertIn("<adlcp:masteryscore>70</adlcp:masteryscore>", man)
        course = z.read("player/course-data.js").decode()
        self.assertIn('"pill"', course)
        self.assertIn('"Вперед"', course)
        self.assertIn('"quiz"', course)
        self.assertEqual(
            z.getinfo([n for n in names if n.endswith(".mp4")][0]).compress_type, zipfile.ZIP_STORED
        )  # відео без перестискання

    def test_refuses_invalid_lesson(self):
        with self.assertRaises(LessonError):
            build_package(new_lesson(), Path(tempfile.mkdtemp()), "1.2")

    def test_preview_ignores_incomplete_test(self):
        L, a = lesson()
        L["test_enabled"] = True
        L["test"]["questions"] = [{"type": "single", "text": "Неповне", "options": ["а", "б"], "correct": []}]
        data, _ = build_package(L, a, "1.2", preview=True)
        self.assertNotIn("Неповне", zipfile.ZipFile(io.BytesIO(data)).read("player/course-data.js").decode())

    def test_bad_pdf_messages(self):
        import pymupdf

        a = Path(tempfile.mkdtemp())
        (a / "bad.pdf").write_bytes("не pdf".encode())
        d = pymupdf.open()
        d.new_page()
        d.save(str(a / "enc.pdf"), encryption=pymupdf.PDF_ENCRYPT_AES_256, user_pw="1", owner_pw="2")
        for f, word in (("bad.pdf", "пошкоджений"), ("enc.pdf", "паролем")):
            L = new_lesson("Т")
            add_files(L, [a / f], a)
            with self.assertRaises(LessonError) as e:
                build_package(L, a, "1.2")
            self.assertIn(word, e.exception.problems[0]["msg"])

    @NEED_LO
    def test_presentation(self):
        L, a = lesson(("slides.pptx",))
        data, _ = build_package(L, a, "1.2")
        self.assertTrue(any(n.endswith(".jpg") and "/s" in n for n in zipfile.ZipFile(io.BytesIO(data)).namelist()))


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        L, a = lesson(with_test=True)
        cls.L = L
        cls.data = {p: build_package(L, a, p)[0] for p in ("1.2", "2004")}

    def test_static_levels_find_broken_archive(self):
        d = self.data["1.2"]
        self.assertTrue(check_package(d, functional=False).passed)
        self.assertFalse(
            check_package(change(d, lambda n, b: None if n == "imsmanifest.xml" else b), functional=False).passed
        )  # немає маніфесту
        self.assertFalse(
            check_package(change(d, lambda n, b: None if n.endswith(".mp4") else b), functional=False).passed
        )  # немає відео
        self.assertFalse(
            check_package(
                change(
                    d,
                    lambda n, b: (
                        b.replace(b'identifierref="RES-PLAYER"', b'identifierref="X"') if n == "imsmanifest.xml" else b
                    ),
                ),
                functional=False,
            ).passed
        )

    def test_moodle_warning_for_2004(self):
        self.assertTrue(any("Moodle" in c.name for c in check_package(self.data["2004"], functional=False).warnings))

    @NEED_NODE
    def test_lms_imitation_passes_good_packages(self):
        for p, d in self.data.items():
            rep = check_package(d)
            self.assertTrue(rep.passed, (p, [c.message for c in rep.checks if not c.ok]))

    @NEED_NODE
    def test_lms_imitation_finds_behaviour_defects(self):
        d = self.data["1.2"]
        broken = {
            "сторінка не звертається до LMS": lambda n, b: (
                b"<html><body>?</body></html>" if n == "player/index.html" else b
            ),
            "зламане блокування кроків": lambda n, b: (
                b.replace(b"const locked = (k) => !FREE &&", b"const locked = (k) => false &&")
                if n.endswith("player.js")
                else b
            ),
            "неправильний статус": lambda n, b: (
                b.replace(b'passed ? "passed" : "failed")', b'passed ? "pass" : "fail")')
                if n.endswith("shim.js")
                else b
            ),
        }
        for name, fn in broken.items():
            self.assertFalse(check_package(change(d, fn)).passed, name)

    def test_hevc_detection(self):
        a = Path(tempfile.mkdtemp())
        (a / "h.mp4").write_bytes(b"\0" * 50 + b"hvc1")
        self.assertTrue(is_hevc(a / "h.mp4"))
        self.assertFalse(is_hevc(EX / "video.mp4"))


class Server(unittest.TestCase):
    def test_full_flow(self):
        from fastapi.testclient import TestClient
        from scormgen.server import app

        c = TestClient(app)
        self.assertEqual(c.get("/").status_code, 200)
        self.assertEqual(
            c.post("/api/lessons", files=[("files", ("a.txt", b"x"))]).status_code, 400
        )  # непідтримуваний файл
        lid = c.post("/api/lessons", files=[("files", ("відео.mp4", (EX / "video.mp4").read_bytes()))]).json()["id"]
        L = c.get(f"/api/lessons/{lid}").json()["lesson"]
        L["title"] = "Змінено"
        self.assertEqual(c.put(f"/api/lessons/{lid}", json=L).json()["problems"], [])
        r = c.post(f"/api/lessons/{lid}/files", files=[("files", ("doc.pdf", (EX / "lesson.pdf").read_bytes()))]).json()
        self.assertEqual(len(r["lesson"]["steps"]), 2)
        pv = c.post(f"/api/lessons/{lid}/preview").json()
        self.assertEqual(c.get(pv["url"]).status_code, 200)
        b = c.post(f"/api/lessons/{lid}/build", json={"functional": False}).json()
        self.assertTrue(b["results"][0]["passed"])
        z = zipfile.ZipFile(io.BytesIO(c.get(b["results"][0]["download"]).content))
        self.assertEqual(z.namelist()[0], "imsmanifest.xml")
        self.assertEqual(c.post("/api/sample").status_code, 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)
