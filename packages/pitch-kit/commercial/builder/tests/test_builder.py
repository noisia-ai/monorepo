"""Pruebas del builder comercial: merge del brief, filtros, pie, fondos y PDF de vista previa.
Correr con: python3 -m unittest discover packages/pitch-kit/commercial/builder/tests"""
import contextlib, copy, io, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
BUILDER = os.path.normpath(os.path.join(HERE, ".."))
ROOT = os.path.normpath(os.path.join(BUILDER, ".."))
sys.path.insert(0, BUILDER)
import build_deck, compose, preview  # noqa: E402
from noisia_pptx import Deck, BRAND_LINE  # noqa: E402


def quiet(fn, *a, **k):
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*a, **k)


def texts(slide):
    return [sh.text_frame.text for sh in slide.shapes if sh.has_text_frame]


def load(*parts):
    with open(os.path.join(ROOT, *parts), encoding="utf-8") as f:
        return json.load(f)


def brief(**over):
    b = load("examples", "brief-proposal-es.json")
    b.update(over)
    return b


class StepsMerge(unittest.TestCase):
    def steps_of(self, spec):
        return next(s for s in spec["slides"] if s["type"] == "steps")["steps"]

    def test_renamed_step_does_not_inherit_the_free_tag(self):
        b = brief()
        b["slides"]["steps"] = {"steps": [{"name": "Arranque", "text": "Confirmamos el alcance."},
                                          {"name": "Accesos", "text": "Nos das las cuentas."}]}
        st = self.steps_of(compose.compose(b))
        self.assertEqual([s.get("tag") for s in st], [None, None])

    def test_step_that_keeps_its_name_keeps_its_tag(self):
        b = brief()
        b["slides"]["steps"] = {"steps": [{"text": "45 minutos con tu equipo."}]}
        st = self.steps_of(compose.compose(b))
        self.assertEqual(st[0]["name"], "Workshop")
        self.assertEqual(st[0]["tag"], "Gratis")

    def test_explicit_tag_on_a_renamed_step_stays(self):
        b = brief()
        b["slides"]["steps"] = {"steps": [{"name": "Diagnóstico", "tag": "Sin costo", "text": "Una sesión."}]}
        self.assertEqual(self.steps_of(compose.compose(b))[0]["tag"], "Sin costo")

    def test_other_keys_still_merge_by_position(self):
        out = compose.merge([{"name": "A", "kicker": "K", "tag": "T", "text": "a"}], [{"name": "B"}])
        self.assertEqual(out, [{"name": "B", "kicker": "K", "text": "a"}])


class Signature(unittest.TestCase):
    def closing_contact(self, b):
        return next(s for s in compose.compose(b)["slides"] if s["type"] == "closing")["contact"]

    def test_founders_sign_by_default(self):
        b = brief()
        del b["vars"]["FIRMA"]
        del b["vars"]["EMAIL"]
        self.assertTrue(self.closing_contact(b).startswith("Ferdinand Meister y David Alfaro · Fundadores"))

    def test_brief_can_change_who_signs(self):
        b = brief()
        b["vars"]["FIRMA"] = "Quien firma · Cargo"
        self.assertTrue(self.closing_contact(b).startswith("Quien firma · Cargo"))


class ClientTools(unittest.TestCase):
    def spec(self, text, tools=None):
        return {"lang": "es", "client_tools": tools or [],
                "slides": [{"type": "statement", "title": text}]}

    def test_vendor_name_is_blocked(self):
        self.assertTrue(any("brandwatch" in e for e in build_deck.gates(self.spec("La licencia de Brandwatch."))))

    def test_client_tool_is_allowed_by_name(self):
        self.assertEqual(build_deck.gates(self.spec("La licencia de Brandwatch.", ["Brandwatch"])), [])

    def test_only_the_named_tool_is_allowed(self):
        errs = build_deck.gates(self.spec("Brandwatch y Talkwalker.", ["Brandwatch"]))
        self.assertEqual(len(errs), 1)
        self.assertIn("talkwalker", errs[0])

    def test_copy_phrases_can_never_be_allowed(self):
        errs = build_deck.gates(self.spec("Sinergia para tu equipo.", ["sinergia"]))
        self.assertTrue(any("sinergia" in e for e in errs))

    def test_compose_carries_the_allowlist(self):
        self.assertEqual(compose.compose(brief(client_tools=["Una herramienta"]))["client_tools"], ["Una herramienta"])


