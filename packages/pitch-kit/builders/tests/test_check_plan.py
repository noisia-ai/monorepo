"""Pruebas de check-plan.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_plan", os.path.join(HERE, "..", "check-plan.py"))
cp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cp)

TB_PLAN = "# Plan · Triggers & Barriers de una categoría\n\n| Método | dirección y su par de verbos |\n"
LAYERED = "## Ejes\n- Dirección: impulsa / frena\n- Capa: psicológica, personal, social, cultural\n"
FACTOR = "## Ejes\n- Dirección: impulsa / frena\n- Factor: precio, servicio, entrega\n"


class Detect(unittest.TestCase):
    def test_title_or_method_row_declare_tb(self):
        self.assertTrue(cp.is_tb("# Estudio T&B de una categoría\n"))
        self.assertTrue(cp.is_tb("# Plan\n\n| Método | Triggers & Barriers con su par de verbos |\n"))
        self.assertTrue(cp.is_tb("# Plan\n\n- **Triggers & Barriers**, par Acerca / Aleja\n"))

    def test_a_passing_mention_is_not_tb(self):
        self.assertFalse(cp.is_tb("# Códigos culturales\n\nEs una etiqueta auxiliar; no añade un estudio T&B.\n"))


class Layer(unittest.TestCase):
    def test_codebook_with_layer_passes(self):
        self.assertEqual(cp.check(TB_PLAN, {"CODEBOOK.md": LAYERED})[0], [])

    def test_codebook_with_factor_only_fails(self):
        fails, _ = cp.check(TB_PLAN, {"CODEBOOK.md": FACTOR})
        self.assertEqual(len(fails), 1)
        self.assertIn("capa", fails[0])

    def test_one_layered_codebook_is_enough(self):
        self.assertEqual(cp.check(TB_PLAN, {"CODEBOOK.md": FACTOR, "capa/CODEBOOK_CAPA.md": LAYERED})[0], [])

    def test_no_codebook_yet_reads_the_plan(self):
        self.assertTrue(cp.check(TB_PLAN, {})[0])
        self.assertEqual(cp.check(TB_PLAN + "Dirección × capa, en las cuatro capas.\n", {})[0], [])

    def test_not_tb_is_not_checked(self):
        self.assertEqual(cp.check("# Journey\n", {"CODEBOOK.md": FACTOR})[0], [])
        self.assertTrue(cp.check("# Journey\n", {"CODEBOOK.md": FACTOR}, method="tb")[0])

    def test_english_and_portuguese_layers(self):
        en = "Layer: psychological, personal, social, cultural"
        pt = "Camada: psicológica, pessoal, social, cultural"
        for text in (en, pt):
            self.assertEqual(cp.check(TB_PLAN, {"codebook.md": text})[0], [], text)


class Cli(unittest.TestCase):
    def run_case(self, codebook, *extra):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "PLAN.md"), "w", encoding="utf-8") as fh:
                fh.write(TB_PLAN)
            os.makedirs(os.path.join(d, "work", "coding"))
            os.makedirs(os.path.join(d, "work", "_archive"))
            with open(os.path.join(d, "work", "coding", "CODEBOOK.md"), "w", encoding="utf-8") as fh:
                fh.write(codebook)
            # an archived codebook never counts
            with open(os.path.join(d, "work", "_archive", "codebook_v0.md"), "w", encoding="utf-8") as fh:
                fh.write(LAYERED)
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                return cp.main([os.path.join(d, "PLAN.md"), *extra]), out.getvalue()

    def test_finds_codebooks_and_escape_hatch(self):
        self.assertEqual(self.run_case(LAYERED)[0], 0)
        code, out = self.run_case(FACTOR)
        self.assertEqual(code, 1)
        code, out = self.run_case(FACTOR, "--allow-no-layer", "el método se cambió a journey")
        self.assertEqual(code, 0)
        self.assertIn("a propósito", out)


if __name__ == "__main__":
    unittest.main()
