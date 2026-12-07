"""Pruebas de check-corpus.py. Correr con: python3 -m unittest discover builders/tests"""
import copy, importlib.util, json, os, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("check_corpus", os.path.join(HERE, "..", "check-corpus.py"))
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)

with open(os.path.join(HERE, "..", "..", "templates", "corpus.example.json"), encoding="utf-8") as fh:
    EXAMPLE = json.load(fh)


def variant(**changes):
    c = copy.deepcopy(EXAMPLE)
    for path, value in changes.items():
        node, keys = c, path.split("__")
        for k in keys[:-1]:
            node = node[int(k)] if k.isdigit() else node[k]
        last = keys[-1]
        if value is None:
            del node[int(last) if last.isdigit() else last]
        else:
            node[int(last) if last.isdigit() else last] = value
    return c


class Corpus(unittest.TestCase):
    def test_example_is_clean(self):
        self.assertEqual(cc.check(EXAMPLE), [])

    def test_only_analysis_export_fails(self):
        """The rejected V01: the ETL started from the rawText: export alone."""
        c = variant(exports=[{"query": "categoria", "version": "analysis", "rows": 11000},
                             {"query": "marcas", "version": "total", "rows": 2000}])
        self.assertTrue(any("versión total" in f for f in cc.check(c)))

    def test_total_export_needs_its_row_count(self):
        for rows in (None, "30000"):
            exports = [{"query": "categoria", "version": "total"}, {"query": "marcas", "version": "total", "rows": 2000}]
            if rows is not None:
                exports[0]["rows"] = rows
            self.assertTrue(any("cuántas filas" in f for f in cc.check(variant(exports=exports))))

    def test_collected_from_analysis_counts_fails(self):
        c = variant(funnel__collected=11500)
        self.assertTrue(any("suma de los totales" in f for f in cc.check(c)))

    def test_missing_total_fails(self):
        c = variant(queries__0__total=None)
        self.assertTrue(any("falta `total`" in f for f in cc.check(c)))

    def test_missing_network_split_and_note_fail(self):
        c = variant(queries__1__by_network=None, network_note="")
        fails = cc.check(c)
        self.assertTrue(any("by_network" in f for f in fails))
        self.assertTrue(any("network_note" in f for f in fails))

    def test_crossed_versions_fail_but_counter_noise_passes(self):
        self.assertEqual(cc.check(variant(queries__1__by_network__websites=[163, 165])), [])
        self.assertTrue(cc.check(variant(queries__1__by_network__websites=[100, 400])))

    def test_funnel_must_go_down(self):
        c = variant(funnel__analysed=40000)
        self.assertTrue(any("no baja" in f for f in cc.check(c)))

    def test_deck_must_not_show_the_sample(self):
        self.assertTrue(any("analizadas" in f for f in cc.check(EXAMPLE, "32.000 menciones; lecturas sobre 2.700 voces")))
        self.assertTrue(any("únicas" in f for f in cc.check(EXAMPLE, "32,000 recolectadas, 29,000 únicas")))
        self.assertEqual(cc.check(EXAMPLE, "32,000 menciones; 12,700 en TikTok"), [])

    def test_sample_check_reads_whole_numbers(self):
        """A larger grouped number or a decimal is not the sample count."""
        self.assertEqual(cc.check(EXAMPLE, "32,000 menciones; población del mercado: 29,000,000 habitantes"), [])
        self.assertEqual(cc.check(EXAMPLE, "32,000 menciones; precio $2,700.50"), [])
        self.assertTrue(cc.check(EXAMPLE, "32,000 menciones (29.000 únicas)"))

    def test_sample_check_catches_abbreviations(self):
        self.assertTrue(any("únicas" in f for f in cc.check(EXAMPLE, "32,000 menciones; 29 mil voces únicas")))
        self.assertTrue(any("analizadas" in f for f in cc.check(EXAMPLE, "32 mil menciones; lecturas sobre 2,7 mil voces")))
        # The total's own abbreviation is not a sample figure.
        self.assertEqual(cc.check(EXAMPLE, "32 mil menciones recolectadas sobre la categoría"), [])

    def test_chart_axis_ticks_are_not_the_sample(self):
        deck = "32,000 menciones recolectadas. Menciones al mes 0 0.9 mil 1.8 mil 2.7 mil 3.6 mil 2024 2025"
        self.assertEqual(cc.check(EXAMPLE, deck), [])
        self.assertTrue(cc.check(EXAMPLE, "32,000 menciones recolectadas; 2,700 voces 1 2 3"))

    def test_deck_must_show_collected(self):
        self.assertEqual(cc.check(EXAMPLE, "Conversación recolectada: 32.000 menciones"), [])
        self.assertEqual(cc.check(EXAMPLE, "32 mil menciones sobre la categoría"), [])
        self.assertTrue(cc.check(EXAMPLE, "2.700 voces analizadas"))


