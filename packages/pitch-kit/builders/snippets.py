#!/usr/bin/env python3
"""
snippets.py: piezas de HTML y SVG que un builder de caso pide al kit en vez de escribirlas a mano.

    import importlib.util
    spec = importlib.util.spec_from_file_location("snippets", "<kit>/builders/snippets.py")
    snippets = importlib.util.module_from_spec(spec); spec.loader.exec_module(snippets)

| helper | qué escribe | fragmento |
|---|---|---|
| `cta(href, kind, lang)` | la liga de una cita o de una página, sin URL visible | toda cita, `conclusions` |
| `journey(stages)` | el `.jm` a todo el ancho: curva SVG con su valor en cada punto, la mención corta arriba de cada etapa y las celdas de abajo | `journey` |
| `journey_mini(stages, highlight)` | la misma curva chica para el tablero de un capítulo, con su etapa resaltada | `chapter-dashboard` |
| `mini_bars(rows, color)` | barras horizontales chicas en el color de una marca | `brand-cards` |
| `logo_height(aspect)` | el alto de un logo para igualar su área de tinta con la de otro | `brand-cards`, lockup |
| `lockup(partner_src, aspect)` | el lockup Partner × noisia del header, con la liga al índice | todas las slides de un co-branding |
| `homelink(index_id)` | el logo de noisia con la liga al índice | todas las slides con índice |
| `TermMap` | un ícono y un color por término, el mismo en todo el deck | readings, fichas, conclusiones |
| `mx_map(values)` | México por estado (Natural Earth), coropleta secuencial | slide de mapa |

cta(): la liga de una cita. La URL nunca se muestra: el texto es un llamado corto en el idioma
del deck ("Ver reseña", "Ver vacante", "Ver publicación"), en una línea (`.qcta` lleva
`white-space:nowrap`) y con la flecha a la altura de la mayúscula. Con `kind="page"` es la liga a una
página del mismo deck (`#p07` → "Ver página 7"). En el PDF la liga sigue viva (`check-pdf.py` lo
revisa). Solo biblioteca estándar; `ink_aspect()` de un PNG necesita Pillow.
"""
import html, json, math, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.join(HERE, "..")
LABELS = {
    "es": {"post": "Ver publicación", "review": "Ver reseña", "job": "Ver vacante", "video": "Ver video",
           "article": "Ver nota", "ad": "Ver anuncio", "page": "Ver página {n}"},
    "en": {"post": "See post", "review": "See review", "job": "See job post", "video": "See video",
           "article": "See article", "ad": "See ad", "page": "See page {n}"},
    "pt": {"post": "Ver publicação", "review": "Ver avaliação", "job": "Ver vaga", "video": "Ver vídeo",
           "article": "Ver matéria", "ad": "Ver anúncio", "page": "Ver página {n}"},
}
_ICONS = os.path.join(KIT, "assets", "icons.json")
_ICON_CACHE = {}

# Engine colours (noisia-tokens.css, CHARTS.md). SVG attributes do not resolve CSS variables in
# every renderer, so the charts carry the hex.
TEAL, TEAL_SOFT, CORAL, CORAL_SOFT_POINT, AMBER, POSITIVE = "#008a8a", "#e6f7f7", "#e2543c", "#e88f7c", "#c98a12", "#008f66"
INK, GREY, GRID, AXIS, NEG_TEXT = "#0a0a0a", "#6d6d6d", "#ededed", "#8a8a8a", "#c2412b"


def esc(s):
    return html.escape(str(s), quote=True)


def icon_inner(name):
    """The inner paths of an Iconoir glyph from assets/icons.json ('' if it is not there)."""
    if not _ICON_CACHE:
        try:
            with open(_ICONS, encoding="utf-8") as fh:
                _ICON_CACHE.update(json.load(fh)["ic"])
        except (OSError, ValueError, KeyError):
            _ICON_CACHE["__none__"] = ""
    return _ICON_CACHE.get(name, "")


