#!/usr/bin/env python3
"""
check-styles.py: falla el build si el deck trae un estilo que el kit prohíbe.

    python3 builders/check-styles.py <deck-dir>/index.html

En un caso, dos cortes seguidos volvieron a meter franjas de color en cards ya corregidas y hubo que
pedir dos veces que se quitaran. Una regla que se revisa a mano se pierde al rehacer una slide; esta
se revisa en cada build. Revisa el <style> del deck, los atributos style="" y las hojas CSS propias
del deck (no las cuatro del engine):

- border-left / border-top de color o de más de 1px (la franja de color en una card). Una línea
  fina neutra (1px con --border-subtle, --border-medium o un gris) pasa.
- box-shadow, filter y mask-image, que no se imprimen igual (los no negociables del prompt maestro).
- em dash en cualquier parte del HTML, incluido el <title>.
- `zoom`, en cualquier parte. Escalar una slide o un bloque con zoom fue la forma de esconder que no
  cabía, y sus títulos se rechazaron ("esos títulos no van").
- `font-size` o `background` sobre una clase del engine en el CSS propio del deck: una regla cuyo
  sujeto lleva la clase (`.hl`, `.panel .mini`, `.card.mia`) o que termina en un selector del
  engine (`.x .reading h4`). Los tamaños por deck se rechazaron ("tamaños que no van con nosotros");
  la escala la pone el engine (`LAYOUTS.md`, "Type scale"). El `background` solo falla cuando
  repinta la clase del engine (`.card`, `.panel .card`); una variante propia (`.hc.trama`, una celda
  rayada por base chica) la extiende y pasa. Un `style=""` en línea no entra aquí: los fragmentos
  del kit pintan el color de cada marca así. Un deck que no enlaza `deck.css` ni
  `deck-components.css` (las credenciales comerciales, regla 10 de `AGENTS.md`) no tiene clases del
  engine que pisar.
- un título de slide de contenido por encima de la escala de estudio (el `.deck-dense .hl` del
  engine, 46 px): una regla propia o un `style=""` con font-size sobre `.hl`, `.title`, `h1`, `h2` o
  una clase con "title" en el nombre, fuera de portada, subportada, capítulo o cierre. En un deck con
  `deck-dense` (todo estudio) falla; en un pitch, donde manda la escala 30/24, solo avisa.

Además avisa, sin fallar, cuando el CSS propio del deck define una regla cuyo sujeto es una clase
del engine sin acotarla (`.mini { … }`, `.mini:hover { … }`). En un caso, una `.mini` propia heredó la barra de
120 × 9 px del engine y todas las notas salieron cortadas a 9 px, sin error. Si la clase es tuya,
cámbiale el nombre; si es un ajuste a propósito del componente del engine, marca la línea con
`check-styles: allow`. `--clases` imprime las clases reservadas del engine con su archivo y línea.

Las declaraciones se leen dentro de su bloque: un selector con pseudoclase en la misma línea
(`td:first-child{border-left:4px solid coral}`) ya no las esconde.

Para una excepción con motivo, la línea lleva el comentario `check-styles: allow` (en CSS
`/* check-styles: allow <motivo> */`). Sale con 1 si encuentra algo; los avisos no cambian la
salida. Solo biblioteca estándar. Pruebas: `python3 -m unittest discover builders/tests`.
"""
import os, re, sys

ENGINE = {"noisia-tokens.css", "deck.css", "deck-components.css"}
ENGINE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine")
NEUTRAL_VARS = {"--border-subtle", "--border-medium", "--neutral-03", "--neutral-04", "--neutral-05",
                "--neutral-09", "--neutral-10", "--neutral-11", "--surface-01", "--surface-02",
                "--surface-03", "--bg-sunken", "--whisper"}
NAMED_NEUTRAL = {"transparent", "currentcolor", "white", "black", "inherit", "initial", "unset"}
ALLOW = "check-styles: allow"


def is_grey(hexv):
    h = hexv.lstrip("#")
    if len(h) in (3, 4):
        h = "".join(c * 2 for c in h[:3])
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return max(r, g, b) - min(r, g, b) <= 10


