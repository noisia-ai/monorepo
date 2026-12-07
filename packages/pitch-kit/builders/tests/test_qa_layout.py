"""Pruebas de qa-layout.py. Correr con: python3 -m unittest discover builders/tests

Las reglas (funciones puras) se prueban sin Chrome. La prueba de integración arma un deck con un
defecto por slide y lo mide en Chrome headless; se salta si Chrome no está."""
import argparse, importlib.util, os, shutil, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("qa_layout", os.path.join(HERE, "..", "qa-layout.py"))
ql = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ql)
ENGINE = os.path.abspath(os.path.join(HERE, "..", "..", "engine"))


def args(**kw):
    base = dict(skip=[], fill=0.85, title_lines=2, repeat=3, repeat_words=6, allow_repeat=None,
                allow_figures=None, max_sizes=None)
    base.update(kw)
    return argparse.Namespace(**base)


class Scale(unittest.TestCase):
    def test_lengths(self):
        self.assertEqual(ql._px("18px"), 18)
        self.assertEqual(ql._px("1.5rem"), 24)
        self.assertEqual(ql._px("clamp(12px, 1vw, 40px)"), 19.2)
        self.assertIsNone(ql._px("1.2em"))

    def test_engine_scale_has_the_study_sizes(self):
        scale = ql.engine_scale()
        for size in (12, 14, 18, 46):
            self.assertIn(size, scale)
        self.assertNotIn(13.7, scale)


class Filler(unittest.TestCase):
    LINE = "una línea de relleno que se repite igual"

    def test_line_in_cards_of_more_than_three_slides(self):
        cards = [(s, [self.LINE]) for s in ("1", "2", "3", "4")]
        self.assertEqual(len(ql.filler(cards)), 1)
        self.assertEqual(ql.filler(cards[:3]), [])

    def test_a_row_on_one_slide_counts_once_and_allow_list(self):
        cards = [("1", [self.LINE])] * 6 + [("2", [self.LINE])]
        self.assertEqual(ql.filler(cards), [])
        cards = [(s, [self.LINE]) for s in "12345"]
        self.assertEqual(ql.filler(cards, allow=[self.LINE.upper()]), [])

    def test_short_lines_are_labels(self):
        self.assertEqual(ql.filler([(s, ["ver más"]) for s in "12345"]), [])


class Roles(unittest.TestCase):
    SCALE = [12, 14, 18, 24, 46]

    def test_off_scale_size_is_reported(self):
        rows = [["1", "cuerpo", 18, "p", "texto"], ["2", "cuerpo", 13.7, "p", "raro"]]
        out = ql.role_strays(rows, self.SCALE)
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0][2], [13.7])

    def test_title_has_one_size(self):
        rows = [["1", "título", 46, "hl", "a"], ["2", "título", 46, "hl", "b"], ["3", "título", 24, "hl", "c"]]
        out = ql.role_strays(rows, self.SCALE)
        self.assertEqual(out[0][2], [24])
        self.assertEqual(ql.role_strays(rows, self.SCALE, {"título": 2}), [])


