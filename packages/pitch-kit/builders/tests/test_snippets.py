"""Pruebas de snippets.py. Correr con: python3 -m unittest discover builders/tests"""
import importlib.util, json, math, os, re, tempfile, unittest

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

    def test_page_link_for_internal_targets(self):
        html = sn.cta("#p05", kind="page", page=5)
        self.assertIn('href="#p05"', html)
        self.assertIn(">Ver página 5<", html)
        self.assertIn(">See page 5<", sn.cta("#p05", kind="page", lang="en", page=5))
        with self.assertRaises(ValueError):
            sn.cta("https://example.com", kind="page")


STAGES = [{"name": "Descubrir", "value": 18, "share": "16%", "desc": "El video", "quote": "lo vi en un video"},
          {"name": "Pagar", "value": -46, "share": "14%", "desc": "La tarjeta"},
          {"name": "Devolver", "value": -58, "share": "11%", "desc": "El reembolso"},
          {"name": "Servicio", "value": -70, "share": "4%", "desc": "El bot", "directional": True}]


class Journey(unittest.TestCase):
    def test_curve_values_cells_and_columns(self):
        html = sn.journey(STAGES, share_label="de la conversación")
        self.assertTrue(html.startswith('<div class="jm"><svg'))
        for v in ("+18", "−46", "−58", "−70"):
            self.assertIn(f">{v}</text>", html)                        # the value on each point
        self.assertIn('paint-order="stroke"', html)                    # with its halo
        self.assertEqual(html.count('class="jmcell"'), 4)
        self.assertIn("repeat(4, minmax(0,1fr))", html)                # one column per stage after the axis
        self.assertIn("base chica, direccional", html)                 # the directional stage says so
        self.assertIn("“lo vi en un video”", html)
        self.assertNotRegex(re.sub(r"<[^>]+>", " ", html.split('class="jmlab"')[1]), r"\b\d{3,}\b")  # shares, never n

    def test_lowest_point_is_the_lowest_firm_one(self):
        self.assertEqual(sn._stage_state(STAGES), ["pos", "neg", "low", "dir"])

    def test_a_quote_that_does_not_fit_raises(self):
        long = dict(STAGES[0], quote="una mención demasiado larga para caber en tres renglones de treinta caracteres cada uno sin cortarla")
        with self.assertRaises(ValueError):
            sn.journey([long] + STAGES[1:])

    def test_mini_highlights_one_stage(self):
        svg = sn.journey_mini(STAGES, highlight=1, width=1040, height=440)
        self.assertIn('viewBox="0 0 1040 440"', svg)
        self.assertEqual(svg.count(f'fill="{sn.TEAL_SOFT}"'), 1)
        self.assertIn('font-weight="800" fill="%s">' % sn.INK, svg)    # the highlighted stage name

    def test_ticks_and_signs(self):
        self.assertEqual(sn.nice_ticks(-70, 18), [-75, -50, -25, 0, 25])   # round steps that cover the data and zero
        self.assertEqual(sn.signed(-4.4), "−4")
        self.assertEqual(sn.signed(3, "%"), "+3%")
        self.assertEqual(sn.signed(0), "0")