def icon(name, cls="ic", color=None):
    """An inline Iconoir icon, stroked, sized by its class (ICONS.md, rule 9)."""
    inner = icon_inner(name)
    if not inner:
        raise KeyError(f"icon: {name!r} no está en assets/icons.json")
    style = f' style="color:{esc(color)}"' if color else ""
    return (f'<svg class="{esc(cls)}"{style} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
            f'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{inner}</svg>')


def _arrow():
    inner = icon_inner("arrow-right") or \
        '<path d="M3 12H21M21 12L14 5M21 12L14 19" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>'
    return ('<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
            f'aria-hidden="true">{inner}</svg>')


def cta(href, kind="post", lang="es", label=None, page=None):
    """The link of a quote, with no URL shown. kind: post, review, job, video, article, ad; or page,
    for a link to another slide of the same deck (`#p07`, page 7)."""
    href = "" if href is None else str(href)
    labels = LABELS.get(lang, LABELS["es"])
    if kind == "page":
        if not re.fullmatch(r"#[\w-]+", href):
            raise ValueError(f"cta: una liga a página es #id, no {href!r}")
        if page is None:
            m = re.search(r"(\d+)$", href)
            if not m and not label:
                raise ValueError(f"cta: {href!r} no dice su página; pasa page=")
            page = int(m.group(1)) if m else None
        text = label or labels["page"].format(n=page)
    else:
        if not href.startswith(("http://", "https://")):
            raise ValueError(f"cta: la liga tiene que ser http(s), no {href!r}")
        text = label or labels.get(kind) or LABELS["es"]["post"]
    return f'<a class="qcta" href="{esc(href)}">{esc(text)}{_arrow()}</a>'


# --- logos: the same optical size, and the co-branding lockup -----------------------------------

def svg_aspect(path):
    with open(path, encoding="utf-8") as fh:
        head = fh.read(2000)
    m = re.search(r'viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)', head)
    if not m:
        m = re.search(r'width="([\d.]+)[^"]*"\s+height="([\d.]+)', head)
    if not m:
        raise ValueError(f"{path}: sin viewBox ni width/height")
    return float(m.group(1)) / float(m.group(2))


def ink_aspect(path):
    """Width / height of what a logo actually inks: an SVG by its viewBox (trim it to its ink first),
    a PNG by the bounding box of its opaque or non-white pixels."""
    if path.lower().endswith(".svg"):
        return svg_aspect(path)
    from PIL import Image, ImageChops
    im = Image.open(path).convert("RGBA")
    box = im.getchannel("A").point(lambda a: 255 if a > 16 else 0).getbbox()
    if box is None or box == (0, 0) + im.size:
        rgb = im.convert("RGB")
        diff = ImageChops.difference(rgb, Image.new("RGB", rgb.size, (255, 255, 255))).convert("L")
        box = diff.point(lambda v: 255 if v > 16 else 0).getbbox() or (0, 0) + im.size
    w, h = box[2] - box[0], box[3] - box[1]
    return w / max(1, h)


NOISIA_ASPECT = svg_aspect(os.path.join(KIT, "assets", "logo_norm.svg"))
NOISIA_HEIGHT = 26.0   # deck.css, .slide-header img.logo


def logo_height(aspect, ref_height=NOISIA_HEIGHT, ref_aspect=NOISIA_ASPECT, cap=(0.6, 1.6)):
    """The height that gives a logo of this aspect the same ink area as the reference logo.

    Ink area is height² × aspect, so equal area means height ∝ 1/√aspect:
        h = ref_height × √(ref_aspect / aspect), clamped to [cap0, cap1] × ref_height.
    The clamp keeps a very wide wordmark legible and a square mark from towering over the header."""
    if aspect <= 0:
        raise ValueError("logo_height: el aspecto tiene que ser positivo")
    h = ref_height * math.sqrt(ref_aspect / aspect)
    return round(min(max(h, cap[0] * ref_height), cap[1] * ref_height), 1)


def homelink(index_id=None, logo="logo_norm.svg"):
    """The header logo; with an index, it links there (LAYOUTS.md, PDF navigation)."""
    img = f'<img class="logo" src="{esc(logo)}" alt="Noisia">'
    return f'<a class="homelink" href="#{esc(index_id)}">{img}</a>' if index_id else img