def colored_border(value):
    v = value.strip().lower()
    if v in ("none", "0", "0px") or v.startswith("none"):
        return None
    w = re.search(r"(\d+(?:\.\d+)?)px", v)
    if w and float(w.group(1)) > 1:
        return f"{w.group(1)}px"
    for var in re.findall(r"var\((--[a-z0-9-]+)", v):
        if var not in NEUTRAL_VARS:
            return var
    for hx in re.findall(r"#[0-9a-f]{3,8}\b", v):
        if not is_grey(hx):
            return hx
    if re.search(r"rgba?\(", v):
        nums = [float(n) for n in re.findall(r"\d+(?:\.\d+)?", v.split("rgb", 1)[1])[:3]]
        if len(nums) == 3 and max(nums) - min(nums) > 10:
            return "rgb de color"
    for word in re.findall(r"\b[a-z]+\b", v):
        if word in ("solid", "dashed", "dotted", "px", "none", "var") or word in NAMED_NEUTRAL:
            continue
        if word in ("red", "teal", "coral", "cyan", "orange", "green", "blue", "yellow", "purple", "pink"):
            return word
    return None


def read(path):
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def strip_comments(text):
    """Blank out /* … */ keeping newlines, so line numbers stay put."""
    return re.sub(r"/\*.*?\*/", lambda m: re.sub(r"[^\n]", " ", m.group(0)), text, flags=re.S)


def declarations(line):
    """Drop every selector on the line (anything up to an opening brace), so only declarations
    are left: `td:first-child{border-left:…}` gives `{border-left:…}`, not a property `td`."""
    line = re.sub(r"[^{};]*\{", "{", line)
    return re.findall(r"(?<![\w-])([a-z-]+)\s*:\s*([^;}\"]+)", line, flags=re.I)


def scan_css(text, where, raw=None):
    hits = []
    raw_lines = (raw if raw is not None else text).splitlines()
    for n, line in enumerate(text.splitlines(), 1):
        if n <= len(raw_lines) and ALLOW in raw_lines[n - 1]:
            continue
        for prop, val in declarations(line):
            p = prop.lower()
            if p in ("border-left", "border-top", "border-left-color", "border-top-color",
                     "border-left-width", "border-top-width"):
                why = colored_border(val)
                if why:
                    hits.append((where, n, f"{p}: {val.strip()}  (franja: {why})"))
            elif p in ("box-shadow", "-webkit-box-shadow") and val.strip().lower() != "none":
                hits.append((where, n, f"{p}: {val.strip()}"))
            elif p in ("filter", "-webkit-filter") and val.strip().lower() != "none":
                hits.append((where, n, f"{p}: {val.strip()}"))
            elif p in ("mask-image", "-webkit-mask-image", "mask", "-webkit-mask") and val.strip().lower() != "none":
                hits.append((where, n, f"{p}: {val.strip()}"))
            elif p == "zoom" and val.strip().lower() not in ("1", "normal", "100%", "reset"):
                hits.append((where, n, f"zoom: {val.strip()}  (la escala la pone el engine)"))
    return hits


def selectors(text):
    """(line, selector) for every rule in a CSS text whose comments are already blanked."""
    for m in re.finditer(r"([^{}]+)\{", text):
        sel = m.group(1).strip()
        if not sel or sel.startswith("@"):
            continue
        line = text.count("\n", 0, m.end())
        for one in sel.split(","):
            yield line + 1, " ".join(one.split())


def bare_class(sel):
    """The class a selector redefines globally: the whole selector is one class, with or without
    pseudo-classes (`.mini`, `.mini:hover`, `.mini::after`). A scoped or compound selector
    (`.panel .mini`, `.mini.mine`, `div.mini`) is a deliberate tweak and gives None."""
    bare = re.sub(r"::?[\w-]+(\([^)]*\))?", "", sel.strip())
    m = re.fullmatch(r"\.([\w-]+)", bare)
    return m.group(1) if m else None


def engine_classes(engine_dir=ENGINE_DIR):
    """{class: "file:line"} for every class the engine styles, first definition wins."""
    out = {}
    for name in ("deck.css", "deck-components.css"):
        path = os.path.join(engine_dir, name)
        if not os.path.exists(path):
            continue
        text = strip_comments(read(path))
        for line, sel in selectors(text):
            for cls in re.findall(r"\.([a-zA-Z][\w-]*)", sel):
                out.setdefault(cls, f"engine/{name}:{line}")
    return out


SIZE_PROPS = {"font-size", "font", "background", "background-color", "background-image"}
TITLE_CLASS = re.compile(r"^(?:hl|title)$|title|titulo|headline", re.I)
NOT_CONTENT = re.compile(r"cover|portada|subportada|chapter|capitulo|capítulo|display|divider|statement|"
                         r"closing|cierre|fechamento|contraportada", re.I)


def compounds(sel):
    """A selector split into its compound parts: `.a > .b c:hover` -> ['.a', '.b', 'c']."""
    sel = re.sub(r"::?[\w-]+(\([^)]*\))?", "", sel)
    return [c for c in re.split(r"\s*[>+~]\s*|\s+", sel.strip()) if c]


