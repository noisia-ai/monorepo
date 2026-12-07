"""Pruebas de textfix.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, csv, importlib.util, io, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("textfix", os.path.join(HERE, "..", "textfix.py"))
tf = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tf)


def misread(s, enc="cp1252"):
    """What a reader that took UTF-8 for cp1252 (or latin-1) leaves in a cell. The bytes cp1252 does
    not define (0x81, 0x8d, 0x8f, 0x90, 0x9d) come out as their C1 control, as most readers do."""
    out = []
    for b in s.encode("utf-8"):
        try:
            out.append(bytes([b]).decode(enc))
        except UnicodeDecodeError:
            out.append(chr(b))
    return "".join(out)


GOOD = ["vocês estão no patrocínio", "una canción del ñandú", "Una tienda — Lava-louças",
        "😀 lo encontré", "привет мир", "ADIÓS, “amigo”", "€ 20 por la entrega"]


class Fix(unittest.TestCase):
    def test_repairs_cp1252_and_latin1(self):
        for s in GOOD:
            self.assertEqual(tf.fix(misread(s)), s, s)
        for s in ("ação já", "árbol", "über"):
            self.assertEqual(tf.fix(misread(s, "latin-1")), s, s)

    def test_double_encoding(self):
        twice = misread(misread("éxito total"))
        self.assertEqual(tf.fix(twice), "éxito total")

    def test_correct_text_is_untouched(self):
        for s in GOOD + ["AQUÍ… nada más", "Ñandú «rojo»", "ação já ok", "", "30 °C y 2º lugar"]:
            self.assertEqual(tf.fix(s), s, s)

    def test_mixed_text_keeps_the_correct_part(self):
        self.assertEqual(tf.fix("José dijo: " + misread("éxito")), "José dijo: éxito")

    def test_c1_control_from_undefined_cp1252_byte(self):
        self.assertEqual(tf.fix("Ã\u0081rea"), "Área")

    def test_latin1_emoji(self):
        bad = "hola " + "\U0001F600".encode("utf-8").decode("latin-1")
        self.assertEqual(tf.count(bad), 1)
        self.assertEqual(tf.fix(bad), "hola \U0001F600")

    def test_non_strings_pass_through(self):
        self.assertIsNone(tf.fix(None))
        self.assertEqual(tf.fix(12), 12)

    def test_count_and_fix_row(self):
        row = {"Text": misread("está aquí"), "Title": misread("título"), "Url": "https://x.com/1"}
        self.assertEqual(tf.count(row["Text"]), 2)
        self.assertEqual(tf.fix_row(row), {"Text": "está aquí", "Title": "título", "Url": "https://x.com/1"})
        self.assertEqual(tf.fix_row(row, {"Text"})["Title"], row["Title"])


class Cli(unittest.TestCase):
    def run_cli(self, *args):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = tf.main(list(args))
        return code, out.getvalue()

    def test_check_then_fix_a_semicolon_export(self):
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "export.csv")
            with open(src, "w", encoding="utf-8-sig", newline="") as fh:
                w = csv.writer(fh, delimiter=";")
                w.writerow(["Id", "Text", "Context"])
                w.writerow(["1", misread("não é isso"), "bien"])
                w.writerow(["2", "todo bien,\ncon salto", misread("contexto heredado")])
            code, out = self.run_cli(src)
            self.assertEqual(code, 1)
            self.assertIn("Text: 1 de 2", out)
            dst = os.path.join(d, "limpio.csv")
            code, _ = self.run_cli(src, "--fix", dst)
            self.assertEqual(code, 0)
            with open(dst, encoding="utf-8", newline="") as fh:
                rows = list(csv.DictReader(fh, delimiter=";"))
            self.assertEqual(rows[0]["Text"], "não é isso")
            self.assertEqual(rows[1]["Text"], "todo bien,\ncon salto")
            self.assertEqual(rows[1]["Context"], "contexto heredado")
            self.assertEqual(self.run_cli(dst)[0], 0)
            code, out = self.run_cli(src, "--fix", src)
            self.assertEqual(code, 2)
            self.assertIn("crudo", out)


if __name__ == "__main__":
    unittest.main()
