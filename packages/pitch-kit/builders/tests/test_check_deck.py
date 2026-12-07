"""Pruebas de check-deck.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, json, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_deck", os.path.join(HERE, "..", "check-deck.py"))
cd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cd)


def deck(*sections):
    return "<html><body><deck-stage>" + "".join(sections) + "</deck-stage></body></html>"


def sec(inner, label="", kind="", cls="slide", sid=""):
    attrs = f' data-label="{label}"' if label else ""
    attrs += f' data-kind="{kind}"' if kind else ""
    attrs += f' id="{sid}"' if sid else ""
    return f'<section class="{cls}"{attrs}>{inner}</section>'


BODY = [sec("<p>uno</p>", "Uno"), sec("<p>dos</p>", "Dos"), sec("<p>tres</p>", "Tres")]


class Refs(unittest.TestCase):
    def test_page_beyond_the_piece_fails(self):
        src = deck(*BODY, sec("<p>El detalle está en la p. 42 de la versión larga.</p>", "Cuatro"))
        fails = cd.refs(src)
        self.assertEqual(len(fails), 1)
        self.assertIn("p. 42", fails[0][1])

    def test_page_lists_and_pages_within_pass(self):
        self.assertEqual(cd.refs(deck(*BODY, sec("<p>Ver páginas 2 y 3.</p>", "Cuatro"))), [])
        self.assertTrue(cd.refs(deck(*BODY, sec("<p>Ver páginas 2 y 15.</p>", "Cuatro"))))

    def test_internal_link_to_missing_slide_or_id_fails(self):
        self.assertTrue(cd.refs(deck(*BODY, sec('<a href="#p9">ir</a>', "Cuatro"))))
        self.assertTrue(cd.refs(deck(*BODY, sec('<a href="#ficha-x">ir</a>', "Cuatro"))))
        self.assertEqual(cd.refs(deck(sec("<p>x</p>", "Uno", sid="ficha-x"), sec('<a href="#ficha-x">ir</a>', "Dos"))), [])

    def test_pointer_needs_a_resolved_link(self):
        self.assertTrue(cd.refs(deck(*BODY, sec("<p>Ver ficha de la marca.</p>", "Cuatro"))))
        ok = deck(sec("<p>x</p>", "Uno", sid="f1"), sec('<a href="#f1">Ver ficha</a>', "Dos"))
        self.assertEqual(cd.refs(ok), [])

    def test_allow_list(self):
        src = deck(*BODY, sec("<p>Fuente: informe anual, page 120.</p>", "Cuatro"))
        self.assertTrue(cd.refs(src))
        self.assertEqual(cd.refs(src, ["page 120"]), [])


FRAGS = {"cover": [("cover", {"cover-grid", "cover-meta", "title", "eyebrow", "atmos"})],
         "closing": [("closing", {"atmos", "cta-button", "title"})], "index": [], "subcover": []}
COVER = '<div class="atmos"></div><div class="cover-grid"><h1 class="title"></h1><span class="eyebrow"></span><div class="cover-meta"></div></div>'


class Provenance(unittest.TestCase):
    def test_cover_from_its_fragment_passes(self):
        fails, _ = cd.provenance(deck(sec(COVER, "Portada"), *BODY), frags=FRAGS)
        self.assertEqual(fails, [])

    def test_handmade_cover_fails_and_can_be_allowed(self):
        src = deck(sec('<div class="mi-portada"><h1 class="grande">Hola</h1></div>', "Portada"), *BODY)
        fails, _ = cd.provenance(src, frags=FRAGS)
        self.assertEqual(len(fails), 1)
        self.assertIn("hecha a mano", fails[0][1])
        self.assertEqual(cd.provenance(src, allow={"Portada"}, frags=FRAGS)[0], [])

    def test_first_slide_with_another_label_is_not_a_cover(self):
        src = deck(sec('<div class="resumen"></div>', "Resumen"), *BODY)
        self.assertEqual(cd.provenance(src, frags=FRAGS)[0], [])

    def test_closing_by_label_and_kind(self):
        src = deck(sec(COVER, "Portada"), *BODY, sec('<div class="otra"></div>', "Cierre"))
        self.assertTrue(cd.provenance(src, frags=FRAGS)[0])
        src = deck(sec(COVER, "Portada"), sec('<div class="otra"></div>', "Gracias", kind="closing"), *BODY)
        self.assertTrue(cd.provenance(src, frags=FRAGS)[0])

    def test_template_kind_without_fragment_fails(self):
        src = deck(sec(COVER, "Portada"), sec("<ol></ol>", "Índice"), *BODY)
        fails, _ = cd.provenance(src, frags=FRAGS)
        self.assertEqual(len(fails), 1)
        self.assertIn("index", fails[0][1])

    def test_real_index_subcover_and_closings_pass(self):
        frags = cd.fragments()
        real_cover = cd.read(os.path.join(cd.SLIDES, "cover", "cover.html"))
        for kind in ("index", "subcover", "closing"):
            self.assertTrue(frags[kind], f"catalog.json lists a {kind} fragment")
        for name in ("index/index.html", "subcover/subcover.html"):
            src = deck(real_cover, cd.read(os.path.join(cd.SLIDES, name)), *BODY)
            self.assertEqual(cd.provenance(src, frags=frags)[0], [], name)
        for name in ("conclusions/conclusions.html", "closing/closing-light.html", "closing/closing.html"):
            src = deck(real_cover, *BODY, cd.read(os.path.join(cd.SLIDES, name)))
            self.assertEqual(cd.provenance(src, frags=frags)[0], [], name)

    def test_handmade_index_and_subcover_fail(self):
        frags = cd.fragments()
        real_cover = cd.read(os.path.join(cd.SLIDES, "cover", "cover.html"))
        src = deck(real_cover, sec('<ol class="mi-indice"><li>Uno</li></ol>', "Índice"),
                   sec('<div class="capitulo"><h2>Dos</h2></div>', "Dos", kind="subcover"), *BODY)
        fails = cd.provenance(src, frags=frags)[0]
        self.assertEqual(sorted(f[0] for f in fails), ["Dos", "Índice"])

    def test_usage_comments_are_not_fragment_classes(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "slides"))
            frag = os.path.join(d, "slides", "x.html")
            with open(frag, "w", encoding="utf-8") as fh:
                fh.write('<!-- usa <div class="nota-de-uso"> --><section class="slide" data-kind="index"><div class="idx"></div></section>')
            cat = os.path.join(d, "catalog.json")
            with open(cat, "w", encoding="utf-8") as fh:
                json.dump({"slides": [{"id": "x", "file": frag, "provenance": "index"}]}, fh)
            self.assertNotIn("nota-de-uso", dict(cd.fragments(cat)["index"])["x"])

    def test_real_catalog_cover_fragment_passes(self):
        frags = cd.fragments()
        self.assertTrue(frags["cover"], "catalog.json lists the cover fragments")
        path = os.path.join(cd.SLIDES, "cover", "cover.html")
        src = deck(cd.read(path), *BODY)
        self.assertEqual(cd.provenance(src, frags=frags)[0], [])


class Cli(unittest.TestCase):
    def test_exit_codes(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "index.html")
            with open(p, "w", encoding="utf-8") as fh:
                fh.write(deck(*BODY, sec("<p>p. 42</p>", "Cuatro")))
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(cd.main([p, "--skip", "procedencia"]), 1)
                self.assertEqual(cd.main([p, "--skip", "refs,procedencia"]), 0)


if __name__ == "__main__":
    unittest.main()
