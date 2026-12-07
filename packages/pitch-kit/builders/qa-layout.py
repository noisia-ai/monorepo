#!/usr/bin/env python3
"""
qa-layout.py: mide el deck en Chrome headless y falla si una slide deja huecos, se sale de su
marco, trae gráficas que no llenan su caja, o rompe la forma pixel perfect que el kit pide.

    python3 builders/qa-layout.py <deck-dir>/index.html [--gap 80] [--fill 0.85]
                                  [--title-lines 2] [--align 3] [--cap 1.2] [--repeat 3]
                                  [--max-sizes título=1,cuerpo=4] [--skip align,figuras]
                                  [--allow-repeat lineas.txt] [--allow-figures etiquetas.txt]
                                  [--sizes layout_sizes.json] [--json qa_layout.json]

qa-render.py mira tinta en el borde del canvas; no ve un hueco a media slide ni una gráfica chica
dentro de su panel. Un V01 se rechazó por eso ("huecos", "gráficas que llenen su caja"); el V02
salió con este script en 0/0/0. Después, cuatro estudios pasaron todo y aun así salieron "no
Noisia": fondos rotos, solapes, títulos partidos, tarjetas hermanas desalineadas, una cifra con dos
valores. Revisa, en cada slide:

1. **Huecos en la slide:** franjas verticales vacías de más de --gap px entre encabezado y footer.
2. **Huecos en un panel:** lo mismo dentro de cada caja con fondo o borde de más de 160 px de alto.
3. **Se sale:** tinta por debajo del borde superior del footer o fuera del marco a los lados.
4. **Gráficas que no llenan:** cada `.cslot` mide qué parte de su caja ocupa lo que su `<svg>`
   dibuja. Por debajo de --fill (0.85) se marca.
5. **Imágenes rotas:** un `<img>` que no cargó o mide 0×0, y un `url()` de fondo que no carga.
6. **Solapes:** cajas hermanas que se enciman (las líneas de un texto en línea cuentan por separado),
   un elemento con `position:absolute` encima de otro con tinta, y cualquier texto o imagen encima
   del título de la slide.
7. **Título por alto real:** el título de una slide de contenido mide más de --title-lines líneas
   (2 por omisión; una XL corre con `--title-lines 1`). Se mide el alto contra el interlineado, no
   los caracteres. El pie `.fnote` va en una línea.
8. **Hermanas pixel perfect:** en una fila de tarjetas del mismo ancho, cada pieza equivalente (mismo
   tag y clases, hija directa de la tarjeta) empieza a la misma altura, con --align px (3) de margen.
9. **Un tamaño por rol:** tabla de tamaños por rol (título, eyebrow, cifra, encabezado, nota,
   cuerpo) en las slides de contenido. Falla cuando un rol pasa de su número de tamaños
   (--max-sizes; título 1 y eyebrow 1). Portada, subportadas y cierre son tipo de exhibición.
10. **Relleno:** una línea idéntica de --repeat-words palabras o más (6) en tarjetas de más de
    --repeat slides (3). Una fila de tarjetas de una misma slide cuenta una vez: es estructura.
11. **Ícono en línea a la altura de la mayúscula:** un `svg.ic` junto a su texto mide hasta --cap
    (1.2) veces la altura de la H de esa fuente (`ICONS.md`, regla 9). Los íconos de encabezado, de
    28 px o más, y los logos (sin `.ic`) no entran.
12. **Misma etiqueta, misma cifra:** una cifra grande (--fig-px, 28 px) o con `data-fig` lleva la
    etiqueta de su tarjeta; si la misma etiqueta aparece con dos valores en el deck, falla. Se
    comparan solo cifras de la misma unidad, y "12 mil" es "12,312" redondeado. Una slide con
    `data-scope="<marca>"` compara solo dentro de su marca.

Salidas de emergencia, todas con motivo en el changelog: `data-qa="skip"` saca una slide,
`data-qa="decor"` un elemento decorativo, `data-qa="overlay"` lo que va encima a propósito (una
píldora sobre una miniatura), `data-qa="free"` una fila de tarjetas que no se alinea, `data-qa="repeat"`
una línea que se repite a propósito, `data-qa="icon-free"` un ícono, `data-qa="fig-local"` una
cifra que no se cruza. --allow-repeat y --allow-figures reciben un archivo (una línea o etiqueta por
renglón). --skip apaga un check entero (huecos, paneles, desborde, llenado, rotas, solapes,
titulos, pie, align, tamaños, relleno, iconos, figuras).

Con --sizes escribe el tamaño real de cada `.cslot`; con --json, toda la medición (check-pdf.py la
lee para el fondo de cada página y la resolución de portada y subportadas).

La copia que se mide va a una carpeta temporal con `<base href>` al deck: la carpeta del caso no se
toca. Sale con 1 si encuentra algo, 2 si no pudo medir. Necesita Chrome (CHROME_PATH para otra ruta).
"""
import argparse, html, json, os, re, shutil, subprocess, sys, tempfile, unicodedata
from pathlib import Path