class Footer(unittest.TestCase):
    def test_brand_line_where_there_is_no_source(self):
        d = Deck()
        s = d.render({"type": "statement", "title": "Hola"})
        self.assertIn(BRAND_LINE, texts(s))

    def test_source_replaces_the_brand_line(self):
        d = Deck()
        s = d.render({"type": "statement", "title": "Hola", "source": "Fuente: informe anual, 2026"})
        self.assertIn("Fuente: informe anual, 2026", texts(s))
        self.assertNotIn(BRAND_LINE, texts(s))
        s2 = d.render({"type": "statement", "title": "Otra"})
        self.assertIn(BRAND_LINE, texts(s2))


class ClientLogo(unittest.TestCase):
    def test_slot_says_what_it_is_not_the_client_name(self):
        d = Deck()
        s = d.render({"type": "cover", "title": "Una pregunta", "client": "Marca Ficticia"})
        self.assertIn("Logo del cliente", texts(s))
        self.assertNotIn("Marca Ficticia", texts(s))


class Fragments(unittest.TestCase):
    def frags(self, specs):
        d = Deck()
        return [d.content_bg(sp) for sp in specs]

    def test_bare_text_to_the_right_never_gets_a_right_fragment(self):
        for t in sorted(Deck.TEXT_TO_RIGHT):
            got = self.frags([{"type": t}] * 6)
            self.assertFalse({"frag-1.jpg", "frag-4.jpg"} & set(got), t)

    def test_foot_line_never_gets_a_bottom_fragment(self):
        got = self.frags([{"type": "formats", "foot": "Una línea"}] * 6)
        self.assertFalse({"frag-2.jpg", "frag-5.jpg"} & set(got))

    def test_carded_slides_still_rotate_through_every_fragment(self):
        got = self.frags([{"type": "steps"}] * 6)
        self.assertEqual(sorted(got), [f"frag-{i}.jpg" for i in range(1, 7)])

    def test_spec_can_fix_its_fragment(self):
        self.assertEqual(self.frags([{"type": "understood", "bg": "frag-1.jpg"}]), ["frag-1.jpg"])


class Exclusions(unittest.TestCase):
    def test_not_included_is_neutral(self):
        d = Deck()
        spec = copy.deepcopy(load("copy", "es.json")["investment"])
        spec["rows"][0].update(name="Estudio", text="Incluye todo.")
        spec["terms"] = "Precios en MXN."
        s = d.render(spec)
        label = next(sh for sh in s.shapes if sh.has_text_frame and sh.text_frame.text == "Qué no incluye")
        self.assertNotEqual(str(label.text_frame.paragraphs[0].runs[0].font.color.rgb).lower(), "e2543c")


class PreviewPdf(unittest.TestCase):
    def test_pdf_from_the_rendered_images(self):
        b = brief()
        with tempfile.TemporaryDirectory() as tmp:
            pptx = os.path.join(tmp, "deck.pptx")
            quiet(build_deck.build, compose.compose(b), pptx)
            pdf = quiet(preview.pdf_from_pptx, pptx, os.path.join(tmp, "deck_vista-previa.pdf"))
            with open(pdf, "rb") as f:
                data = f.read()
            self.assertTrue(data.startswith(b"%PDF"))
            self.assertEqual(data.count(b"/Type /Page\n") + data.count(b"/Type /Page\r") +
                             data.count(b"/Type /Page "), 7)


if __name__ == "__main__":
    unittest.main()