def lockup(partner_src, partner_aspect, partner_name="Partner", index_id=None, logo="logo_norm.svg",
           ref_height=NOISIA_HEIGHT):
    """The co-branding lockup of the header: Partner × noisia, equal ink area (CANON.md §5.8).
    On a `.slide.dark` the engine turns both logos white."""
    h = logo_height(partner_aspect, ref_height)
    inner = (f'<span class="lockup"><img class="logo-partner" src="{esc(partner_src)}" alt="{esc(partner_name)}" '
             f'style="height:{h:g}px"><span class="lockup-x">×</span>'
             f'<img class="logo" src="{esc(logo)}" alt="Noisia"></span>')
    return f'<a class="homelink" href="#{esc(index_id)}">{inner}</a>' if index_id else inner


def footer_brand(partner=None):
    """The brand line of the footer: `Partner × noisia` in a co-branding, the Noisia line otherwise."""
    return f"{esc(partner)} × noisia" if partner else "noisia · social intelligence architects"


# --- one icon and one colour per term ------------------------------------------------------------

class TermMap:
    """One icon and one colour per recurring term (a moment, a cause, a source), the same on every
    slide of the deck. Declare the terms once, or let the first use assign them; save the map next
    to the deck's data so the next build keeps it.

        tm = TermMap.load("work/terms.json")          # or TermMap()
        tm.add("precio", icon="coins", family="neg")  # family: pos (teal), neg (coral), None
        tm.chip("precio")    # <span class="term" style="--c:#e2543c"><svg class="ic">…</svg>precio</span>
        tm.save("work/terms.json")
    """
    FAMILIES = {
        "pos": ["#008a8a", "#008f66", "#0d5c63", "#2f9e9e"],
        "neg": ["#e2543c", "#c98a12", "#b8432d", "#a8501f"],
        None: ["#008a8a", "#e2543c", "#c98a12", "#008f66", "#2a2b2f", "#0d5c63", "#b8432d", "#8a6410"],
    }
    ICONS = ["spark", "chat-lines", "coins", "clock", "delivery-truck", "shield-check", "heart", "star",
             "warning-triangle", "map-pin", "group", "megaphone", "eye", "thumbs-up", "thumbs-down", "wallet"]

    def __init__(self, terms=None):
        self.terms = {}
        for term, spec in (terms or {}).items():
            self.add(term, **spec)

    def _norm(self, term):
        return " ".join(str(term).lower().split())

    def add(self, term, icon=None, color=None, family=None, label=None):
        key = self._norm(term)
        if key in self.terms:
            raise ValueError(f"TermMap: {term!r} ya tiene ícono y color")
        if icon and not icon_inner(icon):
            raise KeyError(f"TermMap: el ícono {icon!r} no está en assets/icons.json")
        used = {(t["icon"], t["color"]) for t in self.terms.values()}
        colors = self.FAMILIES.get(family, self.FAMILIES[None])
        n_fam = sum(1 for t in self.terms.values() if t.get("family") == family)
        color = color or colors[n_fam % len(colors)]
        if not icon:
            free = [i for i in self.ICONS if (i, color) not in used and all(t["icon"] != i for t in self.terms.values())]
            icon = (free or self.ICONS)[0]
        if (icon, color) in used:
            raise ValueError(f"TermMap: {term!r} repetiría el ícono y el color de otro término")
        self.terms[key] = {"icon": icon, "color": color, "family": family, "label": label or str(term)}
        return self.terms[key]

    def get(self, term):
        key = self._norm(term)
        return self.terms[key] if key in self.terms else self.add(term)

    def color(self, term):
        return self.get(term)["color"]

    def icon(self, term, cls="ic"):
        t = self.get(term)
        return icon(t["icon"], cls, t["color"])

    def chip(self, term, label=None):
        t = self.get(term)
        return (f'<span class="term" style="--c:{t["color"]}">{icon(t["icon"])}'
                f'<span>{esc(label or t["label"])}</span></span>')

    def to_dict(self):
        return {k: dict(v) for k, v in self.terms.items()}

    def save(self, path):
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(self.to_dict(), fh, ensure_ascii=False, indent=1)

    @classmethod
    def load(cls, path):
        tm = cls()
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                for k, v in json.load(fh).items():
                    tm.terms[k] = v
        return tm