CHROME = os.environ.get("CHROME_PATH", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
PROBE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "qa-layout.js")

# Roles by engine class, first match wins; anything else is body. Extend with --roles.
ROLES = [
    ["título", ".hl, .title"],
    ["eyebrow", ".eb"],
    ["cifra", ".kn, .kfig, .reading-fig, .wact-big, .rec-stat b, .mcol-num, [data-fig]"],
    ["encabezado", "h3, h4, h5, .ph, .sub, .camp-q, .wact-head, .wact-mid, .rec-head, .nextp-head, .khead, .mcol-label"],
    ["nota", ".foot, .fnote, .kbase, .reading-base, .tag, .chip, .kchip, .leg, .lg, .src, .readguide, small, "
             "figcaption, .slide-header, .slide-footer, .rec-pill, .camp-kicker, .wact-small, .vfoot, .cmeta"],
]
ENGINE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine")
CHECKS = ["huecos", "paneles", "desborde", "llenado", "rotas", "solapes", "titulos", "pie", "align",
          "tamaños", "relleno", "iconos", "figuras"]


def _px(value, vw=19.2, rem=16.0):
    """A CSS length at the 1920 canvas: px, rem, vw and clamp(); None for em or %."""
    v = value.strip()
    m = re.fullmatch(r"clamp\((.+),(.+),(.+)\)", v)
    if m:
        lo, mid, hi = (_px(x, vw, rem) for x in m.groups())
        return None if None in (lo, mid, hi) else min(max(lo, mid), hi)
    m = re.fullmatch(r"(\d+(?:\.\d+)?)(px|rem|vw)", v)
    if not m:
        return None
    return float(m.group(1)) * {"px": 1, "rem": rem, "vw": vw}[m.group(2)]


def engine_scale(engine_dir=ENGINE_DIR):
    """Every font size the engine declares, at the 1920 canvas: the allowed set of a study."""
    sizes, tokens = set(), {}
    for name in ("noisia-tokens.css", "deck.css", "deck-components.css"):
        path = os.path.join(engine_dir, name)
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            text = re.sub(r"/\*.*?\*/", " ", fh.read(), flags=re.S)
        for var, val in re.findall(r"(--(?:type|edge)[\w-]*)\s*:\s*([^;]+);", text):
            tokens[var] = _px(val)
        for val in re.findall(r"font-size\s*:\s*([^;}]+)", text):
            val = val.replace("!important", "").strip()
            m = re.fullmatch(r"var\((--[\w-]+)\)", val)
            px = tokens.get(m.group(1)) if m else _px(val)
            if px:
                sizes.add(round(px * 2) / 2)
    sizes |= {round(v * 2) / 2 for v in tokens.values() if v}
    return sorted(sizes)


def probe_page(src, deck, cfg):
    with open(PROBE, encoding="utf-8") as fh:
        script = fh.read()
    script = script.replace("__CFG__", json.dumps(cfg, ensure_ascii=False))
    inject = ("<style>deck-stage > section { visibility: visible !important; opacity: 1 !important; }</style>"
              f"<script>{script}</script>")
    base = f'<base href="{Path(deck).as_uri()}/">'
    m = re.search(r"<head\b[^>]*>", src, flags=re.I)
    src = src[:m.end()] + base + src[m.end():] if m else base + src
    return src.replace("</body>", inject + "</body>") if "</body>" in src else src + inject


def measure(index, cfg):
    deck = os.path.dirname(os.path.abspath(index))
    with open(index, encoding="utf-8") as fh:
        src = fh.read()
    tmpdir = tempfile.mkdtemp(prefix="qa-layout-")
    tmp = os.path.join(tmpdir, "index.html")
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(probe_page(src, deck, cfg))
    try:
        dom = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                              "--allow-file-access-from-files",
                              "--window-size=1920,1080", "--force-device-scale-factor=1",
                              "--virtual-time-budget=25000", "--run-all-compositor-stages-before-draw",
                              "--dump-dom", "file://" + tmp],
                             capture_output=True, text=True, timeout=300).stdout
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
    m = re.search(r'<pre id="__qa_layout">(.*?)</pre>', dom, re.S)
    return json.loads(html.unescape(m.group(1))) if m else None