class Logos(unittest.TestCase):
    def test_equal_ink_area(self):
        h = sn.logo_height(sn.NOISIA_ASPECT)
        self.assertEqual(h, sn.NOISIA_HEIGHT)
        # a mark half as wide gets √2 × the height, and the same ink area
        h2 = sn.logo_height(sn.NOISIA_ASPECT / 2)
        self.assertAlmostEqual(h2, sn.NOISIA_HEIGHT * math.sqrt(2), places=0)
        self.assertAlmostEqual(h2 ** 2 * sn.NOISIA_ASPECT / 2, h ** 2 * sn.NOISIA_ASPECT, delta=40)

    def test_capped(self):
        self.assertEqual(sn.logo_height(0.2), round(1.6 * sn.NOISIA_HEIGHT, 1))   # a square-ish mark
        self.assertEqual(sn.logo_height(40), round(0.6 * sn.NOISIA_HEIGHT, 1))    # a very wide wordmark
        with self.assertRaises(ValueError):
            sn.logo_height(0)

    def test_ink_aspect_of_svg_and_png(self):
        from PIL import Image
        with tempfile.TemporaryDirectory() as d:
            svg = os.path.join(d, "a.svg")
            with open(svg, "w") as fh:
                fh.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"></svg>')
            self.assertAlmostEqual(sn.ink_aspect(svg), 3.0)
            png = os.path.join(d, "a.png")
            im = Image.new("RGBA", (400, 400), (0, 0, 0, 0))
            im.paste((20, 20, 20, 255), (100, 150, 300, 250))          # 200 × 100 of ink in a square canvas
            im.save(png)
            self.assertAlmostEqual(sn.ink_aspect(png), 2.0, places=1)
            flat = os.path.join(d, "b.png")
            im = Image.new("RGB", (400, 400), (255, 255, 255))
            im.paste((20, 20, 20), (50, 100, 350, 200))                 # on white, no alpha
            im.save(flat)
            self.assertAlmostEqual(sn.ink_aspect(flat), 3.0, places=1)

    def test_lockup_links_home_and_sizes_the_partner(self):
        html = sn.lockup("assets/partner.svg", sn.NOISIA_ASPECT / 2, "Partner", "p02")
        self.assertIn('<a class="homelink" href="#p02">', html)
        self.assertIn('class="logo-partner"', html)
        self.assertIn(f'height:{sn.logo_height(sn.NOISIA_ASPECT / 2):g}px', html)
        self.assertIn('class="lockup-x">×<', html)
        self.assertEqual(sn.footer_brand("Partner"), "Partner × noisia")
        self.assertEqual(sn.homelink(), '<img class="logo" src="logo_norm.svg" alt="Noisia">')


class Terms(unittest.TestCase):
    def test_one_icon_and_colour_per_term_and_stable(self):
        tm = sn.TermMap()
        a = tm.get("Precio")
        self.assertIs(tm.get("  precio "), a)                            # same term, same entry
        b = tm.add("envío", family="neg")
        self.assertNotEqual((a["icon"], a["color"]), (b["icon"], b["color"]))
        self.assertIn(b["color"], sn.TermMap.FAMILIES["neg"])
        chip = tm.chip("envío")
        self.assertIn(f'--c:{b["color"]}', chip)
        self.assertIn('<svg class="ic"', chip)
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "terms.json")
            tm.save(p)
            again = sn.TermMap.load(p)
            self.assertEqual(again.get("precio"), a)

    def test_duplicates_and_unknown_icons_raise(self):
        tm = sn.TermMap()
        tm.add("precio", icon="coins", color="#e2543c")
        with self.assertRaises(ValueError):
            tm.add("precio")
        with self.assertRaises(ValueError):
            tm.add("costo", icon="coins", color="#e2543c")
        with self.assertRaises(KeyError):
            tm.add("otro", icon="no-existe")

    def test_default_icons_exist(self):
        for name in sn.TermMap.ICONS:
            self.assertTrue(sn.icon_inner(name), name)


class Charts(unittest.TestCase):
    def test_mini_bars(self):
        svg = sn.mini_bars([("A", 40), ("B", 20)], "#c98a12", width=400, height=100)
        self.assertEqual(svg.count('fill="#c98a12"'), 2)
        self.assertIn(">40%<", svg)
        with self.assertRaises(ValueError):
            sn.mini_bars([])

    def test_mx_map(self):
        with open(sn.MX_STATES, encoding="utf-8") as fh:
            geo = json.load(fh)
        self.assertEqual(len(geo["estados"]), 32)
        svg = sn.mx_map({"Jalisco": 10, "Puebla": 2}, labels=["Jalisco"], fmt=lambda v: f"{v}%")
        self.assertEqual(svg.count("<path"), 32)
        self.assertIn(f'fill="{sn.SEQ_TEAL[-1]}"', svg)                  # the maximum, darkest
        self.assertIn(">10%</text>", svg)
        self.assertIn('fill="#f4f4f4"', svg)                            # no value is not zero
        with self.assertRaises(KeyError):
            sn.mx_map({"Jalisko": 3})


if __name__ == "__main__":
    unittest.main()
