"""Pruebas de sentione-api.js con fixtures, sin red: la lectura fechada que pide check-corpus y que
ningún valor de encabezado salga de la página. Corren con node; sin node, se saltan.
Correr con: python3 -m unittest discover builders/tests"""
import importlib.util, json, os, shutil, subprocess, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
JS = os.path.join(HERE, "..", "sentione-api.js")
FIXTURE = os.path.join(HERE, "fixtures", "sentione-source-total.json")
NODE = shutil.which("node")

spec = importlib.util.spec_from_file_location("check_corpus", os.path.join(HERE, "..", "check-corpus.py"))
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)

SECRET = "valor-de-prueba-que-no-debe-salir"

# The page side, in a sandbox: a fake XHR answers source/total from the fixture (the first answer of
# each call is "in progress", to exercise the poll), the app's own call carries the header values,
# and the download lands in a list instead of a file.
PAGE = r"""
const fs = require('fs'), vm = require('vm');
const [js, fixture, secret] = process.argv.slice(1);
const fx = JSON.parse(fs.readFileSync(fixture, 'utf8'));
const byTopic = {};
for (const [id, q] of Object.entries(fx.spec.queries)) byTopic[q.topicId] = id;
const seen = [], bodies = {}, downloads = [];
let pending = 0;
class XHR {
  open(m, url) { this.url = url; this.h = {}; }
  setRequestHeader(k, v) { this.h[k] = v; }
  send(body) {
    if (!this.__own) return;
    seen.push(this.h);
    const b = JSON.parse(body), id = byTopic[b.topicId];
    (bodies[id] = bodies[id] || []).push(b);
    const empty = !b.language || !b.language.length;
    const r = fx.raw[id][empty && fx.raw[id].unfiltered ? 'unfiltered' : 'filtered'];
    pending = (pending + 1) % 2;
    this.status = 200;
    this.responseText = JSON.stringify(pending ? { success: false, progress: 0 } : r);
    setImmediate(() => this.onload());
  }
}
const sandbox = {
  XMLHttpRequest: XHR, setTimeout: (f) => setImmediate(f), Blob, JSON, Object, Promise, Number, String, Date, Array,
  URL: { createObjectURL: (blob) => blob },
  document: {
    body: { appendChild() {} },
    createElement: () => ({ click() { downloads.push(this); }, remove() {} }),
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
const installed = vm.runInContext(fs.readFileSync(js, 'utf8'), sandbox);
// The app makes its own call, with its headers: that is what the script captures.
const app = new XHR(); app.open('POST', '/api/source/total');
app.setRequestHeader('X-API-KEY', secret); app.setRequestHeader('X-API-DEVICE-ID', secret);
// The panel had a language filter on: read() must not inherit it.
sandbox.XMLHttpRequest.prototype.send.call(app, JSON.stringify({ topicId: 0, type: 'all', language: ['pt'], sourceId: 7 }));
(async () => {
  const ret = await sandbox.__sentione.read(Object.assign({ file: 'lectura.json' }, fx.spec));
  const text = await downloads[0].href.text();
  console.log(JSON.stringify({ installed, ret, file: downloads[0].download, text, bodies,
    sentKey: seen.length > 0 && seen.every((h) => h['X-API-KEY'] === secret) }));
})();
"""


@unittest.skipUnless(NODE, "sin node")
class SentioneApi(unittest.TestCase):
    def node(self, script, *args):
        p = subprocess.run([NODE, "-e", script, "--", *args], capture_output=True, text=True, timeout=60)
        self.assertEqual(p.returncode, 0, p.stderr)
        return json.loads(p.stdout)

    def reading(self):
        script = ("const m = require(process.argv[1]); const fx = require(process.argv[2]);"
                  "console.log(JSON.stringify(m.reading(fx.spec, fx.raw, Date.UTC(2026, 11, 7, 18, 0))))")
        return self.node(script, os.path.abspath(JS), os.path.abspath(FIXTURE))

    def test_reading_shape(self):
        r = self.reading()
        self.assertEqual(r["read_at"], "2026-12-07T18:00:00Z")
        self.assertEqual(r["window"]["from"], "2025-11-01T00:00:00Z")
        self.assertIn("YouTube", r["note"])
        cat = r["queries"]["categoria"]
        self.assertEqual(cat["total"], 30000)
        self.assertEqual(cat["by_network"]["facebook"], 11000)
        self.assertNotIn("filters", cat)
        marcas = r["queries"]["marcas"]
        self.assertEqual((marcas["total"], marcas["unfiltered_total"], marcas["filter_moved"]), (2000, 3200, True))
        self.assertEqual(marcas["filters"], {"language": ["es", "es-mx"]})
        self.assertIs(r["queries"]["mal_escrita"]["filter_moved"], False)
        caida = r["queries"]["linea_base_caida"]
        self.assertNotIn("filter_moved", caida)
        self.assertIn("línea base", caida["error"])
        self.assertEqual(r["queries"]["mal_escrita"]["unknown_params"], ["languages"])
        self.assertNotIn("unknown_params", marcas)

    def test_check_corpus_accepts_the_reading_and_catches_a_filter_that_did_not_move(self):
        with open(os.path.join(HERE, "..", "..", "templates", "corpus.example.json"), encoding="utf-8") as fh:
            corpus = json.load(fh)
        r = self.reading()
        corpus.update(total_source="api", api_reading=r, exports=[])
        self.assertEqual(cc.check(corpus), [])
        del r["queries"]["linea_base_caida"]          # an extra search the example corpus does not have
        del r["queries"]["mal_escrita"]
        self.assertEqual(cc.check(corpus), [])
        r["queries"]["marcas"]["filter_moved"] = False
        self.assertTrue(any("no movió" in f for f in cc.check(corpus)))
        del r["queries"]["marcas"]["filter_moved"]
        self.assertTrue(any("sin probar" in f for f in cc.check(corpus)))
        r["queries"]["marcas"]["error"] = "la línea base sin filtro falló: timeout"
        self.assertTrue(any("trae un error" in f for f in cc.check(corpus)))

    def test_page_reads_downloads_and_never_exposes_headers(self):
        out = self.node(PAGE, os.path.abspath(JS), os.path.abspath(FIXTURE), SECRET)
        self.assertEqual(out["installed"], "instalado")
        self.assertTrue(out["sentKey"], "las llamadas propias no llevaron los encabezados capturados")
        self.assertEqual(out["file"], "lectura.json")
        self.assertEqual(out["ret"]["totales"]["categoria"], 30000)
        self.assertIn("NO movió", out["ret"]["totales"]["mal_escrita"])
        self.assertIn("languages", out["ret"]["totales"]["mal_escrita"])
        self.assertIn("ERROR", out["ret"]["totales"]["linea_base_caida"])
        cat = out["bodies"]["categoria"][-1]
        self.assertEqual((cat["language"], cat["sourceId"]), ([], None), "heredó el filtro del panel")
        written = json.loads(out["text"])
        self.assertEqual(written["queries"]["marcas"]["unfiltered_total"], 3200)
        self.assertNotIn(SECRET, out["text"])
        self.assertNotIn(SECRET, json.dumps(out["ret"]))


if __name__ == "__main__":
    unittest.main()
