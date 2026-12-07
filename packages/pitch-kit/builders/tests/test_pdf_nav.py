"""Pruebas de pdf-nav.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, os, random, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("pdf_nav", os.path.join(HERE, "..", "pdf-nav.py"))
nav = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nav)

try:
    import fitz
    from PIL import Image
except ImportError:  # pragma: no cover
    fitz = None

W, H = 960, 540   # points; the 1920 canvas is 2 px per point
HTML = ('<section class="slide" id="p01" data-kind="cover" data-label="Portada"><a href="#p03">índice</a></section>'
        '<section class="slide" id="p02" data-label="Datos"><a href="https://example.com/post">Ver publicación</a></section>'
        '<section class="slide" id="p03" data-kind="subcover" data-label="Capítulo"><a href="#p02">datos</a></section>')


def noise(w, h, mode="RGB", seed=1):
    rnd = random.Random(seed)
    im = Image.frombytes(mode, (w, h), bytes(rnd.getrandbits(8) for _ in range(w * h * len(mode))))
    buf = io.BytesIO()
    im.save(buf, "PNG")
    return buf.getvalue()


def make_pdf(path):
    doc = fitz.open()
    for _ in range(3):
        doc.new_page(width=W, height=H)
    doc[0].insert_image(doc[0].rect, stream=noise(1600, 900, seed=2))                  # the cover photo
    doc[1].insert_image(fitz.Rect(40, 40, 520, 310), stream=noise(1600, 900, seed=3))  # shown at 960 px
    doc[1].insert_image(fitz.Rect(600, 40, 700, 140), stream=noise(300, 300, "RGBA", seed=4))
    doc[2].insert_image(doc[2].rect, stream=noise(1600, 900, seed=5))                  # the subcover photo
    doc[0].insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(10, 10, 100, 40), "page": 2, "to": fitz.Point(0, 0), "zoom": 0})
    doc[1].insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(10, 400, 200, 430), "uri": "https://example.com/post"})
    doc[2].insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(10, 10, 100, 40), "page": 1, "to": fitz.Point(0, 0), "zoom": 0})
    doc.save(path)


def images(path):
    """{page: [(width, raw bytes, has alpha)]}"""
    d = fitz.open(path)
    out = {}
    for i, p in enumerate(d):
        out[i] = sorted((im[2], len(d.xref_stream_raw(im[0])), bool(im[1])) for im in p.get_images(full=True))
    return out


class Pure(unittest.TestCase):
    def test_target_width_keeps_one_and_a_half_times_the_shown_size(self):
        self.assertEqual(nav.target_width(640, 960, 2400), 1440)
        self.assertEqual(nav.target_width(1600, 300, 2400), 1600)
        self.assertEqual(nav.target_width(640, 1800, 2000), 2000)   # never above the original

    def test_protected_pages_are_cover_and_subcovers(self):
        self.assertEqual(nav.protected_pages(HTML), {0, 2})
        plain = HTML.replace(' data-kind="cover"', "")
        self.assertEqual(nav.protected_pages(plain), {0, 2})        # the first slide is the cover
        self.assertEqual(nav.protected_pages(HTML.replace("subcover", "body")), {0})


@unittest.skipIf(fitz is None, "PyMuPDF o Pillow no están instalados")
class Run(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.pdf = os.path.join(self.tmp.name, "deck.pdf")
        make_pdf(self.pdf)
        self.before = images(self.pdf)

    def tearDown(self):
        self.tmp.cleanup()

    def test_under_the_limit_nothing_is_recompressed(self):
        fails, _, level = nav.run(self.pdf, HTML, max_mb=100, log=lambda *_: None)
        self.assertEqual(fails, [])
        self.assertIsNone(level)
        self.assertEqual([w for w, _, _ in images(self.pdf)[1]], [w for w, _, _ in self.before[1]])

    def test_compression_spares_covers_alpha_and_sharpness_and_keeps_links(self):
        fails, _, level = nav.run(self.pdf, HTML, max_mb=0.01, log=lambda *_: None)
        self.assertEqual(fails, [], "the internal and external links survive")
        self.assertEqual(level, nav.LEVELS[-1])
        after = images(self.pdf)
        self.assertEqual(after[0][0][0], 1600, "the cover photo keeps its width")
        self.assertEqual(after[2][0][0], 1600, "the subcover photo keeps its width")
        alpha = [x for x in after[1] if x[2]]
        self.assertEqual(alpha[0][0], 300, "an image with transparency is not touched")
        photo = [x for x in after[1] if not x[2]][0]
        before = [x for x in self.before[1] if not x[2]][0]
        self.assertGreaterEqual(photo[0], 1440, "never below 1.5 x its 960 px on the slide")
        self.assertLess(photo[1], before[1], "the body photo got lighter")

    def test_out_leaves_the_original(self):
        out = os.path.join(self.tmp.name, "light.pdf")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(nav.main([self.pdf, "--html", self._html(), "--out", out, "--max-mb", "0.01"]), 0)
        self.assertEqual(images(self.pdf), self.before)
        self.assertTrue(os.path.exists(out))

    def _html(self):
        p = os.path.join(self.tmp.name, "index.html")
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(HTML)
        return p


if __name__ == "__main__":
    unittest.main()