# --- rules over the measurement (pure functions, tested without Chrome) -------------------------

def norm_line(s):
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^\w%]+", " ", s).split())


def filler(cards, repeat=3, min_words=6, allow=()):
    """Lines that appear identical in cards of more than `repeat` slides: [(line, n_slides, [slides])].
    A label repeated across one row of sibling cards is structure, so a slide counts once."""
    allowed = {norm_line(a) for a in allow}
    seen = {}
    for label, lines in cards:
        for line in set(norm_line(x) for x in lines):
            if len(line.split()) < min_words or line in allowed or not re.search(r"[a-z]{3}", line):
                continue
            seen.setdefault(line, [])
            if label not in seen[line]:
                seen[line].append(label)
    return sorted(((l, len(s), s) for l, s in seen.items() if len(s) > repeat), key=lambda x: -x[1])


def role_table(rows):
    """{role: {size: count}} from [label, role, size, class, text]."""
    t = {}
    for _, role, size, _, _ in rows:
        t.setdefault(role, {}).setdefault(size, 0)
        t[role][size] += 1
    return t


def role_strays(rows, scale, max_sizes=None):
    """Sizes outside the engine's scale, by role, with where they are; and, for a role capped with
    --max-sizes (título and eyebrow always at one), the sizes beyond its most used ones."""
    table, out = role_table(rows), []
    caps = {"título": 1, "eyebrow": 1, **(max_sizes or {})}
    on_scale = lambda s: any(abs(s - x) <= 0.25 for x in scale)
    for role, sizes in sorted(table.items()):
        off = sorted(s for s in sizes if not on_scale(s))
        if off:
            where = [(r[0], r[2], r[3], r[4]) for r in rows if r[1] == role and r[2] in off]
            out.append((role, "fuera de la escala del engine", off, where))
        cap = caps.get(role)
        if cap and len(sizes) > cap:
            keep = {s for s, _ in sorted(sizes.items(), key=lambda kv: (-kv[1], kv[0]))[:cap]}
            extra = sorted(set(sizes) - keep)
            where = [(r[0], r[2], r[3], r[4]) for r in rows if r[1] == role and r[2] in extra]
            out.append((role, f"más de {cap} tamaño(s); el más usado es {', '.join(f'{x:g}' for x in sorted(keep))} px", extra, where))
    return out


FIG_RE = re.compile(r"^\s*([+\-−]?)\s?(\d[\d.,   ]*)\s?(%|pp|p\.p\.|x|×|k|K|M|mil|millones|mi|bi|mn)?\s*$")


def parse_fig(text):
    """'34%' -> (34.0, '%', 0.5); '12 mil' -> (12000, '', 500); '12,312' -> (12312, '', 0.5)."""
    m = FIG_RE.match(text)
    if not m:
        return None
    sign, body, unit = m.group(1), m.group(2).strip(), (m.group(3) or "")
    body = body.replace(" ", " ").replace(" ", " ")
    if re.fullmatch(r"\d{1,3}(?:[., ]\d{3})+", body):
        v, step = float(re.sub(r"\D", "", body)), 1.0
    else:
        b = body.replace(" ", "")
        if b.count(",") + b.count(".") > 1:
            return None
        dec = re.split(r"[.,]", b)[1] if re.search(r"[.,]", b) else ""
        v, step = float(b.replace(",", ".")), 10 ** -len(dec)
    mult = {"k": 1e3, "K": 1e3, "mil": 1e3, "M": 1e6, "millones": 1e6, "mi": 1e6, "mn": 1e6, "bi": 1e9}.get(unit, 1)
    unit = "" if mult != 1 else ("%" if unit == "%" else ("pp" if unit in ("pp", "p.p.") else ("x" if unit in ("x", "×") else "")))
    v = -v if sign in ("-", "−") else v
    return v * mult, unit, step * mult / 2


