"""Pruebas de snippets.py. Correr con: python3 -m unittest discover builders/tests"""
import importlib.util, os, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("snippets", os.path.join(HERE, "..", "snippets.py"))
sn = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sn)


class Cta(unittest.TestCase):
    def test_label_by_kind_and_language_without_the_url(self):
        html = sn.cta("https://example.com/r/123?a=1&b=2", kind="review", lang="es")
        self.assertIn('class="qcta"', html)
        self.assertIn('href="https://example.com/r/123?a=1&amp;b=2"', html)
        self.assertIn(">Ver reseña<", html)
        self.assertNotIn(">https://", html)
        self.assertIn('class="ic"', html)
        self.assertIn(">Ver vaga<", sn.cta("https://example.com/v", kind="job", lang="pt"))
        self.assertIn(">See post<", sn.cta("https://example.com/p", lang="en"))

    def test_unknown_kind_falls_back_and_label_overrides(self):
        self.assertIn(">Ver publicación<", sn.cta("https://example.com/p", kind="otro"))
        self.assertIn(">Ver hilo<", sn.cta("https://example.com/p", label="Ver hilo"))

    def test_only_http_links(self):
        for bad in ("", "javascript:alert(1)", "#p3", None):
            with self.assertRaises(ValueError):
                sn.cta(bad)


if __name__ == "__main__":
    unittest.main()
