"""Pruebas del tono de marca blanca de gen-backgrounds.py. Correr con: python3 -m unittest discover builders/tests"""
import importlib.util, os, unittest

HERE = os.path.dirname(os.path.abspath(__file__))

try:
    spec = importlib.util.spec_from_file_location("gen_backgrounds", os.path.join(HERE, "..", "gen-backgrounds.py"))
    gb = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gb)
except ImportError:  # pragma: no cover, needs Pillow
    gb = None


@unittest.skipIf(gb is None, "Pillow no está instalado")
class Tone(unittest.TestCase):
    def test_tone_swaps_both_blob_colours(self):
        pal = gb.tone("#1d4ed8, #f59e0b")
        self.assertEqual(pal, {"cyan": (29, 78, 216), "red": (245, 158, 11)})
        im = gb.blob_bg([(0.5, 0.5, 0.4, "cyan", 200)], palette=pal)
        self.assertEqual(im.getpixel((240, 135))[:3], (29, 78, 216))

    def test_default_palette_is_noisia(self):
        im = gb.blob_bg([(0.5, 0.5, 0.4, "red", 200)])
        self.assertEqual(im.getpixel((240, 135))[:3], gb.RED)

    def test_bad_tone_raises(self):
        for bad in ("#123456", "#12345,#abcdef", "azul,rojo"):
            with self.assertRaises(ValueError):
                gb.tone(bad)


if __name__ == "__main__":
    unittest.main()
