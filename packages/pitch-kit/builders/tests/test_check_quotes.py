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


class PersonalData(unittest.TestCase):
    """A quote carries no personal or creator data; the deck carries no mojibake."""

    def check(self, text, extra=()):
        corpus_line = text.replace("“", "").replace("”", "")
        global CORPUS
        old = CORPUS
        CORPUS = old + f'3,"{corpus_line}"\n'
        try:
            return run(slide(f"<p>“{text}”</p>"), extra=extra)
        finally:
            CORPUS = old

    def test_email_phone_and_creator_marks_fail(self):
        for text, why in (("escríbeme a ventas@ejemplo.com para el pedido", "correo"),
                          ("pedidos al 55 1234 5678 todo el día", "teléfono"),
                          ("todo lo que uso está en el link en bio de siempre", "creador"),
                          ("usa mi cupón: ABC10 en tu compra", "creador")):
            code, out = self.check(text)
            self.assertEqual(code, 1, text)
            self.assertIn(why, out)

    def test_a_thousands_figure_is_not_a_phone(self):
        code, out = self.check("ya van 12,345 personas en la fila de hoy")
        self.assertEqual(code, 0, out)

    def test_handles_fail_unless_allowed(self):
        code, out = self.check("le escribí a @marcaejemplo y nunca contestó")
        self.assertEqual(code, 1)
        self.assertIn("@marcaejemplo", out)
        with tempfile.TemporaryDirectory() as d:
            h = os.path.join(d, "handles.txt")
            write(h, "@MarcaEjemplo\n")
            code, out = self.check("le escribí a @marcaejemplo y nunca contestó", extra=("--handles", h))
        self.assertEqual(code, 0, out)

    def test_no_personal_switch(self):
        code, out = self.check("escríbeme a ventas@ejemplo.com para el pedido", extra=("--no-personal",))
        self.assertEqual(code, 0, out)

    def test_mojibake_fails_anywhere_on_the_slide(self):
        code, out = run(slide("<h2>La conversaciÃ³n sobre el precio</h2>"))
        self.assertEqual(code, 1)
        self.assertIn("mojibake", out)

    def test_uppercase_portuguese_mojibake_in_the_source(self):
        """SÃO read as cp1252 leaves Ã followed by ƒ (outside U+0080-U+00BF)."""
        global CORPUS
        bad = "SÃO PAULO".encode("utf-8").decode("cp1252")
        old, CORPUS = CORPUS, CORPUS + f'6,"{bad} cresce"\n'
        try:
            code, out = run(slide("<p>Nada citado</p>"))
            self.assertEqual(code, 1, out)
            self.assertIn("textfix", out)
        finally:
            CORPUS = old

    def test_mojibake_in_the_source_fails_before_the_quote(self):
        """The source carried the same mojibake as the quote, so the quote "was literal"."""
        global CORPUS
        old, CORPUS = CORPUS, CORPUS + '5,"la conversaciÃ³n sigue"\n'
        try:
            code, out = run(slide("<p>Nada citado</p>"))
            self.assertEqual(code, 1)
            self.assertIn("textfix", out)
            self.assertIn("corpus.csv trae 1 tramo", out)
            code, out = run(slide("<p>Nada citado</p>"), extra=("--allow-source-mojibake",))
            self.assertEqual(code, 0, out)
        finally:
            CORPUS = old

    def test_repeated_quote_on_a_slide_is_reported_once(self):
        corpus = "@uno @dos en la fila desde temprano"
        global CORPUS
        old, CORPUS = CORPUS, CORPUS + f'4,"{corpus}"\n'
        try:
            code, out = run(slide(f"<p>“{corpus}”</p><p>“{corpus}”</p>"))
        finally:
            CORPUS = old
        self.assertEqual(out.count("cita con"), 1)
        self.assertIn("@uno", out)
        self.assertIn("@dos", out)


class VerbatimLinks(unittest.TestCase):
    def test_portuguese_abbreviated_month_is_a_date(self):
        for month in ("fev", "mai", "out", "dez"):
            card = f'<div class="vq"><div class="qt">“Yo solo compro la azul”</div><div class="mt"><a class="qcta" href="https://x.com/1">Ver publicação</a> 12 {month} 2026</div></div>'
            code, out = run(slide(card))
            self.assertEqual(code, 0, (month, out))

    def test_visible_url_in_a_card_fails(self):
        card = '<div class="vq"><div class="qt">“Yo solo compro la azul”</div><div class="mt"><a href="https://x.com/1">https://x.com/1</a> 12 jun 2026</div></div>'
        code, out = run(slide(card))
        self.assertEqual(code, 1)
        self.assertIn("URL a la vista", out)


if __name__ == "__main__":
    unittest.main()
