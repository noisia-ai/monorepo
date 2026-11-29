"""Pruebas de check-quotes.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, json, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_quotes", os.path.join(HERE, "..", "check-quotes.py"))
cq = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cq)

CORPUS = "id,texto\n1,\"Yo solo compro la azul, por que con la azul ya sé lo que me llevo\"\n2,en mi casa siempre se compraba otra pero después de ver el reportaje ya no\n"
ADS = {"ad": {"body": "Hecho en casa, como siempre"}}


def write(path, text):
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


def run(body, allow=None, extra=()):
    with tempfile.TemporaryDirectory() as d:
        c = os.path.join(d, "corpus.csv")
        write(c, CORPUS)
        j = os.path.join(d, "ads.json")
        write(j, json.dumps(ADS))
        idx = os.path.join(d, "index.html")
        write(idx, f"<html><body>{body}</body></html>")
        args = [idx, "--source", c, "--source", j, *extra]
        if allow:
            a = os.path.join(d, "allow.txt")
            write(a, "\n".join(allow))
            args += ["--allow", a]
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cq.main(args)
        return code, out.getvalue()


def slide(inner, label="05"):
    return f'<section class="slide" data-label="{label}">{inner}</section>'


CARD = '<div class="vq"><div class="qt">“{q}”</div><div class="mt"><a href="https://example.com/p/1">12 jun 2026</a></div></div>'


class Literal(unittest.TestCase):
    def test_literal_quote_passes(self):
        code, out = run(slide(CARD.format(q="Yo solo compro la azul, por que con la azul ya sé lo que me llevo")))
        self.assertEqual(code, 0, out)

    def test_case_and_spacing_do_not_matter(self):
        code, out = run(slide(CARD.format(q="yo solo  COMPRO la azul")))
        self.assertEqual(code, 0, out)

    def test_paraphrase_fails_with_slide_label(self):
        code, out = run(slide(CARD.format(q="Solo compro la azul porque confío en ella")))
        self.assertEqual(code, 1, out)
        self.assertIn("slide 05", out)

    def test_cut_quote_checked_by_pieces(self):
        ok = "en mi casa siempre se compraba otra … de ver el reportaje ya no"
        bad = "en mi casa siempre se compraba otra … y ahora compro la mejor marca"
        self.assertEqual(run(slide(CARD.format(q=ok)))[0], 0)
        self.assertEqual(run(slide(CARD.format(q=bad)))[0], 1)

    def test_guillemets_against_ads_json(self):
        self.assertEqual(run(slide("<p>El anuncio dice «Hecho en casa, como siempre».</p>"))[0], 0)
        self.assertEqual(run(slide("<p>El anuncio dice «Hecho en casa, como nunca antes».</p>"))[0], 1)

    def test_short_terms_and_allow_list(self):
        self.assertEqual(run(slide('<p>Buscan "pan dulce" cada mes.</p>'))[0], 0)
        body = slide('<p>La búsqueda "pan dulce es sano" crece.</p>')
        self.assertEqual(run(body)[0], 1)
        self.assertEqual(run(body, allow=["pan dulce es sano"])[0], 0)

    def test_attributes_scripts_and_styles_are_ignored(self):
        body = slide('<img alt="una frase inventada de prueba" src="x.png"><script>var a="otra frase inventada aqui";</script>')
        self.assertEqual(run(body)[0], 0)


class VerbatimCard(unittest.TestCase):
    def test_missing_link(self):
        card = '<div class="vq"><div class="qt">“Yo solo compro la azul”</div><div class="mt">12 jun 2026</div></div>'
        code, out = run(slide(card))
        self.assertEqual(code, 1)
        self.assertIn("sin liga", out)

    def test_missing_date(self):
        card = '<div class="vqe"><div class="qt">“Yo solo compro la azul”</div><div class="mt"><a href="https://x.com/1">TikTok</a></div></div>'
        code, out = run(slide(card))
        self.assertEqual(code, 1)
        self.assertIn("sin fecha", out)


if __name__ == "__main__":
    unittest.main()