def figure_clashes(figures, allow=()):
    """Same label with two values: [(label, [(value text, [slides])])].

    A `data-fig` key is compared everywhere. A label read from the card is compared only when it
    names one figure on its slide (a label repeated across a row of cards is a column, not an
    identity), has three words or more, and the two slides share their scope (`data-scope`,
    `data-brand` or `data-chap`): the same KPI of two brands or two chapters is two figures."""
    allowed = {norm_line(a) for a in allow}
    per_slide = {}
    for label, lab, text, declared, scope in figures:
        if not declared:
            k = norm_line(re.sub(r"\d[\d.,]*", " ", lab))
            per_slide[(label, k)] = per_slide.get((label, k), 0) + 1
    groups = {}
    for label, lab, text, declared, scope in figures:
        key = lab.strip() if declared else norm_line(re.sub(r"\d[\d.,]*", " ", lab))
        if key in allowed or norm_line(key) in allowed:
            continue
        if not declared and (len(key.split()) < 3 or per_slide.get((label, key), 0) > 1):
            continue
        p = parse_fig(text)
        if not p:
            continue
        groups.setdefault(("data-fig", key) if declared else (scope, key), []).append((p, text.strip(), label, lab))
    out = []
    for (scope, key), items in groups.items():
        by_unit = {}
        for it in items:
            by_unit.setdefault(it[0][1], []).append(it)
        for unit, its in by_unit.items():
            base = its[0]
            diff = [it for it in its if abs(it[0][0] - base[0][0]) > max(it[0][2], base[0][2]) + 1e-9]
            if diff:
                vals = {}
                for it in its:
                    vals.setdefault(it[1], []).append(it[2])
                out.append((its[0][3] + (f" [{scope}]" if scope and scope != "data-fig" else ""), sorted(vals.items())))
    return out


def read_list(path):
    if not path:
        return []
    with open(path, encoding="utf-8") as fh:
        return [l.strip() for l in fh if l.strip() and not l.startswith("#")]


def parse_max(spec):
    out = {}
    for part in (spec or "").split(","):
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip()] = int(v)
    return out


