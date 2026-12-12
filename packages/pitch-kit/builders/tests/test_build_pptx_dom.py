"""Tests for build-pptx-dom.py's drawing half (no Chrome needed).
Run with: python3 -m unittest discover builders/tests"""
import importlib.util, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("build_pptx_dom", os.path.join(HERE, "..", "build-pptx-dom.py"))
bpd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bpd)

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from pptx.util import Emu

TEAL = {"hex": "008a8a", "a": 1}
INK = {"hex": "0a0a0a", "a": 1}


def run(t, size=20, w=400, **kw):
    return {"t": t, "font": "Google Sans", "size": size, "w": w, "i": False, "c": INK, "ls": 0, **kw}


def capture(*items):
    return {"slides": [{"n": 1, "id": "s1", "label": "", "items": list(items)}]}


class Helpers(unittest.TestCase):
    def test_hexcolor(self):
        self.assertEqual(bpd.hexcolor("#0af"), "00aaff")
        self.assertEqual(bpd.hexcolor("#008a8a"), "008a8a")
        self.assertEqual(bpd.hexcolor("rgb(0, 138, 138)"), "008a8a")
        self.assertEqual(bpd.hexcolor("rgba(226 84 60 / 0.5)"), "e2543c")
        self.assertEqual(bpd.hexcolor("transparent"), "cccccc")

    def test_parse_range(self):
        self.assertEqual(bpd.parse_range(None, 4), [1, 2, 3, 4])
        self.assertEqual(bpd.parse_range("1-3,7", 10), [1, 2, 3, 7])

    def test_px_to_emu_fills_a_16_9_slide(self):
        self.assertEqual(bpd.E(1920), Emu(12192000))
        self.assertEqual(bpd.E(1080), Emu(6858000))


class Filters(unittest.TestCase):
    def test_brightness_zero_then_invert_makes_a_white_mark(self):
        from PIL import Image
        im = Image.new("RGBA", (4, 4), (200, 30, 30, 255))
        im.putpixel((0, 0), (0, 0, 0, 0))
        out = bpd.css_filter(im, "brightness(0) invert(1)")
        self.assertEqual(out.getpixel((1, 1)), (255, 255, 255, 255))
        self.assertEqual(out.getpixel((0, 0))[3], 0)

    def test_invert_and_brightness_in_order(self):
        from PIL import Image
        im = Image.new("RGB", (1, 1), (10, 10, 10))
        self.assertEqual(bpd.css_filter(im, "invert(1) brightness(2)").getpixel((0, 0))[:3], (255, 255, 255))

    def test_no_filter_returns_the_image(self):
        from PIL import Image
        im = Image.new("RGB", (1, 1), (10, 20, 30))
        self.assertIs(bpd.css_filter(im, None), im)


class Build(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.index = os.path.join(self.d.name, "index.html")
        with open(self.index, "w") as f:
            f.write("<html></html>")
        self.out = os.path.join(self.d.name, "out.pptx")

    def tearDown(self):
        self.d.cleanup()

    def shapes(self, *items):
        stats = bpd.build(capture(*items), self.index, self.out, {}, work=self.d.name)
        prs = Presentation(self.out)
        self.assertEqual((prs.slide_width, prs.slide_height), (bpd.E(1920), bpd.E(1080)))
        return stats, list(prs.slides[0].shapes)

    def test_text_keeps_runs_font_and_trims_edges(self):
        _, sh = self.shapes({"t": "text", "x": 100, "y": 100, "w": 600, "h": 30, "align": "l", "lh": 30, "nl": 1,
                             "single": True, "op": 1,
                             "runs": [{"br": True}, run("  34% ", 40, 700, c=TEAL), run("of the conversation  ")]})
        tb = sh[0]
        runs = tb.text_frame.paragraphs[0].runs
        self.assertEqual([r.text for r in runs], ["34% ", "of the conversation"])
        self.assertTrue(runs[0].font.bold)
        self.assertEqual(str(runs[0].font.color.rgb), "008A8A")
        self.assertEqual(runs[1].font.size.pt, 10)  # 20 px at half a point per px
        self.assertEqual(runs[0].font.name, bpd.FONT)
        self.assertFalse(tb.text_frame.word_wrap)

    def test_single_link_goes_on_the_box(self):
        _, sh = self.shapes({"t": "text", "x": 0, "y": 0, "w": 200, "h": 20, "align": "l", "lh": 20, "nl": 1, "op": 1,
                             "runs": [run("see post", link="https://example.com/p/1")]})
        self.assertEqual(sh[0].click_action.hyperlink.address, "https://example.com/p/1")

    def test_card_with_uniform_border_is_one_rounded_shape(self):
        side = {"w": 1, "c": {"hex": "eeeeee", "a": 1}}
        stats, sh = self.shapes({"t": "box", "x": 10, "y": 10, "w": 300, "h": 200, "fill": {"hex": "fafafa", "a": 1},
                                 "sides": [side] * 4, "radius": 16, "op": 1, "cls": "card"})
        self.assertEqual(len(sh), 1)
        self.assertEqual(sh[0].shape_type, MSO_SHAPE_TYPE.AUTO_SHAPE)
        self.assertEqual(str(sh[0].fill.fore_color.rgb), "FAFAFA")
        self.assertEqual(stats["box"], 1)

    def test_one_sided_border_becomes_a_bar(self):
        side = {"w": 1, "c": {"hex": "eeeeee", "a": 1}}
        none = {"w": 0, "c": None}
        _, sh = self.shapes({"t": "box", "x": 0, "y": 0, "w": 300, "h": 40, "fill": None,
                             "sides": [none, none, side, none], "radius": 0, "op": 1})
        self.assertEqual([s.name for s in sh], ["Border"])
        self.assertAlmostEqual(sh[0].top, bpd.E(39), delta=1)

    def test_line_and_bad_item_do_not_stop_the_slide(self):
        stats, sh = self.shapes({"t": "line", "a": [0, 0], "b": [100, 0], "c": TEAL, "w": 2, "op": 1},
                                {"t": "png", "x": 0, "y": 0, "w": 10, "h": 10, "data": "data:image/png;base64,broken"})
        self.assertEqual(stats["line"], 1)
        self.assertEqual(stats["png"], 0)
        self.assertEqual(len(sh), 1)

    def test_filtered_raster_logo_is_drawn_filtered(self):
        from PIL import Image
        logo = os.path.join(self.d.name, "logo.png")
        Image.new("RGBA", (10, 10), (20, 40, 200, 255)).save(logo)
        _, sh = self.shapes({"t": "img", "x": 0, "y": 0, "w": 10, "h": 10, "src": "logo.png", "op": 1,
                             "filter": "brightness(0) invert(1)"})
        from io import BytesIO
        px = Image.open(BytesIO(sh[0].image.blob)).convert("RGBA").getpixel((5, 5))
        self.assertEqual(px, (255, 255, 255, 255))

    def test_speaker_notes(self):
        bpd.build(capture(), self.index, self.out, {}, notes={"1": "say this"}, work=self.d.name)
        self.assertEqual(Presentation(self.out).slides[0].notes_slide.notes_text_frame.text, "say this")


if __name__ == "__main__":
    unittest.main()