def engine_selectors(engine_dir=ENGINE_DIR):
    """Every engine selector that carries a class, as its tuple of compounds."""
    out = set()
    for name in ("deck.css", "deck-components.css"):
        path = os.path.join(engine_dir, name)
        if os.path.exists(path):
            for _, sel in selectors(strip_comments(read(path))):
                if "." in sel:
                    out.add(tuple(compounds(sel)))
    return out


def study_title_px(engine_dir=ENGINE_DIR):
    """The study scale's content title, read from the engine (`.deck-dense .hl`), 46 if absent."""
    path = os.path.join(engine_dir, "deck-components.css")
    if os.path.exists(path):
        m = re.search(r"\.deck-dense\s+\.hl\s*\{[^}]*font-size:\s*(\d+(?:\.\d+)?)px", read(path))
        if m:
            return float(m.group(1))
    return 46.0


def px(value):
    m = re.search(r"(\d+(?:\.\d+)?)px", value)
    return float(m.group(1)) if m else None


def rules(text):
    """(line, selector, body) for every rule of a CSS text whose comments are blanked."""
    for m in re.finditer(r"([^{}]+)\{([^{}]*)\}", text):
        sel = m.group(1).strip()
        if not sel or sel.startswith("@"):
            continue
        line = text.count("\n", 0, m.start(2)) + 1
        for one in sel.split(","):
            yield line, " ".join(one.split()), m.group(2)


def overrides(text, where, reserved, eng_sels, dense, title_px, raw=None, line_offset=0):
    """Fails for font-size/background on an engine class, and for content titles above the scale.
    Returns (hits, warns)."""
    hits, warns = [], []
    raw_lines = (raw if raw is not None else text).splitlines()
    for line, sel, body in rules(strip_comments(text)):
        if line <= len(raw_lines) and ALLOW in raw_lines[line - 1]:
            continue
        decl = {p.lower(): v.strip() for p, v in re.findall(r"(?<![\w-])([a-z-]+)\s*:\s*([^;]+)", body, flags=re.I)}
        parts = compounds(sel)
        if not parts:
            continue
        subject = set(re.findall(r"\.([\w-]+)", parts[-1]))
        suffix = [" ".join(e) for e in eng_sels if len(e) <= len(parts) and tuple(parts[-len(e):]) == e]
        engine_hit = sorted(subject & set(reserved)) or suffix
        # A background on a variant the deck adds (`.hc.hatch`, a hatched heat cell) extends the engine;
        # on the engine's own class (`.card`, `.panel .card`) it repaints it.
        repaint = suffix or (subject and subject <= set(reserved))
        for prop in SIZE_PROPS & set(decl):
            if prop == "font" and not px(decl[prop]):
                continue
            if prop.startswith("background") and not repaint:
                continue
            if engine_hit:
                hits.append((where, line + line_offset,
                             f"{prop}: {decl[prop]} sobre una clase del engine ({engine_hit[0]}) en `{sel}`;"
                             " la escala y los fondos los pone el engine"))
        size = px(decl.get("font-size", "")) or (px(decl["font"]) if "font" in decl else None)
        is_title = re.fullmatch(r"h[12]", re.sub(r"[.#\[].*", "", parts[-1]) or "") or any(
            TITLE_CLASS.search(c) for c in subject)
        if size and is_title and size > title_px and not NOT_CONTENT.search(sel) and not engine_hit:
            msg = (f"título de contenido a {size:g}px en `{sel}`; la escala de estudio es {title_px:g}px"
                   " (LAYOUTS.md, Type scale). Lo grande va solo en portada y subportadas")
            (hits if dense else warns).append((where, line + line_offset, msg if dense else "aviso: " + msg))
    return hits, warns


