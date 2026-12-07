"""Pruebas de qa-study.py. Correr con: python3 -m unittest discover builders/tests"""
import contextlib, importlib.util, io, json, os, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("qa_study", os.path.join(HERE, "..", "qa-study.py"))
qs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qs)


def touch(path, text=""):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


class Plan(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.case = self.tmp.name
        self.index = os.path.join(self.case, "deck", "index.html")
        touch(self.index, '<html><body><section class="slide" data-label="Uno"><p>hola</p></section></body></html>')

    def tearDown(self):
        self.tmp.cleanup()

    def steps(self, cfg=None, pdf=None):
        return {g: (cmd, why) for g, cmd, why in qs.plan(self.index, self.case, cfg or {}, pdf, self.case)}

    def test_missing_inputs_are_reported_not_skipped(self):
        s = self.steps()
        for gate in ("check-plan", "check-corpus", "check-quotes", "check-pdf"):
            self.assertIsNone(s[gate][0], gate)
            self.assertTrue(s[gate][1])
        for gate in ("check-styles", "leak-check", "check-deck", "qa-layout"):
            self.assertIsNotNone(s[gate][0], gate)

    def test_config_args_and_case_files_are_passed(self):
        touch(os.path.join(self.case, "PLAN.md"), "# Plan\n")
        touch(os.path.join(self.case, "work", "corpus.json"), "{}")
        touch(os.path.join(self.case, "names.txt"), "x\n")
        s = self.steps({"args": {"check-quotes": ["--source", "work/c.csv"], "qa-layout": ["--title-lines", "1"]}}, pdf="d.pdf")
        self.assertIn("--source", s["check-quotes"][0])
        self.assertEqual(s["qa-layout"][0][-2:], ["--title-lines", "1"])
        self.assertIn("--corpus", s["leak-check"][0])
        self.assertIn("--names", s["leak-check"][0])
        self.assertIn("--layout", s["check-pdf"][0])

    def test_case_is_the_folder_with_the_plan(self):
        touch(os.path.join(self.case, "PLAN.md"), "# Plan\n")
        touch(os.path.join(self.case, "deck", "work", "x.txt"))
        self.assertEqual(qs.find_case(os.path.dirname(self.index)), self.case)

    def test_skip_with_reason_and_missing_gate_fails(self):
        touch(os.path.join(self.case, "work", "qa.json"), json.dumps({"skip": {g: "prueba" for g in qs.GATES if g != "check-plan"}}))
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = qs.main([self.index, "--out", os.path.join(self.case, "out"), "-q"])
        self.assertEqual(code, 1)                     # check-plan: no PLAN.md
        self.assertIn("FALTA", out.getvalue())
        self.assertIn("SALTA", out.getvalue())

    def test_relative_out_is_the_callers_folder(self):
        touch(os.path.join(self.case, "work", "qa.json"), json.dumps({"skip": {g: "prueba" for g in qs.GATES if g != "check-deck"}}))
        with tempfile.TemporaryDirectory() as caller:
            here = os.getcwd()
            os.chdir(caller)
            try:
                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    qs.main([self.index, "--out", "reports", "-q"])
            finally:
                os.chdir(here)
            self.assertTrue(os.path.isdir(os.path.join(caller, "reports")))
            self.assertIn(os.path.realpath(os.path.join(caller, "reports")), os.path.realpath(out.getvalue().split("medición en ")[-1].strip()))

    def test_verdict_line(self):
        self.assertEqual(qs.last_line("a\ncheck-x: 2 problema(s)\nQuita cada una."), "check-x: 2 problema(s)")


if __name__ == "__main__":
    unittest.main()
