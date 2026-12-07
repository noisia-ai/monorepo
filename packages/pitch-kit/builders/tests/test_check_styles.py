"""Pruebas de check-styles.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_styles", os.path.join(HERE, "..", "check-styles.py"))
cs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cs)


def run(html, extra_css=None):
    """Write a deck, run main() on it, return (exit code, printed text)."""
    with tempfile.TemporaryDirectory() as d:
        if extra_css is not None:
            with open(os.path.join(d, "propio.css"), "w", encoding="utf-8") as fh:
                fh.write(extra_css)
        path = os.path.join(d, "index.html")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(html)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cs.main([path])
        return code, out.getvalue()


ENGINE_LINKS = '<link rel="stylesheet" href="deck.css"><link rel="stylesheet" href="deck-components.css">'


def deck(style="", body="<p>hola</p>", head=ENGINE_LINKS):
    return f"<!doctype html><html><head>{head}<style>{style}</style></head><body>{body}</body></html>"


class PseudoClassSelectors(unittest.TestCase):
    """The case that shipped: a selector with a pseudo-class on the same line hid its stripe."""

    def test_first_child_on_same_line(self):
        code, out = run(deck(".geot tr.gen td:first-child{border-left:4px solid coral}"))
        self.assertEqual(code, 1, out)
        self.assertIn("border-left", out)

    def test_hover(self):
        code, out = run(deck(".card:hover { box-shadow: 0 2px 8px #0003 }"))
        self.assertEqual(code, 1, out)
        self.assertIn("box-shadow", out)

    def test_not(self):
        code, out = run(deck(".row:not(.last){border-top:3px solid var(--teal)}"))
        self.assertEqual(code, 1, out)
        self.assertIn("border-top", out)

    def test_two_rules_on_one_line(self):
        code, out = run(deck(".a{color:red} .b:nth-child(2){filter:blur(2px)}"))
        self.assertEqual(code, 1, out)
        self.assertIn("filter", out)

    def test_neutral_hairline_passes(self):
        code, out = run(deck("td:first-child{border-left:1px solid var(--border-subtle)}"))
        self.assertEqual(code, 0, out)
        self.assertIn("limpio", out)

    def test_allow_comment(self):
        code, out = run(deck("td:first-child{border-left:4px solid coral} /* check-styles: allow tabla */"))
        self.assertEqual(code, 0, out)

    def test_own_css_file(self):
        code, out = run(deck(head=ENGINE_LINKS + '<link rel="stylesheet" href="propio.css">'),
                        extra_css="li:last-child{border-top:2px solid #e85d4a}\n")
        self.assertEqual(code, 1, out)
        self.assertIn("propio.css:1", out)


class EngineClassClash(unittest.TestCase):
    """A deck's own `.mini` inherited the engine's 120 x 9 px bar and cut every note to 9 px."""

    def test_own_mini_warns_without_failing(self):
        code, out = run(deck(".mini{color:#333}"))
        self.assertEqual(code, 0, out)
        self.assertIn("aviso", out)
        self.assertIn(".mini", out)
        self.assertIn("deck-components.css", out)

    def test_bare_class_with_pseudo_warns(self):
        code, out = run(deck(".mini:hover{color:#333}"))
        self.assertIn("aviso", out)

    def test_scoped_or_compound_tweak_is_quiet(self):
        code, out = run(deck(".panel .mini{color:#333} .mini.mine{color:#333} .gterm h4{font-size:27px} .mi-nota{color:#333}"))
        self.assertNotIn("aviso", out)

    def test_allow_silences_warning(self):
        code, out = run(deck(".gloss{gap:44px 72px} /* check-styles: allow ajuste del glosario */"))
        self.assertNotIn("aviso", out)

    def test_bare_class(self):
        self.assertEqual(cs.bare_class(".mini"), "mini")
        self.assertEqual(cs.bare_class(".mini::after"), "mini")
        self.assertEqual(cs.bare_class(".row:not(.last)"), "row")
        self.assertIsNone(cs.bare_class(".panel > .mini"))
        self.assertIsNone(cs.bare_class("div.mini"))
        self.assertIsNone(cs.bare_class(".gterm h4"))

    def test_engine_list_has_mini(self):
        self.assertIn("mini", cs.engine_classes())


class TypeScale(unittest.TestCase):
    """Zoom, per-deck sizes and giant content titles were rejected on 7 Dec 2026 (LAYOUTS.md, Type scale)."""

    def test_zoom_in_style_block(self):
        code, out = run(deck(".slide .frame{zoom:.9}"))
        self.assertEqual(code, 1, out)
        self.assertIn("zoom", out)

    def test_zoom_inline(self):
        code, out = run(deck(body='<div class="frame" style="zoom:0.85">x</div>'))
        self.assertEqual(code, 1, out)

    def test_zoom_one_passes(self):
        code, out = run(deck(".x{zoom:1}"))
        self.assertEqual(code, 0, out)

    def test_font_size_on_engine_class_fails(self):
        for css in (".mini{font-size:14px}", ".panel .reading p{font-size:20px}", ".card.mia{font-size:19px}",
                    ".hl{font-size:40px}"):
            code, out = run(deck(css))
            self.assertEqual(code, 1, css + "\n" + out)
            self.assertIn("clase del engine", out)

    def test_background_on_engine_class_fails(self):
        for css in (".card{background:#0b1f2a}", ".panel .card{background-color:#0b1f2a}"):
            code, out = run(deck(css))
            self.assertEqual(code, 1, css + "\n" + out)
            self.assertIn("background", out)

    def test_background_on_own_variant_passes(self):
        code, out = run(deck(".hc.hatch{background:repeating-linear-gradient(45deg,#f1f2f5,#f1f2f5 5px,#e3e5ea 5px,#e3e5ea 10px)}"))
        self.assertEqual(code, 0, out)

    def test_closing_slide_title_is_free(self):
        body = ('<deck-stage class="deck-dense"><section class="slide" data-kind="closing">'
                '<h2 class="title" style="font-size:84px">Gracias</h2></section></deck-stage>')
        code, out = run(deck(body=body))
        self.assertEqual(code, 0, out)

    def test_own_class_size_passes(self):
        code, out = run(deck(".mi-nota{font-size:15px} .mi-caja{background:#fafafa}"))
        self.assertEqual(code, 0, out)

    def test_engine_override_in_own_css_file(self):
        code, out = run(deck(head=ENGINE_LINKS + '<link rel="stylesheet" href="propio.css">'), extra_css=".qmini .qt{font-size:22px}\n")
        self.assertEqual(code, 1, out)
        self.assertIn("propio.css:1", out)

    def test_allow_comment_on_override(self):
        code, out = run(deck(".card{background:#fafafa} /* check-styles: allow tarjeta principal */"))
        self.assertEqual(code, 0, out)

    def test_giant_own_title_fails_in_study(self):
        code, out = run(deck(".mi-title{font-size:60px}", body='<deck-stage class="deck-dense"></deck-stage>'))
        self.assertEqual(code, 1, out)
        self.assertIn("título de contenido a 60px", out)

    def test_giant_own_title_warns_in_pitch(self):
        code, out = run(deck(".mi-title{font-size:60px}", body="<deck-stage></deck-stage>"))
        self.assertEqual(code, 0, out)
        self.assertIn("aviso: título de contenido", out)

    def test_cover_title_is_free(self):
        code, out = run(deck(".cover-title{font-size:84px} .subportada h2{font-size:72px}",
                             body='<deck-stage class="deck-dense"></deck-stage>'))
        self.assertEqual(code, 0, out)

    def test_inline_title_on_content_slide(self):
        body = ('<deck-stage class="deck-dense"><section class="slide"><h2 class="hl" style="font-size:64px">T</h2>'
                '</section><section class="slide cover"><h1 class="title" style="font-size:88px">P</h1></section></deck-stage>')
        code, out = run(deck(body=body))
        self.assertEqual(code, 1, out)
        self.assertIn("64px", out)
        self.assertNotIn("88px", out)

    def test_commercial_credentials_own_their_classes(self):
        """Rule 10 of AGENTS.md: credentials link the tokens only and define .card/.chip/.foot themselves."""
        code, out = run(deck(".card{background:#fff;font-size:18px} .foot{font-size:14px}",
                             head='<link rel="stylesheet" href="noisia-tokens.css">'))
        self.assertEqual(code, 0, out)

    def test_study_scale_read_from_engine(self):
        self.assertEqual(cs.study_title_px(), 46.0)


class EmDash(unittest.TestCase):
    def test_em_dash_in_title(self):
        code, out = run(deck(head="<title>Estudio — 2026</title>"))
        self.assertEqual(code, 1, out)
        self.assertIn("em dash", out)


if __name__ == "__main__":
    unittest.main()