def inline_titles(src, dense, title_px):
    """style="font-size:…" on a title of a content slide."""
    out = []
    for sec in re.finditer(r"<section\b([^>]*)>(.*?)(?=<section\b|</deck-stage>|\Z)", src, flags=re.S | re.I):
        kind = " ".join(re.findall(r'(?:class|data-kind|data-label)="([^"]*)"', sec.group(1)))
        if NOT_CONTENT.search(kind):
            continue
        for tag in re.finditer(r"<(h[1-6]|\w+)\b([^>]*)>", sec.group(2)):
            attrs = tag.group(2)
            st = re.search(r'style\s*=\s*"([^"]*)"', attrs)
            if not st or ALLOW in attrs:
                continue
            c = re.search(r'class="([^"]*)"', attrs)
            classes = c.group(1).split() if c else []
            if NOT_CONTENT.search(" ".join(classes)):
                continue
            if not (tag.group(1).lower() in ("h1", "h2") or any(TITLE_CLASS.search(k) for k in classes)):
                continue
            m = re.search(r"font-size\s*:\s*(\d+(?:\.\d+)?)px", st.group(1))
            if m and float(m.group(1)) > title_px:
                line = src.count("\n", 0, sec.start(2) + tag.start()) + 1
                msg = (f"título de contenido a {m.group(1)}px en un style en línea; la escala de estudio es"
                       f" {title_px:g}px (LAYOUTS.md, Type scale)")
                out.append((dense, line, msg))
    return out


def clash(text, where, reserved, raw=None, line_offset=0):
    """Warnings for rules in the deck's own CSS whose subject is an engine class."""
    warns = []
    raw_lines = (raw if raw is not None else text).splitlines()
    for line, sel in selectors(strip_comments(text)):
        cls = bare_class(sel)
        if not cls or cls not in reserved:
            continue
        if line <= len(raw_lines) and ALLOW in raw_lines[line - 1]:
            continue
        warns.append((where, line + line_offset,
                      f"aviso: `{sel}` redefine .{cls}, que ya existe en {reserved[cls]}"))
    return warns


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv == ["--clases"]:
        for cls, where in sorted(engine_classes().items()):
            print(f".{cls}  {where}")
        return 0
    if len(argv) != 1:
        sys.exit(__doc__)
    path = argv[0]
    deck = os.path.dirname(os.path.abspath(path))
    src = read(path)
    reserved = engine_classes()
    eng_sels, title_px = engine_selectors(), study_title_px()
    dense = re.search(r"<deck-stage\b[^>]*class=\"[^\"]*\bdeck-dense\b", src, flags=re.I) is not None
    # Only a deck that links the study engine can override it. Commercial credentials link the tokens
    # alone and own `.card`, `.chip` and `.foot` in their base.css (AGENTS.md, rule 10).
    links = [os.path.basename(h) for h in re.findall(r'<link\b[^>]*href="([^"]+\.css)"', src, flags=re.I)]
    if not {"deck.css", "deck-components.css"} & set(links):
        reserved, eng_sels = {}, set()
    hits, warns = [], []

    for n, line in enumerate(src.splitlines(), 1):
        if "—" in line and ALLOW not in line:
            hits.append((os.path.basename(path), n, "em dash"))

    # <style> blocks and style="" attributes, keeping line numbers of the HTML
    for m in re.finditer(r"<style\b[^>]*>(.*?)</style>", src, flags=re.S | re.I):
        base = src.count("\n", 0, m.start(1))
        css = m.group(1)
        for where, n, msg in scan_css(strip_comments(css), os.path.basename(path), raw=css):
            hits.append((where, n + base, msg))
        warns += clash(css, os.path.basename(path), reserved, line_offset=base)
        h, w = overrides(css, os.path.basename(path), reserved, eng_sels, dense, title_px, line_offset=base)
        hits += h
        warns += w
    for m in re.finditer(r'style\s*=\s*"([^"]*)"', src, flags=re.I):
        line_no = src.count("\n", 0, m.start()) + 1
        line = src.splitlines()[line_no - 1]
        if ALLOW in line:
            continue
        for _, _, msg in scan_css(m.group(1), ""):
            hits.append((os.path.basename(path), line_no, msg))

    for href in re.findall(r'<link\b[^>]*href="([^"]+\.css)"', src, flags=re.I):
        if os.path.basename(href) in ENGINE or href.startswith(("http:", "https:")):
            continue
        css = os.path.normpath(os.path.join(deck, href))
        if os.path.exists(css):
            text = read(css)
            rel = os.path.relpath(css, deck)
            hits += scan_css(strip_comments(text), rel, raw=text)
            warns += clash(text, rel, reserved)
            h, w = overrides(text, rel, reserved, eng_sels, dense, title_px)
            hits += h
            warns += w

    for is_dense, line, msg in inline_titles(src, dense, title_px):
        (hits if is_dense else warns).append((os.path.basename(path), line, msg if is_dense else "aviso: " + msg))

    for where, n, msg in hits + warns:
        print(f"{where}:{n}: {msg}")
    if warns:
        print(f"check-styles: {len(warns)} aviso(s); una clase del engine redefinida se renombra si es tuya")
    print(f"check-styles: {len(hits)} problema(s)" if hits else "check-styles: limpio")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())
