"""Pruebas de los tipos de slide de la propuesta con piloto y de la receta.
Correr con: python3 -m unittest discover packages/pitch-kit/commercial/builder/tests"""
import contextlib, io, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
BUILDER = os.path.normpath(os.path.join(HERE, ".."))
ROOT = os.path.normpath(os.path.join(BUILDER, ".."))
sys.path.insert(0, BUILDER)
import build_deck, compose, preview  # noqa: E402
from noisia_pptx import Deck, SLIDES  # noqa: E402

EMU_PER_PX = 6350

PILOT = os.path.join(ROOT, "examples", "brief-proposal-pilot-es.json")


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def texts(slide):
    return [sh.text_frame.text for sh in slide.shapes if sh.has_text_frame]


def overflow(deck):
    """preview.py's check on every slide of a built deck: text that does not fit its box."""
    with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
        path = os.path.join(tmp, "d.pptx")
        deck.save(path)
        _, issues = preview.render_all(path, tmp, preview.Fonts(*preview.find_fonts()))
    return issues


class PilotRecipe(unittest.TestCase):
    def test_example_brief_builds_clean(self):
        spec = compose.compose(load(PILOT))
        types = [s["type"] for s in spec["slides"]]
        self.assertEqual(types, ["cover", "understood", "formats", "engine", "flow", "screens", "spectrum",
                                 "roadmap", "investment", "steps", "closing"])
        self.assertEqual(build_deck.gates(spec), [])
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            deck = build_deck.build(spec, os.path.join(tmp, "d.pptx"))
        self.assertEqual(deck.warnings, [])
        self.assertEqual(overflow(deck), [])

    def test_client_modules_are_required(self):
        b = load(PILOT)
        del b["slides"]["roadmap"]
        with contextlib.redirect_stdout(io.StringIO()) as out, self.assertRaises(SystemExit):
            compose.compose(b)
        self.assertIn("roadmap", out.getvalue())

    def test_tech_goal_is_optional(self):
        b = load(PILOT)
        b["include"] = []
        del b["slides"]["tech_goal"]
        self.assertNotIn("spectrum", [s["type"] for s in compose.compose(b)["slides"]])

    def test_pilot_steps_carry_no_free_tag(self):
        spec = compose.compose(load(PILOT))
        steps = next(s for s in spec["slides"] if s["type"] == "steps")["steps"]
        self.assertFalse(any(s.get("tag") for s in steps))

    def test_both_languages_have_every_pilot_module(self):
        mods = [m if isinstance(m, str) else m["module"] for m in load(os.path.join(ROOT, "recipes.json"))
                ["proposal_pilot"]["slides"]]
        for lang in ("es", "en"):
            lib = load(os.path.join(ROOT, "copy", f"{lang}.json"))
            self.assertEqual([m for m in mods if m not in lib], [], lang)


class NewTypes(unittest.TestCase):
    def setUp(self):
        self.spec = {s["type"]: s for s in compose.compose(load(PILOT))["slides"]}

    def test_registered(self):
        for t in ("flow", "screens", "spectrum", "roadmap"):
            self.assertIn(t, SLIDES)

    def test_wireframes_and_spectrum_say_illustrative(self):
        d = Deck()
        sc = d.render(self.spec["screens"])
        self.assertEqual(texts(sc).count("Ilustrativo"), 3)
        sp = d.render(self.spec["spectrum"])
        self.assertIn("Ilustrativo", texts(sp))

    def test_spectrum_promises_no_ratio(self):
        d = Deck()
        sp = d.render(self.spec["spectrum"])
        figures = [t for t in texts(sp) if "%" in t]
        self.assertTrue(figures)
        self.assertTrue(all("XX" in t for t in figures), figures)

    def test_flow_in_present_mode_moves_node_text_to_notes(self):
        d = Deck(mode="present")
        s = d.render(self.spec["flow"])
        d.finish_notes()
        node_text = self.spec["flow"]["nodes"][0]["text"]
        self.assertNotIn(node_text, texts(s))
        self.assertIn(node_text, s.notes_slide.notes_text_frame.text)
        self.assertEqual(s.notes_slide.notes_text_frame.text.count(node_text), 1)

    def test_unknown_screen_kind_warns(self):
        d = Deck()
        d.render({"type": "screens", "title": "", "panels": [{"kind": "mapa", "name": "A", "text": "b"}]})
        self.assertTrue(any("mapa" in w for w in d.warnings))

    def test_roadmap_warns_when_a_stage_does_not_fit(self):
        d = Deck()
        items = [f"Una línea de la lista número {i} con algo más de texto" for i in range(7)]
        d.render({"type": "roadmap", "title": "Calendario", "note": "Fechas orientativas.",
                  "stages": [{"when": "Q1", "name": "Piloto", "lead": "Una frase " * 6, "items": items[:4]}] * 3})
        self.assertEqual(d.warnings, [])   # a normal stage fits
        d.render({"type": "roadmap", "title": "Calendario", "note": "Fechas orientativas.",
                  "stages": [{"when": "Q1", "name": "Piloto", "lead": "x",
                              "items": [("Una línea larga que se parte en varias " * 3)] * 7}] * 3})
        self.assertTrue(any("no caben" in w for w in d.warnings))


class Understood(unittest.TestCase):
    def card(self, question):
        d = Deck()
        s = d.render({"type": "understood", "title": "", "question_label": "La pregunta",
                      "question": question, "decisions_label": "Decisiones",
                      "decisions": [{"name": "Una", "text": "Detalle"}, {"name": "Dos", "text": "Detalle"}]})
        card = next(sh for sh in s.shapes if sh.shape_type == 1 and sh.width == 820 * EMU_PER_PX)
        q = next(sh for sh in s.shapes if sh.has_text_frame and sh.text_frame.text == question)
        return d, card, q

    def test_short_question_gets_a_card_its_size(self):
        d, card, q = self.card("¿Qué cambia si lanzamos en marzo?")
        self.assertLess(card.height / EMU_PER_PX, 420)
        self.assertEqual(q.text_frame.paragraphs[0].runs[0].font.size.pt, 28)   # 56px

    def test_long_decisions_stay_inside_their_rows(self):
        d = Deck()
        det = "Una descripción larga que ocupa varias líneas en la columna de decisiones. " * 4
        s = d.render({"type": "understood", "title": "Lo que entendimos de la reunión con el equipo",
                      "question_label": "La pregunta", "question": "¿Qué cambia?",
                      "decisions_label": "Decisiones",
                      "decisions": [{"name": f"Decisión {i}", "text": det} for i in range(4)]})
        rules = sorted(sh.top for sh in s.shapes if sh.__class__.__name__ == "Connector")
        dets = sorted((sh.top, sh.top + sh.height) for sh in s.shapes
                      if sh.has_text_frame and sh.text_frame.text == det)
        self.assertEqual(len(dets), 4)
        for (top, bottom), nxt in zip(dets, rules[1:]):
            self.assertLessEqual(bottom, nxt)
        # the text was shrunk to its row, or the build says it does not fit
        self.assertTrue(any("no cabe" in w for w in d.warnings) or overflow(d) == [])

    def test_long_question_shrinks_and_fits(self):
        long = "¿" + "Qué empuja a probar y repetir, qué lo frena y dónde se puede ganar " * 3 + "?"
        d, card, q = self.card(long)
        self.assertLessEqual((card.top + card.height) / EMU_PER_PX, 961)
        self.assertEqual(overflow(d), [])


if __name__ == "__main__":
    unittest.main()
