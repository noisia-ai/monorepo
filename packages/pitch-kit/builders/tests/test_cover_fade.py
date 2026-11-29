"""Pruebas de cover-fade.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, os, tempfile, unittest
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("cover_fade", os.path.join(HERE, "..", "cover-fade.py"))
cf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cf)


def run(*args):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = cf.main(list(args))
    return code, out.getvalue()


class CoverFade(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.src = os.path.join(self.d.name, "scene.png")
        Image.new("RGB", (1500, 1000), (40, 60, 80)).save(self.src)   # a dark 3:2 scene
        self.out = os.path.join(self.d.name, "cover.jpg")

    def tearDown(self):
        self.d.cleanup()

    def test_canvas_white_left_image_right(self):
        code, _ = run(self.src, self.out)
        self.assertEqual(code, 0)
        with Image.open(self.out) as im:
            self.assertEqual(im.size, (1920, 1080))
            self.assertEqual(im.mode, "RGB")
            self.assertGreater(min(im.getpixel((200, 540))), 250)
            self.assertLess(max(im.getpixel((1800, 540))), 100)

    def test_copy_box_over_the_image_fails(self):
        code, out = run(self.src, self.out, "--copy", "110,300,1300,500")
        self.assertEqual(code, 1)
        self.assertIn("BAJA", out)

    def test_copy_box_left_of_the_fade_passes(self):
        code, out = run(self.src, self.out, "--copy", "110,300,680,500")
        self.assertEqual(code, 0, out)

    def test_wide_image_is_cropped_from_the_left(self):
        wide = os.path.join(self.d.name, "wide.png")
        im = Image.new("RGB", (3000, 1000), (255, 0, 0))
        im.paste((0, 0, 255), (2000, 0, 3000, 1000))
        im.save(wide)
        run(wide, self.out)
        with Image.open(self.out) as res:
            r, g, b = res.getpixel((1900, 540))
            self.assertGreater(b, r)


if __name__ == "__main__":
    unittest.main()