# --- the journey (.jm) ----------------------------------------------------------------------------

def nice_ticks(lo, hi, n=4):
    """Round axis ticks that cover [lo, hi] (and zero, when the data crosses it)."""
    if hi == lo:
        hi, lo = hi + 1, lo - 1
    raw = (hi - lo) / n
    mag = 10 ** math.floor(math.log10(raw))
    step = next(m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw)
    a, b = math.floor(lo / step) * step, math.ceil(hi / step) * step
    out, v = [], a
    while v <= b + step / 1000:
        out.append(round(v, 6))
        v += step
    return out


def signed(v, unit=""):
    """+15, −50 (true minus), 0; with a unit after the figure."""
    r = round(v)
    s = "+" if r > 0 else ("−" if r < 0 else "")
    return f"{s}{abs(r)}{unit}"


def _wrap(text, width):
    words, lines, cur = str(text).split(), [], ""
    for w in words:
        if cur and len(cur) + 1 + len(w) > width:
            lines.append(cur)
            cur = w
        else:
            cur = f"{cur} {w}".strip()
    if cur:
        lines.append(cur)
    return lines


def _curve(pts):
    d = f"M {pts[0][0]:.1f},{pts[0][1]:.1f}"
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        mx = (x0 + x1) / 2
        d += f" C {mx:.1f},{y0:.1f} {mx:.1f},{y1:.1f} {x1:.1f},{y1:.1f}"
    return d


def _stage_state(stages):
    """Per stage: 'dir' (small base), 'low' (the lowest firm point), 'pos', 'neg'."""
    firm = [i for i, s in enumerate(stages) if not s.get("directional")]
    low = min(firm, key=lambda i: stages[i]["value"]) if firm else None
    out = []
    for i, s in enumerate(stages):
        if s.get("directional"):
            out.append("dir")
        elif i == low and s["value"] < 0:
            out.append("low")
        else:
            out.append("pos" if s["value"] >= 0 else "neg")
    return out


def _points(stages, states, x, y, r_out=19, r_in=12, fs=24, fmt=signed, highlight=None):
    g = []
    for i, (s, st) in enumerate(zip(stages, states)):
        cx, cy = x(i), y(s["value"])
        ring = i == highlight
        if st == "dir":
            g.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r_out - 3}" fill="#fff" stroke="{AXIS}" stroke-width="2.5" stroke-dasharray="4 4"/>'
                     f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r_in - 4}" fill="{AXIS}"/>')
            col = GREY
        elif st == "low":
            g.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r_out + 2}" fill="#fff" stroke="{CORAL}" stroke-width="2.5"/>'
                     f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r_in - 1}" fill="{CORAL}"/>'
                     f'<text x="{cx:.1f}" y="{cy + 6:.1f}" text-anchor="middle" font-size="{fs - 5}" font-weight="700" fill="#fff">!</text>')
            col = NEG_TEXT
        else:
            fill = TEAL if st == "pos" else CORAL_SOFT_POINT
            stroke = f' stroke="{TEAL if st == "pos" else CORAL}" stroke-width="2.5"' if ring else ""
            g.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r_out + (3 if ring else 0)}" fill="#fff"{stroke}/>'
                     f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="{r_in}" fill="{fill}"/>')
            col = TEAL if st == "pos" else NEG_TEXT
        # the value on its point, with a white halo so it reads over the curve and the grid
        g.append(f'<text x="{cx + r_out + 5:.1f}" y="{cy - r_out + 1:.1f}" font-size="{fs}" font-weight="800" fill="{col}" '
                 f'stroke="#fff" stroke-width="7" stroke-linejoin="round" paint-order="stroke">{esc(fmt(s["value"]))}</text>')
    return g