class Figures(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(ql.parse_fig("34%")[:2], (34.0, "%"))
        self.assertEqual(ql.parse_fig("12 mil")[:2], (12000.0, ""))
        self.assertEqual(ql.parse_fig("12,312")[:2], (12312.0, ""))
        self.assertEqual(ql.parse_fig("−3 pp")[:2], (-3.0, "pp"))
        self.assertIsNone(ql.parse_fig("1 de cada 3"))

    def test_same_label_two_values(self):
        lab = "de la conversación habla del precio"
        figs = [["A", lab, "34%", False, ""], ["B", lab, "41%", False, ""]]
        self.assertEqual(len(ql.figure_clashes(figs)), 1)
        self.assertEqual(ql.figure_clashes(figs, allow=[lab]), [])

    def test_rounding_units_scope_and_columns_do_not_clash(self):
        lab = "menciones de la categoría en el año"
        self.assertEqual(ql.figure_clashes([["A", lab, "12 mil", False, ""], ["B", lab, "12,312", False, ""]]), [])
        self.assertEqual(ql.figure_clashes([["A", lab, "34%", False, ""], ["B", lab, "34 mil", False, ""]]), [])
        self.assertEqual(ql.figure_clashes([["A", lab, "34%", False, "marca-a"], ["B", lab, "41%", False, "marca-b"]]), [])
        column = [["A", lab, "34%", False, ""], ["A", lab, "20%", False, ""], ["B", lab, "41%", False, ""]]
        self.assertEqual(ql.figure_clashes(column), [])
        self.assertEqual(ql.figure_clashes([["A", "precio", "34%", False, ""], ["B", "precio", "41%", False, ""]]), [])

    def test_declared_key_is_compared_everywhere(self):
        figs = [["A", "total-menciones", "32 mil", True, "x"], ["B", "total-menciones", "35 mil", True, "y"]]
        self.assertEqual(len(ql.figure_clashes(figs)), 1)


class Evaluate(unittest.TestCase):
    OUT = {"gaps": [], "panel_gaps": [], "overflow": [], "fill": [], "broken": [["1", "img", "x.png"]],
           "overlap": [["2", "hermanos", "a", "b", [20, 30]]], "titles": [["3", 3, 46, "t"], ["4", 1, 40, "u"]],
           "fnotes": [["5", 2, "pie largo"]], "align": [["6", "row", "h4", [0, 30], 30, 1]],
           "roles": [], "cards": [], "icons": [["7", "fnote", 17, 10.7, 1.59, "x"]], "figures": []}

    def test_every_check_reports_and_skip_turns_it_off(self):
        kinds = {k for k, _ in ql.evaluate(self.OUT, args())}
        self.assertTrue({"rotas", "solapes", "titulos", "pie", "align", "iconos"} <= kinds)
        titles = [l for k, l in ql.evaluate(self.OUT, args()) if k == "titulos"]
        self.assertTrue(any("3 líneas" in l for l in titles))
        self.assertTrue(any("2 tamaños" in l for l in titles))
        kinds = {k for k, _ in ql.evaluate(self.OUT, args(skip=["rotas", "iconos"]))}
        self.assertNotIn("rotas", kinds)
        self.assertNotIn("iconos", kinds)

    def test_xl_title_in_one_line(self):
        out = dict(self.OUT, titles=[["3", 2, 46, "t"]])
        self.assertEqual([l for k, l in ql.evaluate(out, args()) if k == "titulos"], [])
        self.assertTrue([l for k, l in ql.evaluate(out, args(title_lines=1)) if k == "titulos"])


def fixture(path):
    def sec(label, body):
        return (f'<section class="slide" data-label="{label}"><div class="frame">'
                '<div class="slide-header"><div class="left"><span>noisia</span></div></div>'
                f'{body}<div class="slide-footer"><span>noisia</span><span>01 / 09</span></div></div></section>')
    line = "<p>Una línea de relleno que se repite en todas partes igual</p>"
    card = lambda inner: f'<div class="card" style="width:400px;padding:20px">{inner}</div>'
    slides = [
        sec("Rotas", '<div class="hl">Imagen rota</div><img src="no-existe.png" style="width:300px;height:200px">' + card(line)),
        sec("Solape", '<div class="hl">Dos cajas encimadas</div><div style="display:flex">'
                      '<div class="card" style="width:500px;height:200px">Texto de la primera caja</div>'
                      '<div class="card" style="width:500px;height:200px;margin-left:-200px">Texto de la segunda caja</div></div>'),
        sec("Titulo", '<div class="hl" style="max-width:500px">Un título larguísimo que no cabe en dos líneas ni a empujones y sigue</div>'),
        sec("Hermanas", '<div class="hl">Tarjetas</div><div style="display:flex;gap:20px">' +
                        card("<h4>Uno</h4><p>cuerpo</p>" + line) + card('<h4 style="margin-top:30px">Dos</h4><p>cuerpo</p>' + line) +
                        card("<h4>Tres</h4><p>cuerpo</p>" + line) + "</div>"),
        sec("Tamano", '<div class="hl">Fuera de escala</div><p style="font-size:10px">texto a un tamaño que no está en la escala</p>' + card(line)),
        sec("Icono", '<div class="hl">Ícono grande</div><p style="font-size:14px">Fuente <svg class="ic" viewBox="0 0 24 24" '
                     'style="width:26px;height:26px"><circle cx="12" cy="12" r="10"/></svg> de la nota</p>' + card(line)),
        sec("Cifra A", '<div class="hl">Cifra uno</div><div class="card"><div class="kn" style="font-size:48px">34%</div>'
                       '<div>de la conversación habla del precio final</div></div>'),
        sec("Cifra B", '<div class="hl">Cifra dos</div><div class="card"><div class="kn" style="font-size:48px">41%</div>'
                       '<div>de la conversación habla del precio final</div></div>'),
        sec("Limpia", '<div class="hl">Una slide sin defectos</div><p>Un párrafo corto.</p>'),
    ]
    links = "".join(f'<link rel="stylesheet" href="file://{ENGINE}/{n}">' for n in ("noisia-tokens.css", "deck.css", "deck-components.css"))
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(f'<!doctype html><html><head><meta charset="utf-8">{links}</head><body>'
                 f'<deck-stage width="1920" height="1080" class="deck-dense">{"".join(slides)}</deck-stage></body></html>')


@unittest.skipUnless(os.path.exists(ql.CHROME), "Chrome no está; la integración se salta")
class Integration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp(prefix="qa-layout-test-")
        cls.index = os.path.join(cls.dir, "index.html")
        fixture(cls.index)
        cfg = {"gap": 80, "align": 3, "overlapPx": 3, "capTol": 1.2, "figPx": 28, "roles": ql.ROLES}
        cls.out = ql.measure(cls.index, cfg)
        cls.found = ql.evaluate(cls.out, args(skip=["paneles"]))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.dir, ignore_errors=True)

    def on(self, check):
        return [l for k, l in self.found if k == check]

    def test_measured(self):
        self.assertIsNotNone(self.out)

    def test_each_defect_is_caught_on_its_slide(self):
        for check, slide in (("rotas", "Rotas"), ("solapes", "Solape"), ("titulos", "Titulo"),
                             ("align", "Hermanas"), ("iconos", "Icono"), ("tamaños", "Tamano")):
            self.assertTrue(any(slide in l for l in self.on(check)), (check, self.on(check)))
        self.assertTrue(any("41%" in l and "34%" in l for l in self.on("figuras")))
        self.assertTrue(self.on("relleno"))

    def test_clean_slide_has_nothing(self):
        self.assertFalse([l for _, l in self.found if "Limpia" in l])


if __name__ == "__main__":
    unittest.main()
