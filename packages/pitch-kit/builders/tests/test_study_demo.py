"""El deck de muestra (examples/study-demo) se arma y pasa las compuertas que no necesitan Chrome.
Correr con: python3 -m unittest discover builders/tests"""
import os, re, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.abspath(os.path.join(HERE, "..", ".."))
BUILD = os.path.join(KIT, "examples", "study-demo", "build.py")

try:
    import PIL  # noqa: F401
except ImportError:  # pragma: no cover
    PIL = None


def run(*args):
    return subprocess.run([sys.executable, *args], capture_output=True, text=True, cwd=KIT)


@unittest.skipIf(PIL is None, "Pillow no está instalado")
class StudyDemo(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = os.path.join(cls.tmp.name, "demo")
        r = run(BUILD, cls.out)
        assert r.returncode == 0, r.stderr
        with open(os.path.join(cls.out, "index.html"), encoding="utf-8") as fh:
            cls.src = fh.read()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_every_new_fragment_is_in_the_deck(self):
        for cls in ("idx toc", "subcover-copy", "class=\"jm\"", "read3 read4", "camp", "bcards", "concl", "closing-copy", "mxmap"):
            self.assertIn(cls, self.src)
        self.assertNotIn("{{", self.src)

    def test_logo_goes_to_the_index_and_the_index_to_each_subcover(self):
        ids = re.findall(r'<section class="slide[^"]*" id="(p\d\d)"[^>]*data-kind="index"', self.src)
        self.assertEqual(len(ids), 1)
        self.assertGreater(self.src.count(f'<a class="homelink" href="#{ids[0]}">'), 10)
        subcovers = re.findall(r'id="(p\d\d)"[^>]*data-kind="subcover"', self.src)
        self.assertEqual(len(subcovers), 4)
        for sid in subcovers:
            self.assertIn(f'<a class="idxc" href="#{sid}"', self.src)

    def test_gates_without_chrome(self):
        index = os.path.join(self.out, "index.html")
        for tool, args in (("check-deck.py", []), ("check-styles.py", []),
                           ("check-quotes.py", ["--source", os.path.join(self.out, "work", "fuente-citas.txt")])):
            r = run(os.path.join(KIT, "builders", tool), index, *args)
            self.assertEqual(r.returncode, 0, f"{tool}: {r.stdout[-600:]}")

    def test_cobrand_lockup(self):
        out = os.path.join(self.tmp.name, "cobrand")
        self.assertEqual(run(BUILD, out, "--cobrand").returncode, 0)
        with open(os.path.join(out, "index.html"), encoding="utf-8") as fh:
            src = fh.read()
        self.assertIn('class="lockup"', src)
        self.assertIn("Partner × noisia", src)
        self.assertNotIn("noisia · social intelligence architects", src)


if __name__ == "__main__":
    unittest.main()