def journey(stages, width=1700, height=440, pad_left=70, unit="", fmt=None, quote_chars=30,
            quote_lines=3, share_label="", directional_label="base chica, direccional", line=CORAL, uid="jm"):
    """The full-width journey (LAYOUTS.md, journey): the `.jm` curve and the `.jmlab` cells under it.

    stages: [{"name", "value", "share", "desc", "quote"?, "directional"?}], in order. `value` is the
    curve (net sentiment, an index); `share` is the stage's share of the conversation, as text ("18%"),
    never a count of mentions. `quote` is a short literal mention shown above the stage; it has to fit
    `quote_lines` lines of `quote_chars` characters, never cut. Returns the HTML of both blocks."""
    if not stages:
        raise ValueError("journey: sin etapas")
    fmt = fmt or (lambda v: signed(v, unit))
    n = len(stages)
    has_q = any(s.get("quote") for s in stages)
    top = 26 + (quote_lines * 18 + 34 if has_q else 0)
    bottom = height - 18
    vals = [s["value"] for s in stages]
    ticks = nice_ticks(min(vals + [0]), max(vals + [0]))
    lo, hi = ticks[0], ticks[-1]
    step = (width - pad_left) / n
    x = lambda i: pad_left + (i + 0.5) * step
    y = lambda v: top + (hi - v) / (hi - lo) * (bottom - top)
    states = _stage_state(stages)
    g = [f'<defs><linearGradient id="{uid}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="{line}" stop-opacity="0.02"/>'
         f'<stop offset="100%" stop-color="{line}" stop-opacity="0.18"/></linearGradient></defs>']
    for i in range(n):
        g.append(f'<line x1="{x(i):.1f}" y1="{top}" x2="{x(i):.1f}" y2="{bottom}" stroke="#f3f3f3" stroke-width="1"/>')
    for t in ticks:
        dash = ' stroke-dasharray="6 6"' if t == 0 else ""
        g.append(f'<line x1="{pad_left - 1}" y1="{y(t):.1f}" x2="{width}" y2="{y(t):.1f}" stroke="{"#cfcfcf" if t == 0 else GRID}" stroke-width="1"{dash}/>'
                 f'<text x="{pad_left - 9}" y="{y(t) + 5:.1f}" font-size="15" fill="{AXIS}" text-anchor="end" font-weight="700">{esc(fmt(t))}</text>')
    pts = [(x(i), y(v)) for i, v in enumerate(vals)]
    base = y(min(max(0, lo), hi))
    d = _curve(pts)
    g.append(f'<path d="{d} L {pts[-1][0]:.1f},{base:.1f} L {pts[0][0]:.1f},{base:.1f} Z" fill="url(#{uid}a)"/>')
    g.append(f'<path d="{d}" fill="none" stroke="{line}" stroke-width="3.2" stroke-linecap="round"/>')
    for i, s in enumerate(stages):
        q = s.get("quote")
        if not q:
            continue
        lines = _wrap(f"“{q}”", quote_chars)
        if len(lines) > quote_lines:
            raise ValueError(f"journey: la mención de «{s['name']}» no cabe en {quote_lines} líneas; elige una más corta, nunca se corta")
        ty = 18
        spans = "".join(f'<tspan x="{x(i):.1f}" dy="{0 if k == 0 else 18}">{esc(t)}</tspan>' for k, t in enumerate(lines))
        g.append(f'<line x1="{x(i):.1f}" y1="{ty + 18 * len(lines) + 2:.1f}" x2="{x(i):.1f}" y2="{y(s["value"]) - 26:.1f}" '
                 f'stroke="#c9ced6" stroke-width="1.2" stroke-dasharray="3 4"/>')
        g.append(f'<text x="{x(i):.1f}" y="{ty}" text-anchor="middle" font-size="14.5" font-style="italic" fill="#3a3f4a">{spans}</text>')
    g += _points(stages, states, x, y, fmt=fmt)
    svg = f'<svg viewBox="0 0 {width} {height}" role="img">{"".join(g)}</svg>'
    cells = []
    for s, st in zip(stages, states):
        col = {"pos": "var(--teal)", "neg": "var(--coral)", "low": "var(--coral)", "dir": "var(--fg-secondary)"}[st]
        share = f'{esc(s["share"])}' + (f' <span>{esc(share_label)}</span>' if share_label else "") if s.get("share") else ""
        extra = f'<div class="dt jmn">{esc(directional_label)}</div>' if st == "dir" else ""
        cells.append(f'<div class="jmcell"><div class="ph">{esc(s["name"])}</div><div class="sc" style="color:{col}">{share}</div>'
                     f'<div class="dt">{esc(s.get("desc", ""))}</div>{extra}</div>')
    cols = f"{pad_left / width * 100:.2f}% repeat({n}, minmax(0,1fr))"
    return (f'<div class="jm">{svg}</div>'
            f'<div class="jmlab" style="grid-template-columns:{cols};"><div></div>{"".join(cells)}</div>')


