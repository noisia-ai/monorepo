"""Pruebas de check-pdf.py. Correr con: python3 -m unittest discover builders/tests

También prueban lo que el docstring de check-pdf afirma sobre aligerar un PDF con PyMuPDF:
`show_pdf_page` tira las ligas; `insert_pdf` y guardar con `garbage=4` las conservan."""
import contextlib, importlib.util, io, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_pdf", os.path.join(HERE, "..", "check-pdf.py"))
ck = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ck)

try:
    import fitz
except ImportError:  # pragma: no cover
    fitz = None

HTML = ('<html><body>'
        '<section class="slide" data-label="Uno"><p>“una cita”</p><a class="qcta" href="https://example.com/post?a=1&amp;b=2">Ver publicación</a></section>'
        '<section class="slide" data-label="Dos" id="dos"><a href="#1">volver</a></section>'
        '</body></html>')
W, H = 960, 540


def png(w, h, color=(200, 210, 220)):
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color).save(buf, "PNG")
    return buf.getvalue()


def make_pdf(bg=(True, True), links=True, cover_px=1920):
    doc = fitz.open()
    for i in range(2):
        page = doc.new_page(width=W, height=H)
        if bg[i]:
            page.insert_image(page.rect, stream=png(cover_px if i == 0 else 64, (cover_px if i == 0 else 64) * 9 // 16))
        page.insert_text((60, 100), f"slide {i + 1}", fontsize=24)
    if links:
        doc[0].insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(50, 400, 250, 430), "uri": "https://example.com/post?a=1&b=2"})
        doc[1].insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(50, 400, 250, 430), "page": 0, "to": fitz.Point(0, 0), "zoom": 0})
    return doc


@unittest.skipIf(fitz is None, "PyMuPDF no está instalado")
class Links(unittest.TestCase):
    def test_links_survive(self):
        self.assertEqual(ck.check_links(make_pdf(), ck.expected_links(HTML)), [])

    def test_missing_links_fail_and_can_be_allowed(self):
        fails = ck.check_links(make_pdf(links=False), ck.expected_links(HTML))
        self.assertEqual(len(fails), 2)
        self.assertTrue(any("example.com" in f for f in fails))
        self.assertTrue(any("interna" in f for f in fails))
        fails = ck.check_links(make_pdf(links=False), ck.expected_links(HTML), allow=["https://example.com/"])
        self.assertEqual(len(fails), 1)

    def test_unresolved_internal_link_fails(self):
        src = HTML.replace('href="#1"', 'href="#no-existe"')
        self.assertTrue(any("sin destino" in f for f in ck.check_links(make_pdf(), ck.expected_links(src))))

    def test_show_pdf_page_drops_links_insert_pdf_and_garbage_keep_them(self):
        src = make_pdf()
        shown = fitz.open()
        for p in src:
            shown.new_page(width=W, height=H).show_pdf_page(fitz.Rect(0, 0, W, H), src, p.number)
        self.assertEqual(len(ck.check_links(shown, ck.expected_links(HTML))), 2)
        kept = fitz.open()
        kept.insert_pdf(src)
        self.assertEqual(ck.check_links(kept, ck.expected_links(HTML)), [])
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "light.pdf")
            kept.save(path, garbage=4, deflate=True)
            self.assertEqual(ck.check_links(fitz.open(path), ck.expected_links(HTML)), [])

    def test_url_encoding_is_normalised(self):
        self.assertEqual(ck.norm_url("https://example.com/caf%C3%A9/"), ck.norm_url("https://example.com/café"))


@unittest.skipIf(fitz is None, "PyMuPDF no está instalado")
class Backgrounds(unittest.TestCase):
    LAYOUT = {"slides": [{"n": 1, "label": "Uno", "kind": "cover", "bg": True, "imgs": [[1920, 1080, 1920, 1080]]},
                         {"n": 2, "label": "Dos", "kind": "body", "bg": True, "imgs": []}]}

    def test_page_without_its_background_fails(self):
        self.assertEqual(ck.check_backgrounds(make_pdf(), self.LAYOUT), [])
        fails = ck.check_backgrounds(make_pdf(bg=(True, False)), self.LAYOUT)
        self.assertEqual(len(fails), 1)
        self.assertIn("página 2", fails[0])

    def test_cover_downscaled_below_one_and_a_half_fails(self):
        layout = {"slides": [dict(self.LAYOUT["slides"][0], imgs=[[1920, 1080, 2400, 1350]])]}
        self.assertEqual(ck.check_covers(make_pdf(cover_px=2400), layout), [])
        self.assertTrue(ck.check_covers(make_pdf(cover_px=1200), layout))


@unittest.skipIf(fitz is None, "PyMuPDF no está instalado")
class Cli(unittest.TestCase):
    def test_page_count_and_exit_codes(self):
        with tempfile.TemporaryDirectory() as d:
            pdf, html = os.path.join(d, "deck.pdf"), os.path.join(d, "index.html")
            make_pdf().save(pdf)
            with open(html, "w", encoding="utf-8") as fh:
                fh.write(HTML)
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(ck.main([pdf, "--html", html, "--skip", "tamaños"]), 0)
                with open(html, "w", encoding="utf-8") as fh:
                    fh.write(HTML.replace("</body>", '<section class="slide"></section></body>'))
                self.assertEqual(ck.main([pdf, "--html", html, "--skip", "tamaños"]), 1)
            self.assertIn("3 slides", out.getvalue())


if __name__ == "__main__":
    unittest.main()
