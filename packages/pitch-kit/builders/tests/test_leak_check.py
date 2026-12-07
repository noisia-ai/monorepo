"""Pruebas de leak-check.py, con el revisor de cifras. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, json, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("leak_check", os.path.join(HERE, "..", "leak-check.py"))
lc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lc)


def run(slides, notes=None, *args):
    """Write a deck with one <section class="slide"> per text, run main(), return (exit code, output)."""
    body = "".join(f'<section class="slide"><p>{t}</p></section>' for t in slides)
    if notes is not None:
        body += f'<script type="application/json" id="speaker-notes">{json.dumps(notes)}</script>'
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "index.html")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(f"<!doctype html><html><body><deck-stage>{body}</deck-stage></body></html>")
        extra = []
        for a in args:
            if isinstance(a, dict):
                cpath = os.path.join(d, "corpus.json")
                with open(cpath, "w", encoding="utf-8") as fh:
                    json.dump(a, fh)
                extra += ["--corpus", cpath]
            else:
                extra.append(a)
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = lc.main([path] + extra)
        return code, out.getvalue()


def rules(text, **kw):
    return [h[2] for h in lc.figure_hits("slide", [text], **kw)]


class AnalysedAndSampleCounts(unittest.TestCase):
    """Decided 7 Dec 2026: only the collected conversation is shown (DATA.md §25)."""

    def test_analysed_count_fails_in_three_languages(self):
        for t in ("Las lecturas salen de 2.700 menciones analizadas",
                  "Leituras sobre 2,7 mil menções analisadas",
                  "Shares over 2,700 mentions analysed",
                  "Analizamos 2.700 menciones de la categoría",
                  "We analyzed 2,700 posts.",
                  "Lectura de 2.700 voces"):
            self.assertTrue(rules(t), t)

    def test_sample_vocabulary_fails(self):
        for t in ("Tamaño de muestra: 400", "Muestra al azar de la conversación", "n = 340 por tema",
                  "Uma amostra aleatória da conversa", "A random sample of the conversation",
                  "29.000 menciones únicas", "unique mentions after cleaning",
                  "Comentarios leídos a mano", "Posts lidos à mão", "Every post was read by hand",
                  "Dos lectores independientes coincidieron", "Nuestros analistas leyeron cada comentario"):
            self.assertTrue(rules(t), t)

    def test_in_notes_too(self):
        code, out = run(["Conversación recolectada: 32.000 menciones"], ["Ojo: salen de 2.700 menciones analizadas"])
        self.assertEqual(code, 1, out)
        self.assertIn("nota 01", out)


class LowFalsePositives(unittest.TestCase):
    """The kit's own approved prose must pass: 'analizadas' as a word, 'muestra' the verb, quotes."""

    def test_approved_prose_passes(self):
        for t in ("Conversación recolectada: 32.000 menciones, nov 2025 a oct 2026",
                  "Proporciones sobre la conversación de personas; las menciones analizadas, en palabras",
                  "Analizamos la conversación completa de la categoría",
                  "Analizamos 3 preguntas del brief",
                  "La gráfica muestra que la queja sube",
                  "Es una muestra de que el tema pesa",
                  "Las 3 únicas marcas que crecen",
                  "Lectura de 2026: el tema crece",
                  "Free sample campaigns drive trial",
                  "Dos jueces federales frenaron la obra"):
            self.assertEqual(rules(t), [], t)

    def test_quotes_are_evidence(self):
        self.assertEqual(rules("“Me llegó la muestra gratis y la leí a mano”, escribió alguien"), [])
        self.assertEqual(rules("«Uma amostra grátis veio na caixa»"), [])

    def test_the_total_passes_even_as_analysed(self):
        self.assertEqual(rules("Analizamos 32 mil menciones", collected=32000), [])


class CountsBelowTheTotal(unittest.TestCase):

    def test_far_below_fails_only_with_collected(self):
        t = "El tema reúne 1.200 menciones"
        self.assertEqual(rules(t), [])
        self.assertTrue(rules(t, collected=32000))

    def test_allow_counts_and_corpus_whitelist(self):
        t = "La marca suma 2.000 menciones"
        self.assertEqual(rules(t, collected=32000, allow_counts=["2000"]), [])
        corpus = {"queries": [{"id": "marca", "total": 2000, "by_network": {"x": [500, 300]}}],
                  "funnel": {"collected": 32000}}
        code, out = run([t], None, corpus)
        self.assertEqual(code, 0, out)
        code, out = run(["Lo leído: 1.300 menciones"], None, corpus)
        self.assertEqual(code, 1, out)
        self.assertIn("muy por debajo", out)

    def test_whitelist_never_excuses_an_analysed_or_sample_count(self):
        for t in ("2.000 menciones analizadas", "Muestra de 2.000"):
            self.assertTrue(rules(t, collected=32000, allow_counts=["2000"]), t)

    def test_years_and_small_numbers_are_not_counts(self):
        self.assertEqual(rules("En 2026 comentarios y quejas subieron; 12 menciones de prensa", collected=32000), [])


class Cli(unittest.TestCase):

    def test_clean_deck(self):
        code, out = run(["Conversación recolectada: 32.000 menciones"], None, "--collected", "32000")
        self.assertEqual(code, 0, out)
        self.assertIn("cifras revisadas contra 32,000", out)

    def test_no_figures_skips_the_reviewer(self):
        code, out = run(["Tamaño de muestra: 400"], None, "--no-figures")
        self.assertEqual(code, 0, out)

    def test_allow_counts_with_thousands_marks(self):
        code, out = run(["La marca suma 2.000 menciones y la otra 1,500 menciones"], None,
                        "--collected", "32000", "--allow-counts", "2.000;1,500")
        self.assertEqual(code, 0, out)

    def test_allow_silences_a_phrase(self):
        code, out = run(["Muestra al azar"], None, "--allow", "muestra al azar")
        self.assertEqual(code, 0, out)

    def test_names_still_work(self):
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as fh:
            fh.write("Proveedor Equis\n")
        try:
            code, out = run(["Datos de Proveedor Equis"], None, "--names", fh.name)
            self.assertEqual(code, 1, out)
        finally:
            os.unlink(fh.name)


if __name__ == "__main__":
    unittest.main()