def journey_mini(stages, highlight=None, width=1200, height=300, pad_left=48, unit="", fmt=None,
                 name_chars=16, uid="jmm"):
    """The journey at dashboard size, for the chapter's `.cslot`: the same curve and values, the stage
    names under the axis, and the chapter's stage (`highlight`, its index) on a teal-soft band.
    Size width/height to the slot (CHARTS.md §12)."""
    fmt = fmt or (lambda v: signed(v, unit))
    n = len(stages)
    top, names_h = 34, 40
    bottom = height - names_h
    vals = [s["value"] for s in stages]
    ticks = nice_ticks(min(vals + [0]), max(vals + [0]), 3)
    lo, hi = ticks[0], ticks[-1]
    step = (width - pad_left) / n
    x = lambda i: pad_left + (i + 0.5) * step
    y = lambda v: top + (hi - v) / (hi - lo) * (bottom - top)
    states = _stage_state(stages)
    g = [f'<defs><linearGradient id="{uid}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="{CORAL}" stop-opacity="0.02"/>'
         f'<stop offset="100%" stop-color="{CORAL}" stop-opacity="0.18"/></linearGradient></defs>']
    if highlight is not None:
        g.append(f'<rect x="{pad_left + highlight * step + 6:.1f}" y="6" width="{step - 12:.1f}" height="{height - 10}" rx="14" fill="{TEAL_SOFT}"/>')
    for t in ticks:
        dash = ' stroke-dasharray="6 6"' if t == 0 else ""
        g.append(f'<line x1="{pad_left - 1}" y1="{y(t):.1f}" x2="{width}" y2="{y(t):.1f}" stroke="{"#cfcfcf" if t == 0 else GRID}" stroke-width="1"{dash}/>'
                 f'<text x="{pad_left - 8}" y="{y(t) + 5:.1f}" font-size="15" fill="{AXIS}" text-anchor="end" font-weight="700">{esc(fmt(t))}</text>')
    pts = [(x(i), y(v)) for i, v in enumerate(vals)]
    base = y(min(max(0, lo), hi))
    d = _curve(pts)
    g.append(f'<path d="{d} L {pts[-1][0]:.1f},{base:.1f} L {pts[0][0]:.1f},{base:.1f} Z" fill="url(#{uid}a)"/>')
    g.append(f'<path d="{d}" fill="none" stroke="{CORAL}" stroke-width="3.2" stroke-linecap="round"/>')
    g += _points(stages, states, x, y, r_out=15, r_in=9, fs=21, fmt=fmt, highlight=highlight)
    for i, s in enumerate(stages):
        name = _wrap(s["name"], name_chars)[:2]
        weight = "800" if i == highlight else "600"
        col = INK if i == highlight else GREY
        spans = "".join(f'<tspan x="{x(i):.1f}" dy="{0 if k == 0 else 16}">{esc(t)}</tspan>' for k, t in enumerate(name))
        g.append(f'<text x="{x(i):.1f}" y="{height - names_h + 22 - (8 if len(name) > 1 else 0)}" text-anchor="middle" font-size="15" '
                 f'font-weight="{weight}" fill="{col}">{spans}</text>')
    return f'<svg viewBox="0 0 {width} {height}" preserveAspectRatio="xMidYMid meet" role="img">{"".join(g)}</svg>'