class TotalSources(unittest.TestCase):
    """Rule 2 also accepts an API reading, an export without YouTube and a total declared by parts."""

    def api(self, reading):
        return variant(total_source="api", api_reading=reading,
                       exports=[{"query": "marcas", "version": "analysis", "rows": 500}])

    def test_api_reading_with_date_passes(self):
        r = {"read_at": "2026-12-01", "queries": {"categoria": 30000, "marcas": {"total": 2000}}}
        self.assertEqual(cc.check(self.api(r)), [])

    def test_api_reading_without_date_or_query_fails(self):
        fails = cc.check(self.api({"queries": {"categoria": 30000}}))
        self.assertTrue(any("read_at" in f for f in fails))
        self.assertTrue(any("marcas" in f and "no trae la cifra" in f for f in fails))

    def test_api_reading_far_from_counter_fails(self):
        r = {"read_at": "2026-12-01", "queries": {"categoria": 25000, "marcas": 2000}}
        self.assertTrue(any("lectura dice 25000" in f for f in cc.check(self.api(r))))

    def test_api_reading_from_file(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, "lectura.json"), "w", encoding="utf-8") as fh:
                json.dump({"read_at": "2026-12-01", "queries": {"categoria": 30000, "marcas": 2000}}, fh)
            self.assertEqual(cc.check(self.api("lectura.json"), base=d), [])
            self.assertTrue(any("no se pudo leer" in f for f in cc.check(self.api("falta.json"), base=d)))

    def test_youtube_counted_apart(self):
        c = variant(queries__0__by_network__youtube=[4000, 0], queries__0__total=34000, funnel__collected=36000)
        c["exports"][0]["rows"] = 30000           # the export carries no YouTube
        self.assertTrue(any("filas" in f for f in cc.check(c)))
        c["exports"][0]["youtube_rows"] = 0
        self.assertEqual(cc.check(c), [])
        c["exports"][0]["rows"] = 26000
        self.assertTrue(any("sin YouTube" in f for f in cc.check(c)))

    def test_composite_total(self):
        parts = [{"source": "export", "network": "facebook", "count": 11000, "file": "inputs/fb.csv"},
                 {"source": "api", "count": 19000, "reading": {"read_at": "2026-12-01", "total": 19000}}]
        c = variant(queries__0__total_parts=parts)
        c["exports"] = [e for e in c["exports"] if e["query"] != "categoria"]
        self.assertEqual(cc.check(c), [])
        c["queries"][0]["total_parts"][1]["count"] = 15000
        self.assertTrue(any("suman 26000" in f for f in cc.check(c)))
        c["queries"][0]["total_parts"][1]["count"] = 19000
        c["queries"][0]["total_parts"][0].pop("file")
        self.assertTrue(any("de qué exportación" in f for f in cc.check(c)))

    def test_reading_where_the_filter_did_not_move_fails(self):
        r = {"read_at": "2026-12-01", "queries": {
            "categoria": {"total": 30000, "filters": {"language": ["es"]}, "unfiltered_total": 30000, "filter_moved": False},
            "marcas": 2000}}
        fails = cc.check(self.api(r))
        self.assertTrue(any("categoria" in f and "no movió" in f for f in fails))
        r["queries"]["categoria"] = {"total": 30000, "unknown_params": ["languages"]}
        self.assertTrue(any("languages" in f for f in cc.check(self.api(r))))

    def test_part_read_under_its_own_key(self):
        reading = {"read_at": "2026-12-01", "queries": {"categoria_br": 19000, "categoria_mx": 11000}}
        parts = [{"source": "api", "market": "MX", "count": 11000, "reading": reading, "key": "categoria_mx"},
                 {"source": "api", "market": "BR", "count": 19000, "reading": reading, "key": "categoria_br"}]
        c = variant(queries__0__total_parts=parts)
        c["exports"] = [e for e in c["exports"] if e["query"] != "categoria"]
        self.assertEqual(cc.check(c), [])
        c["queries"][0]["total_parts"][1]["key"] = "categoria_ar"
        self.assertTrue(any("categoria_ar" in f for f in cc.check(c)))


class Markets(unittest.TestCase):
    """A market's deck shows that market's searches, not the whole study's collected figure."""

    def corpus(self):
        c = variant(queries__0__market="MX", queries__1__market="CL")
        return c

    def test_market_deck_shows_its_own_sum(self):
        c = self.corpus()
        self.assertEqual(cc.check(c, "30,000 menciones recolectadas en México", market="MX"), [])
        fails = cc.check(c, "32,000 menciones recolectadas", market="MX")
        self.assertTrue(any("recolectadas de MX (30,000)" in f for f in fails))

    def test_unknown_market_fails(self):
        self.assertTrue(any("market: AR" in f for f in cc.check(self.corpus(), "30,000", market="AR")))

    def test_market_from_composite_parts(self):
        parts = [{"source": "export", "market": "MX", "network": "facebook", "count": 11000, "file": "inputs/fb.csv"},
                 {"source": "api", "market": "BR", "count": 19000, "reading": {"read_at": "2026-12-01", "total": 19000}}]
        c = variant(queries__0__total_parts=parts)
        c["exports"] = [e for e in c["exports"] if e["query"] != "categoria"]
        self.assertEqual(cc.market_total(c, "BR"), 19000)
        self.assertEqual(cc.check(c, "19 mil menciones recolectadas en Brasil", market="BR"), [])

    def test_sample_still_cannot_show_in_a_market_deck(self):
        self.assertTrue(any("analizadas" in f for f in cc.check(self.corpus(), "30,000 y 2,700 voces", market="MX")))


if __name__ == "__main__":
    unittest.main()