def evaluate(out, a):
    """Every finding as (check, line) after the rules; the measurement stays untouched."""
    skip = set(a.skip)
    f = []
    if "huecos" not in skip:
        f += [("huecos", f"slide {L}: " + ", ".join(f"{x}→{y} px" for x, y in g)) for L, g in out["gaps"]]
    if "paneles" not in skip:
        f += [("paneles", f"slide {L} · {cls}: {x}→{y} px") for L, cls, x, y in out["panel_gaps"]]
    if "desborde" not in skip:
        f += [("desborde", f"slide {L} · {cls}: {d} px") for L, cls, d in out["overflow"]]
    if "llenado" not in skip:
        f += [("llenado", f"slide {L} · {slot}: ancho {w:.0%}, alto {h:.0%}")
              for L, slot, w, h in out["fill"] if w < a.fill or h < a.fill]
    if "rotas" not in skip:
        f += [("rotas", f"slide {L} · {kind}: {src}") for L, kind, src in out.get("broken", [])]
    if "solapes" not in skip:
        f += [("solapes", f"slide {L} · {how}: {x} sobre {y} ({w}×{h} px)") for L, how, x, y, (w, h) in out.get("overlap", [])]
    if "titulos" not in skip:
        f += [("titulos", f"slide {L}: título en {n} líneas (máximo {a.title_lines}) a {fs:g}px: «{t}»")
              for L, n, fs, t in out.get("titles", []) if n > a.title_lines]
        sizes = sorted({fs for _, _, fs, _ in out.get("titles", [])})
        if len(sizes) > 1:
            f.append(("titulos", f"los títulos de contenido tienen {len(sizes)} tamaños: {', '.join(f'{s:g}' for s in sizes)} px"))
    if "pie" not in skip:
        f += [("pie", f"slide {L}: el pie ocupa {n} líneas: «{t}»") for L, n, t in out.get("fnotes", []) if n > 1]
    if "align" not in skip:
        for row in out.get("align", []):
            L, grp, key, tops, spread = row[:5]
            more = f"; arrastra {row[5]} pieza(s) más abajo" if len(row) > 5 and row[5] else ""
            f.append(("align", f"slide {L} · {grp} › {key}: arranca en {tops} px dentro de cada tarjeta (±{spread}){more}"))
    if "tamaños" not in skip:
        for role, why, sizes, where in role_strays(out.get("roles", []), engine_scale(), parse_max(a.max_sizes)):
            f.append(("tamaños", f"{role}: {', '.join(f'{x:g}' for x in sizes)} px, {why} ({len(where)} elemento(s))"))
            for L, sz, cls, t in where[:6]:
                f.append(("tamaños", f"   slide {L} · {cls} a {sz:g}px: «{t}»"))
    if "relleno" not in skip:
        f += [("relleno", f"«{l[:80]}» en tarjetas de {n} slides ( {', '.join(dict.fromkeys(s))})")
              for l, n, s in filler(out.get("cards", []), a.repeat, a.repeat_words, read_list(a.allow_repeat))]
    if "iconos" not in skip:
        groups = {}
        for L, cls, h, c, r, t in out.get("icons", []):
            groups.setdefault((cls, h, c, r), []).append(L)
        for (cls, h, c, r), slides in sorted(groups.items(), key=lambda kv: -len(kv[1])):
            where = ", ".join(list(dict.fromkeys(slides))[:6]) + (" …" if len(set(slides)) > 6 else "")
            f.append(("iconos", f".{cls}: ícono de {h:g}px junto a una mayúscula de {c:g}px ({r}×), {len(slides)} vez/veces (slides {where})"))
    if "figuras" not in skip:
        for lab, vals in figure_clashes(out.get("figures", []), read_list(a.allow_figures)):
            f.append(("figuras", f"«{lab}»: " + " · ".join(f"{v} (slides {', '.join(dict.fromkeys(s))})" for v, s in vals)))
    return f


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("index")
    ap.add_argument("--gap", type=int, default=80)
    ap.add_argument("--fill", type=float, default=0.85)
    ap.add_argument("--title-lines", type=int, default=2, help="líneas máximas del título de contenido (1 en una XL)")
    ap.add_argument("--align", type=float, default=3, help="px de margen entre piezas equivalentes de tarjetas hermanas")
    ap.add_argument("--cap", type=float, default=1.2, help="alto máximo del ícono en línea, en alturas de mayúscula")
    ap.add_argument("--repeat", type=int, default=3, help="una línea en más de N tarjetas es relleno")
    ap.add_argument("--repeat-words", type=int, default=6)
    ap.add_argument("--fig-px", type=float, default=28, help="tamaño desde el que un número suelto es una cifra")
    ap.add_argument("--max-sizes", help="tamaños por rol, p. ej. 'cuerpo=5,nota=4'")
    ap.add_argument("--skip", default="", help="checks que no corren, separados por comas: " + ", ".join(CHECKS))
    ap.add_argument("--allow-repeat", help="líneas que se repiten a propósito, una por renglón")
    ap.add_argument("--allow-figures", help="etiquetas que llevan cifras distintas a propósito, una por renglón")
    ap.add_argument("--sizes", help="escribe aquí el tamaño de cada .cslot")
    ap.add_argument("--json", help="escribe aquí la medición completa")
    a = ap.parse_args(argv)
    a.skip = [s.strip() for s in a.skip.split(",") if s.strip()]
    unknown = set(a.skip) - set(CHECKS)
    if unknown:
        print(f"qa-layout: --skip no conoce {', '.join(sorted(unknown))}; los checks son {', '.join(CHECKS)}")
        return 2
    if not os.path.exists(CHROME):
        print(f"qa-layout: no encontré Chrome en {CHROME}; usa CHROME_PATH")
        return 2
    cfg = {"gap": a.gap, "align": a.align, "overlapPx": 3, "capTol": a.cap, "figPx": a.fig_px, "roles": ROLES}
    out = measure(a.index, cfg)
    if out is None:
        print("qa-layout: sin medición (¿el deck carga?)")
        return 2
    if a.json:
        with open(a.json, "w", encoding="utf-8") as fh:
            json.dump(out, fh, ensure_ascii=False, indent=1)
    if a.sizes:
        with open(a.sizes, "w", encoding="utf-8") as fh:
            json.dump(out["sizes"], fh, ensure_ascii=False, indent=1)
        print(f"tamaños escritos: {len(out['sizes'])} en {a.sizes}")
    found = evaluate(out, a)
    for check in CHECKS:
        rows = [line for c, line in found if c == check]
        state = "apagado" if check in a.skip else len([r for r in rows if not r.startswith("   ")])
        print(f"{check}: {state}")
        for line in rows[:40]:
            print(f"  {line}")
        if len(rows) > 40:
            print(f"  … y {len(rows) - 40} más (--json para la lista completa)")
    table = role_table(out.get("roles", []))
    if table:
        print("tamaños por rol (px: elementos):")
        for role, sizes in sorted(table.items()):
            print(f"  {role}: " + ", ".join(f"{s:g}: {n}" for s, n in sorted(sizes.items())))
    n = len([1 for c, line in found if not line.startswith("   ")])
    print("qa-layout: limpio" if not n else f"qa-layout: {n} problema(s)")
    return 1 if n else 0


if __name__ == "__main__":
    sys.exit(main())