# --- small charts ----------------------------------------------------------------------------------

def mini_bars(rows, color=TEAL, width=380, height=150, fmt=lambda v: f"{round(v)}%", label_w=118, hi=None):
    """Horizontal bars in one colour (a brand's, CHARTS.md §11): [(label, value)], flat, rounded end,
    the value after the bar. For the brand cards; size it to the card."""
    if not rows:
        raise ValueError("mini_bars: sin filas")
    hi = hi or max(v for _, v in rows) or 1
    rh = height / len(rows)
    bh = min(18, rh * 0.56)
    room = width - label_w - 52
    g = []
    for i, (label, v) in enumerate(rows):
        cy = rh * i + rh / 2
        w = max(2, room * v / hi)
        g.append(f'<text x="{label_w - 10}" y="{cy + 5:.1f}" text-anchor="end" font-size="14" font-weight="600" fill="{GREY}">{esc(label)}</text>'
                 f'<path d="M {label_w},{cy - bh / 2:.1f} h {w - bh / 2:.1f} a {bh / 2:.1f},{bh / 2:.1f} 0 0 1 0,{bh:.1f} h {-(w - bh / 2):.1f} Z" fill="{esc(color)}"/>'
                 f'<text x="{label_w + w + 8:.1f}" y="{cy + 5:.1f}" font-size="15" font-weight="800" fill="{INK}">{esc(fmt(v))}</text>')
    return f'<svg viewBox="0 0 {width} {height}" role="img">{"".join(g)}</svg>'


# --- Mexico by state --------------------------------------------------------------------------------

MX_STATES = os.path.join(KIT, "assets", "geo", "mx-states.json")
SEQ_TEAL = ["#e6f7f7", "#b3e3e3", "#66c2c2", "#1f9d9d", "#007474"]


def mx_map(values, palette=SEQ_TEAL, empty="#f4f4f4", fmt=lambda v: f"{v:g}", labels=(), bins=None):
    """Mexico by state from Natural Earth admin-1 (public domain): a sequential choropleth.

    values: {state name: number}; names as in assets/geo/mx-states.json ("Ciudad de México", "Estado de
    México", ...). A state with no value stays `empty` (no data is not zero). `bins` are the upper limits
    of each colour; by default, equal steps up to the maximum. `labels` names the states that get their
    figure printed on the map. Unknown names raise, so a typo never paints a state grey."""
    with open(MX_STATES, encoding="utf-8") as fh:
        geo = json.load(fh)
    states = geo["estados"]
    unknown = sorted(set(values) - set(states))
    if unknown:
        raise KeyError(f"mx_map: estados que no están en el mapa: {', '.join(unknown)}")
    w, h = geo["viewBox"]
    vs = [v for v in values.values() if v is not None]
    hi = max(vs) if vs else 1
    bins = bins or [hi * (k + 1) / len(palette) for k in range(len(palette))]

    def col(v):
        if v is None:
            return empty
        for b, c in zip(bins, palette):
            if v <= b + 1e-9:
                return c
        return palette[-1]

    g = []
    for name, st in sorted(states.items()):
        v = values.get(name)
        g.append(f'<path d="{st["d"]}" fill="{col(v)}" stroke="#fff" stroke-width="1.2"><title>{esc(name)}</title></path>')
    for name in labels:
        if name in states and values.get(name) is not None:
            cx, cy = states[name]["c"]
            g.append(f'<text x="{cx}" y="{cy + 5}" text-anchor="middle" font-size="15" font-weight="800" fill="{INK}" '
                     f'stroke="#fff" stroke-width="5" stroke-linejoin="round" paint-order="stroke">{esc(fmt(values[name]))}</text>')
    return f'<svg viewBox="0 0 {w} {h}" role="img">{"".join(g)}</svg>'
