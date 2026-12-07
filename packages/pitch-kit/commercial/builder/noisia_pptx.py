"""
noisia_pptx.py — the commercial slide library, drawn natively in python-pptx.

Every slide is real PowerPoint: text boxes, rounded rectangles and PNG icons, in Google Sans,
on a 1920x1080 grid. Nothing is a screenshot, so a deck opens in Google Slides and every word,
card and logo can be edited, moved or replaced.

Coordinates are written in canvas pixels (the same 1920x1080 the HTML engine uses) and
converted here: 1px = 6350 EMU, and a CSS px is half a point at this size.

The visual recipe is COMMERCIAL.md §1 and §6: white canvas, the linear bloom on covers and
closings and one fragment of it per content slide, cards in #fafafa with a 1px #eeeeee border
and 16px radius, real icons, plain descriptive titles or none, no eyebrows (eyebrow() is kept
as a no-op so old specs still build), no shadows, no side-tab borders, no gradients on values.
"""
import math, os, re, uuid
from pptx import Presentation
from pptx.util import Emu, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.oxml.ns import qn
from lxml import etree

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.normpath(os.path.join(HERE, "..", "assets"))
FONT = os.environ.get("NOISIA_FONT", "Google Sans")

# Tokens (engine/noisia-tokens.css + deck-components.css)
INK = "0a0a0a"; FG = "2b2b2b"; FG2 = "6d6d6d"; EDGE = "8f8f8f"
TEAL = "008a8a"; TEAL_SOFT = "e6f7f7"; CORAL = "e2543c"; CORAL_SOFT = "fdece8"
SURFACE = "fafafa"; BORDER = "eeeeee"; BORDER2 = "e6e6e6"; WHITE = "ffffff"
CYAN = "00eeee"; DARK = "061218"; POS = "008f66"; POS_SOFT = "eaf8f2"
SKELETON = "e9e9e9"; SKELETON_SOFT = "f1f1f1"   # wireframe bars that stand for text

W, H = 1920, 1080
# CANON.md §5.2: the brand line goes where the slide has no data reference, which in a commercial
# deck is almost every slide. A slide that shows a figure with a source gives `"source"` and
# its footer becomes that note instead.
BRAND_LINE = "noisia · social intelligence architects"
PADX, TOP = 110, 90
TITLE_Y = 160
CONTENT_W = W - 2 * PADX


def px(v):
    return Emu(int(round(v * 6350)))


def rgb(h):
    return RGBColor.from_string(h)


# ---------------------------------------------------------------- text fitting
CHAR_EM = 0.52   # average advance of Google Sans, mixed-case Latin text


_MEASURE = None


def _measurer():
    """Real advance widths when Google Sans (or Product Sans) is installed or bundled; the
    average-width estimate otherwise. Measuring is what keeps titles from leaving holes."""
    global _MEASURE
    if _MEASURE is None:
        try:
            from preview import find_fonts, Fonts
            import contextlib, io as _io
            with contextlib.redirect_stdout(_io.StringIO()):
                reg, bold = find_fonts()
            _MEASURE = Fonts(reg, bold) if ("oogle" in reg or "roduct" in reg) else False
        except BaseException:
            _MEASURE = False
    return _MEASURE


def _lines(text, w, size, bold=False):
    m = _measurer()
    n = 0
    for para in str(text).split("\n"):
        words = para.split()
        if m:
            f = m.get(size, bold)
            sp, cur = f.getlength(" "), 0.0
            for wd in words:
                L = f.getlength(wd)
                if cur and cur + sp + L > w:
                    n += 1; cur = L
                else:
                    cur = cur + (sp if cur else 0) + L
            n += 1
            continue
        cpl = max(1, int(w / (size * CHAR_EM)))
        cur = 0
        for wd in words:
            L = len(wd) + (1 if cur else 0)
            if cur + L > cpl:
                n += 1; cur = len(wd)
            else:
                cur += L
        n += 1
    return n


def fit(text, w, h, size, lh=1.3, min_ratio=0.8):
    """Shrink the size until the estimate fits the box. Returns (size, overflow?)."""
    s = size
    while s >= size * min_ratio:
        if _lines(text, w, s) * s * lh <= h:
            return s, False
        s -= 1
    return s, True


_SPRITES = {}
_BGLUM = {}


def bg_luminance(path, box):
    """Mean luminance (0..255) of a background image under a slide-pixel box."""
    from PIL import Image
    if path not in _BGLUM:
        _BGLUM[path] = Image.open(path).convert("L").resize((W // 4, H // 4))
    im = _BGLUM[path]
    x0, y0, x1, y1 = [int(v / 4) for v in box]
    crop = im.crop((max(0, x0), max(0, y0), max(x0 + 1, x1), max(y0 + 1, y1)))
    px_ = list(crop.getdata())
    return sum(px_) / max(1, len(px_))


def sprite_cell(folder, sheet, name):
    """Icons and brand marks live in one sprite per colour (the claude.ai skill accepts at most
    200 files). Returns the cell as an in-memory PNG; identical cells share one image part."""
    import io, json
    from PIL import Image
    key = (folder, sheet)
    if key not in _SPRITES:
        idx = json.load(open(os.path.join(ASSETS, folder, "index.json")))
        _SPRITES[key] = (Image.open(os.path.join(ASSETS, folder, sheet)).convert("RGBA"), idx)
    im, idx = _SPRITES[key]
    if name not in idx["names"]:
        return None
    i, c, n = idx["names"].index(name), idx["cell"], idx["cols"]
    r, k = divmod(i, n)
    buf = io.BytesIO()
    im.crop((k * c, r * c, (k + 1) * c, (r + 1) * c)).save(buf, "PNG")
    buf.seek(0)
    return buf


class Deck:
    def __init__(self, lang="es", mode="send", header_right="noisia.ai", portrait=False, variant=1):
        self.lang, self.mode, self.header_right = lang, mode, header_right
        self.variant = variant   # which cover/closing pair of the bloom family (1..6)
        self.prs = Presentation()
        if portrait:   # A4 one-pager
            self.prs.slide_width, self.prs.slide_height = Emu(7560310), Emu(10692130)
        else:
            self.prs.slide_width, self.prs.slide_height = px(W), px(H)
        self._theme_font()
        self.warnings = []
        self.n = 0
        self._bg_cycle = 0
        self.current = None   # the spec of the slide being drawn (render() sets it)

    # ------------------------------------------------------------ plumbing
    def _theme_font(self):
        """New text boxes typed in Google Slides default to the brand font too."""
        from pptx.opc.constants import RELATIONSHIP_TYPE as RT
        theme = self.prs.slide_master.part.part_related_by(RT.THEME)
        xml = theme.blob.decode("utf-8")
        xml = re.sub(r'(<a:(?:major|minor)Font>\s*<a:latin typeface=")[^"]*', r"\g<1>" + FONT, xml)
        theme._blob = xml.encode("utf-8")

    def new(self, bg=None, notes=""):
        s = self.prs.slides.add_slide(self.prs.slide_layouts[6])
        self.n += 1
        s._noisia_bg = None
        if bg:
            self.background(s, bg)
        s._noisia_notes = [notes] if notes else []
        return s

    def background(self, s, name):
        path = os.path.join(ASSETS, "shapes", name)
        if not os.path.exists(path):
            path = os.path.join(ASSETS, "bg", name)
        s._noisia_bg = path
        _, rid = s.part.get_or_add_image_part(path)
        bg = etree.fromstring(
            '<p:bg xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f'<p:bgPr><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="{rid}"/><a:srcRect/>'
            '<a:stretch><a:fillRect/></a:stretch></a:blipFill><a:effectLst/></p:bgPr></p:bg>')
        s.shapes._spTree.getparent().insert(0, bg)

    # frag-1 and frag-4 enter from the right edge, 2 and 5 from the bottom, 3 and 6 from the left
    FRAG_EDGE = {1: "right", 4: "right", 2: "bottom", 5: "bottom", 3: "left", 6: "left"}
    # Slide types with text straight on the canvas, no card under it, up to the right edge: the
    # grain of a fragment entering from there sat under that text and made it hard to read
    # (price tables, the decisions of `understood`, the last node of a flow).
    TEXT_TO_RIGHT = {"questions", "understood", "year_plan", "catalog", "factor_pricing", "investment",
                     "coverage", "flow", "screens", "spectrum"}
    # The line some types write under their content, on the canvas: it sits on the fragments that
    # enter from the bottom, so a slide that carries one skips them.
    FOOT_LINE = {"investment": "terms", "formats": "foot", "catalog": "foot", "coverage": "foot",
                 "build_vs_buy": "foot", "portfolio": "punchline"}

    def content_bg(self, d=None, avoid_right=False):
        """A faint fragment of the bloom, in a different corner on every slide, skipping the
        edges where the slide type has bare text (TEXT_TO_RIGHT, FOOT_LINE). A slide spec can
        fix its own with `"bg": "frag-3.jpg"`."""
        d = d or {}
        if d.get("bg"):
            return d["bg"]
        avoid = set()
        if avoid_right or d.get("type") in self.TEXT_TO_RIGHT:
            avoid.add("right")
        if d.get(self.FOOT_LINE.get(d.get("type"), "")):
            avoid.add("bottom")
        self._bg_cycle = self._bg_cycle % 6 + 1
        while self.FRAG_EDGE[self._bg_cycle] in avoid:
            self._bg_cycle = self._bg_cycle % 6 + 1
        return f"frag-{self._bg_cycle}.jpg"

    def note(self, s, text):
        if text:
            s._noisia_notes.append(text)

    def finish_notes(self):
        for s in self.prs.slides:
            notes = [n for n in getattr(s, "_noisia_notes", []) if n]
            if notes:
                s.notes_slide.notes_text_frame.text = "\n\n".join(notes)

    def explain(self, s, text):
        """Send version: the sentence that makes the slide readable without a presenter.
        Present version: the same sentence goes to the speaker notes."""
        if not text:
            return None
        if self.mode == "send":
            return text
        self.note(s, text)
        return None

    def detail(self, s, text):
        if not text:
            return None
        if self.mode == "send":
            return text
        self.note(s, "· " + text)
        return None

    # ------------------------------------------------------------ primitives
    def text(self, s, x, y, w, h, content, size=30, color=FG, bold=False, align="l",
             anchor="t", lh=1.3, accent=TEAL, fit_box=True, name=None, italic=False):
        """`**word**` marks the accent run. Returns the shape."""
        content = "" if content is None else str(content)
        if fit_box and content:
            size2, over = fit(re.sub(r"\*\*", "", content), w, h, size, lh)
            if over:
                self.warnings.append(f"slide {self.n}: el texto no cabe ({content[:50]}…)")
            size = size2
        tb = s.shapes.add_textbox(px(x), px(y), px(w), px(h))
        if name:
            tb.name = name
        tf = tb.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        tf.vertical_anchor = {"t": MSO_ANCHOR.TOP, "m": MSO_ANCHOR.MIDDLE, "b": MSO_ANCHOR.BOTTOM}[anchor]
        for i, para in enumerate(content.split("\n")):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.alignment = {"l": PP_ALIGN.LEFT, "c": PP_ALIGN.CENTER, "r": PP_ALIGN.RIGHT}[align]
            p.line_spacing = round(lh / 1.2, 3)   # CSS line-height to PowerPoint 'multiple'
            parts = re.split(r"(\*\*[^*]+\*\*)", para)
            for part in parts:
                if not part:
                    continue
                r = p.add_run()
                is_acc = part.startswith("**")
                r.text = part[2:-2] if is_acc else part
                f = r.font
                f.name = FONT
                f.size = Pt(size * 0.5)
                f.bold = bold
                f.italic = italic
                f.color.rgb = rgb(accent if is_acc else color)
        return tb

    def box(self, s, x, y, w, h, fill=SURFACE, line=BORDER, radius=16, line_w=1, shape="round"):
        kind = MSO_SHAPE.ROUNDED_RECTANGLE if shape == "round" else (
            MSO_SHAPE.OVAL if shape == "oval" else MSO_SHAPE.RECTANGLE)
        sh = s.shapes.add_shape(kind, px(x), px(y), px(w), px(h))
        if shape == "round":
            sh.adjustments[0] = min(0.5, radius / max(1, min(w, h)))
        if fill:
            sh.fill.solid(); sh.fill.fore_color.rgb = rgb(fill)
        else:
            sh.fill.background()
        if line:
            sh.line.color.rgb = rgb(line); sh.line.width = Pt(line_w * 0.75)
        else:
            sh.line.fill.background()
        sh.shadow.inherit = False
        sh.text_frame.text = ""
        return sh

    def rule(self, s, x, y, w, color=BORDER, weight=1):
        ln = s.shapes.add_connector(1, px(x), px(y), px(x + w), px(y))
        ln.line.color.rgb = rgb(color); ln.line.width = Pt(weight * 0.75)
        return ln

    def image(self, s, path, x, y, w=None, h=None, name=None):
        """`path` is a file path or an in-memory PNG (a sprite cell)."""
        pic = s.shapes.add_picture(path, px(x), px(y), px(w) if w else None, px(h) if h else None)
        if name:
            pic.name = name
        return pic

    def image_contain(self, s, path, x, y, w, h, name=None):
        """Fit a picture inside w x h without distorting it, centred. A very horizontal logo
        placed by height alone ran out of its box on a cover."""
        from PIL import Image
        with Image.open(path) as im:
            iw, ih = im.size
        k = min(w / iw, h / ih)
        dw, dh = iw * k, ih * k
        return self.image(s, path, x + (w - dw) / 2, y + (h - dh) / 2, w=dw, h=dh, name=name)

    def icon(self, s, name, x, y, size=28, tone="teal"):
        im = sprite_cell("icons", f"sprite-{tone}.png", name)
        if im is None:
            self.warnings.append(f"slide {self.n}: ícono '{name}' no existe, usé 'sparks'")
            im = sprite_cell("icons", f"sprite-{tone}.png", "sparks")
        # the cell carries 8px of padding per 128px, so the glyph lands at `size`
        pad = size * 8 / 112
        return self.image(s, im, x - pad, y - pad, w=size + 2 * pad, h=size + 2 * pad)

    def icobox(self, s, name, x, y, size=56, tone="teal", fill=TEAL_SOFT):
        self.box(s, x, y, size, size, fill=fill, line=None, radius=size * 0.28)
        g = size * 0.5
        self.icon(s, name, x + (size - g) / 2, y + (size - g) / 2, g, tone)

    def brand_chip(self, s, slug, x, y, size=44):
        import json
        colors = json.load(open(os.path.join(ASSETS, "brands", "colors.json")))
        p = sprite_cell("brands", "sprite-white.png", slug)
        if slug not in colors or p is None:
            self.warnings.append(f"slide {self.n}: marca '{slug}' no está en el set")
            return
        self.box(s, x, y, size, size, fill=colors[slug].lstrip("#"), line=None, radius=size * 0.26)
        g = size * 0.56
        pad = g * 8 / 112
        self.image(s, p, x + (size - g) / 2 - pad, y + (size - g) / 2 - pad, w=g + 2 * pad, h=g + 2 * pad)

    def pill(self, s, x, y, label, fill=TEAL_SOFT, color=TEAL, size=21, padx=22, h=None, bold=True):
        h = h or size * 2.1
        w = len(label) * size * 0.56 + 2 * padx
        self.box(s, x, y, w, h, fill=fill, line=None, radius=h / 2)
        self.text(s, x, y, w, h, label, size, color, bold=bold, align="c", anchor="m", fit_box=False)
        return w

    def slide_number(self, s, x, y, w, h, dark=False, color=None):
        tb = s.shapes.add_textbox(px(x), px(y), px(w), px(h))
        tf = tb.text_frame
        tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
        p = tf.paragraphs[0]
        p.alignment = PP_ALIGN.RIGHT
        fld = etree.SubElement(p._p, qn("a:fld"))
        fld.set("id", "{" + str(uuid.uuid4()).upper() + "}")
        fld.set("type", "slidenum")
        rpr = etree.SubElement(fld, qn("a:rPr"))
        rpr.set("lang", "es-MX"); rpr.set("sz", "775"); rpr.set("b", "1")
        fill = etree.SubElement(rpr, qn("a:solidFill"))
        etree.SubElement(fill, qn("a:srgbClr")).set("val", "ffffff" if dark else (color or FG))
        latin = etree.SubElement(rpr, qn("a:latin")); latin.set("typeface", FONT)
        t = etree.SubElement(fld, qn("a:t")); t.text = str(self.n)

    def chrome(self, s, dark=False, header_right=None, footer=True):
        """Header (logo + right label) and footer (tagline + live slide number)."""
        logo = "noisia-white.png" if dark else "noisia.png"
        self.image(s, os.path.join(ASSETS, "logo", logo), PADX, 62, h=30, name="Logo Noisia")
        edge = "c9d3d6" if dark else EDGE
        bg = getattr(s, "_noisia_bg", None)

        def edge_for(box):
            """Edge text follows what is under it: the usual grey on white, ink on a mid tone of
            the bloom, white on its dark core."""
            if dark:
                return "c9d3d6", True
            if bg is None:
                return EDGE, False
            lum = bg_luminance(bg, box)
            if lum >= 215:
                return EDGE, False
            return ("2b2b2b", False) if lum >= 135 else ("ffffff", True)

        hr = self.header_right if header_right is None else header_right
        if hr:
            col, _ = edge_for((W - PADX - 160, 60, W - PADX, 96))
            self.text(s, W - PADX - 600, 66, 600, 24, hr, 15.5, col, align="r", fit_box=False)
        if footer:
            src = (self.current or {}).get("source")
            line = src or BRAND_LINE
            col, _ = edge_for((PADX, H - 72, PADX + (900 if src else 380), H - 40))
            fw = W - 2 * PADX - 240
            if src and _lines(src, fw, 15.5) > 1:
                self.warnings.append(f"slide {self.n}: la fuente del pie no cabe en una línea ({src[:50]}…)")
            self.text(s, PADX, H - 66, fw, 22, line, 15.5, col, fit_box=False)
            col, white = edge_for((W - PADX - 40, H - 72, W - PADX, H - 40))
            self.slide_number(s, W - PADX - 200, H - 66, 200, 22, white, color=None if white else col)

    def eyebrow(self, *a, **k):
        """Commercial decks carry no eyebrows: a label above the title reads as AI slop
        (COMMERCIAL.md §6). Kept as a no-op so old briefs with an eyebrow still build."""
        return

    def title(self, s, text, y=TITLE_Y, w=1500, size=54, color=INK, h=None):
        h = h or size * 2.3
        return self.text(s, PADX, y, w, h, text, size, color, lh=1.08)

    def head(self, s, d, w=1500, size=54):
        """Title (only when the slide needs one) + optional explain line. Returns the y where
        content can start. Commercial titles are descriptive and plain; no accent word."""
        t = (d.get("title") or "").replace("**", "")
        y = TITLE_Y
        if t:
            size2, _ = fit(t, w, size * 2.2, size, 1.08)
            lines = min(2, _lines(t, w, size2))
            self.title(s, t, w=w, size=size2, h=size2 * 1.1 * lines + 6)
            y = TITLE_Y + size2 * 1.1 * lines + 18
        else:
            y = TITLE_Y - 20
        ex = self.explain(s, d.get("explain"))
        if ex:
            self.text(s, PADX, y, min(w, 1400), 70, ex, 24, FG2, lh=1.35)
            y += 24 * 1.35 * min(2, _lines(ex, min(w, 1400), 24)) + 8
        return y + 30

    # ================================================================ SLIDES
    def cover(self, d):
        """Kit cover: illustration bleeding right, copy anchored bottom-left. With `client`,
        it becomes the prepared-for cover and carries a client-logo slot."""
        s = self.new(bg=d.get("bg", f"cover-{self.variant}.jpg"), notes=d.get("notes"))
        self.chrome(s, header_right=d.get("header_right", self.header_right))
        y = 360 if d.get("client") else 400
        size, _ = fit(d["title"].replace("**", ""), 1000, 290, 76, 1.04)
        lines = min(4, _lines(d["title"].replace("**", ""), 1000, size))
        self.text(s, PADX, y, 1000, size * 1.08 * lines + 10, d["title"], size, INK, lh=1.04)
        y += size * 1.08 * lines + 30
        if d.get("subtitle"):
            self.text(s, PADX, y, 900, 80, d["subtitle"], 26, FG2, lh=1.35)
            y += 26 * 1.35 * min(3, _lines(d["subtitle"], 900, 26)) + 22
        if d.get("meta"):
            self.text(s, PADX, y, 1000, 30, d["meta"], 19, FG2, fit_box=False)
            y += 50
        if d.get("client"):
            lab = {"es": "Preparado para", "en": "Prepared for"}[self.lang]
            self.text(s, PADX, y + 10, 400, 26, lab, 17, EDGE, bold=True, fit_box=False)
            logo = d.get("client_logo")
            if logo and os.path.exists(logo):
                self.box(s, PADX, y + 44, 260, 84, fill=WHITE, line=BORDER2, radius=14)
                self.image_contain(s, logo, PADX + 18, y + 54, 224, 64, name="Logo del cliente")
            else:
                slot = os.path.join(ASSETS, "art", f"client-logo-slot-{self.lang}.png")
                # the slot says what it is, never the client's name set as if it were their logo
                self.image(s, slot, PADX, y + 44, w=260, h=92, name="Logo del cliente (reemplazar)")
                self.text(s, PADX, y + 44, 260, 92, {"es": "Logo del cliente", "en": "Client logo"}[self.lang],
                          18, EDGE, align="c", anchor="m", fit_box=False)
                self.note(s, {"es": "Logo del cliente: clic derecho sobre el recuadro > Reemplazar imagen.",
                              "en": "Client logo: right click the box > Replace image."}[self.lang])
        return s

    def statement(self, d):
        """A punch line on the bold brand art. `dark: true` puts it on the dark answer canvas."""
        dark = d.get("dark", False)
        s = self.new(bg=("dark-01.png" if dark else d.get("bg", "statement.jpg")), notes=d.get("notes"))
        self.chrome(s, dark=dark)
        col = WHITE if dark else INK
        acc = CYAN if dark else TEAL
        w = d.get("width", 960)
        y = 420
        size, _ = fit(d["title"].replace("**", ""), w, 420, d.get("size", 80), 1.04)
        lines = min(5, _lines(d["title"].replace("**", ""), w, size))
        self.text(s, PADX, y, w, size * 1.08 * lines + 10, d["title"], size, col, lh=1.04, accent=acc)
        y += size * 1.08 * lines + 36
        sub = d.get("subtitle")
        if sub:
            self.text(s, PADX, y, min(w, 980), 120, sub, 28, "c9d3d6" if dark else FG2, lh=1.4)
            y += 28 * 1.4 * min(3, _lines(sub, min(w, 980), 28)) + 24
        ex = self.explain(s, d.get("explain"))
        if ex:
            self.text(s, PADX, y, min(w, 980), 110, ex, 22, "c9d3d6" if dark else FG2, lh=1.4)
        return s

    def questions(self, d):
        """Questions this brand could answer with us. Researched from public facts about the
        brand and its industry; never social-data insights (COMMERCIAL.md, rule 1)."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        if d.get("context"):
            self.text(s, PADX, y - 10, 1500, 60, d["context"], 24, FG, lh=1.35)
            y += 24 * 1.35 * min(2, _lines(d["context"], 1500, 24)) + 16
        items = d["items"][:5]
        bottom = 876 if d.get("answers") else 960
        rowh = (bottom - y) / len(items)
        for i, it in enumerate(items):
            ry = y + i * rowh
            self.rule(s, PADX, ry, CONTENT_W)
            self.icobox(s, it.get("icon", "help-circle"), PADX, ry + 18, 48)
            self.text(s, PADX + 72, ry + 20, 300, 30, it.get("theme", ""), 18, TEAL, bold=True, fit_box=False)
            det = self.detail(s, it.get("detail"))
            qx, qw = PADX + 400, CONTENT_W - 400
            if det:
                self.text(s, qx, ry + 16, qw, rowh * 0.46, it["question"], 25, INK, lh=1.2)
                self.text(s, qx, ry + 16 + rowh * 0.46, qw, rowh * 0.44, det, 19, FG2, lh=1.3)
            else:
                self.text(s, qx, ry + 16, qw, rowh - 28, it["question"], 27, INK, lh=1.2)
        if d.get("answers"):
            ax = PADX
            aw = (CONTENT_W - 2 * 20) / 3
            for i, a in enumerate(d["answers"][:3]):
                bx = ax + i * (aw + 20)
                self.box(s, bx, 896, aw, 70, fill=TEAL_SOFT if i == 0 else SURFACE,
                         line=None if i == 0 else BORDER, radius=14)
                self.text(s, bx + 22, 896, 130, 70, a["name"], 20, TEAL, bold=True, anchor="m", fit_box=False)
                self.text(s, bx + 150, 900, aw - 170, 62, a["text"], 18, FG, anchor="m", lh=1.25)
        return s

    def what_we_do(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        self.eyebrow(s, d.get("eyebrow"), d.get("eyebrow_icon"))
        tsize, _ = fit(d["title"].replace("**", ""), 760, 330, 58, 1.08)
        tl = min(5, _lines(d["title"].replace("**", ""), 760, tsize))
        self.text(s, PADX, 210, 760, tsize * 1.1 * tl + 8, d["title"], tsize, INK, lh=1.08)
        if d.get("lead"):
            self.text(s, PADX, 210 + tsize * 1.1 * tl + 40, 720, 300, d["lead"], 27, FG2, lh=1.42)
        x0, wcol = 1000, 810
        items = d["pillars"][:4]
        y0, gap = 230, 24
        hh = (930 - y0 - gap * (len(items) - 1)) / len(items)
        for i, it in enumerate(items):
            by = y0 + i * (hh + gap)
            first = i == d.get("highlight", -1)
            self.box(s, x0, by, wcol, hh, fill=TEAL_SOFT if first else SURFACE,
                     line=None if first else BORDER, radius=18)
            self.icobox(s, it.get("icon", "sparks"), x0 + 30, by + 30, 56, fill=WHITE if first else TEAL_SOFT)
            self.text(s, x0 + 112, by + 28, wcol - 140, 40, it["name"], 27, INK, bold=True)
            det = self.detail(s, it.get("text")) if d.get("text_is_detail") else it.get("text")
            if det:
                self.text(s, x0 + 112, by + 72, wcol - 140, hh - 90, det, 21, FG2, lh=1.35)
        return s

    def where_we_stand(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        cols = d["columns"]
        gap = 24
        weights = [1.25 if c.get("noisia") else 1 for c in cols]
        unit = (CONTENT_W - gap * (len(cols) - 1)) / sum(weights)
        x = PADX
        top, hh = y, 960 - y
        for c, wt in zip(cols, weights):
            cw = unit * wt
            hi = c.get("noisia")
            self.box(s, x, top, cw, hh, fill=TEAL_SOFT if hi else SURFACE, line=None if hi else BORDER, radius=20)
            if hi:
                self.image(s, os.path.join(ASSETS, "logo", "noisia.png"), x + 36, top + 40, h=36)
            else:
                self.text(s, x + 36, top + 38, cw - 72, 44, c["name"], 28, INK, bold=True)
            if c.get("kicker"):
                self.text(s, x + 36, top + 96, cw - 72, 60, c["kicker"], 21, TEAL if hi else FG2, bold=True, lh=1.25)
            py = top + 190
            pts = c.get("points", [])
            for ptxt in pts:
                ic = "check-circle" if hi else "xmark-circle"
                self.icon(s, ic, x + 36, py + 4, 28, "teal" if hi else "grey")
                self.text(s, x + 80, py, cw - 116, 80, ptxt, 25, FG if hi else FG2, lh=1.3)
                py += 25 * 1.3 * min(3, _lines(ptxt, cw - 116, 25)) + 30
            if c.get("verdict"):
                self.rule(s, x + 36, top + hh - 140, cw - 72, BORDER2 if not hi else "bfe6e6")
                self.text(s, x + 36, top + hh - 122, cw - 72, 100, c["verdict"], 23,
                          TEAL if hi else FG, bold=bool(hi), lh=1.35)
            x += cw + gap
        return s

    def coverage(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        groups = d["groups"][:3]
        gap = 24
        cw = (CONTENT_W - gap * (len(groups) - 1)) / len(groups)
        # stats end about 220px below the cards; with a foot at 960 they need to stop at 940
        hh = min(420, (720 if d.get("stats") and d.get("foot") else 760) - y)
        for i, g in enumerate(groups):
            x = PADX + i * (cw + gap)
            self.box(s, x, y, cw, hh, radius=20)
            bx = x + 34
            for slug in g.get("brands", [])[:7]:
                self.brand_chip(s, slug, bx, y + 34, 46)
                bx += 56
            if g.get("more"):
                self.pill(s, bx + 4, y + 40, g["more"], fill=WHITE, color=FG2, size=17, padx=14, h=34)
            if g.get("icon") and not g.get("brands"):
                self.icobox(s, g["icon"], x + 34, y + 34, 50)
            self.text(s, x + 34, y + 116, cw - 68, 44, g["name"], 30, INK, bold=True)
            self.text(s, x + 34, y + 170, cw - 68, hh - 190, g["text"], 23, FG2, lh=1.4)
        stats = d.get("stats", [])
        if stats:
            sy = y + hh + 50
            self.rule(s, PADX, sy, CONTENT_W)
            sw = CONTENT_W / len(stats)
            for i, st in enumerate(stats):
                x = PADX + i * sw
                self.text(s, x, sy + 34, sw, 96, st["value"], 72, TEAL, bold=True, fit_box=False)
                self.text(s, x, sy + 130, sw - 30, 40, st["label"], 23, FG2)
        if d.get("foot"):
            self.text(s, PADX, 960, CONTENT_W, 30, d["foot"], 18, EDGE, italic=True, fit_box=False)
        return s

    def portfolio(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        gap = 28
        cw = (CONTENT_W - gap) / 2
        bottom = 880 if d.get("punchline") else 960
        hh = bottom - y
        for i, side in enumerate([d["left"], d["right"]]):
            x = PADX + i * (cw + gap)
            acc = TEAL if i == 0 else CORAL
            soft = TEAL_SOFT if i == 0 else CORAL_SOFT
            self.box(s, x, y, cw, hh, radius=22)
            self.pill(s, x + 36, y + 32, side["kicker"], fill=soft, color=acc, size=17, padx=16, h=34)
            self.text(s, x + 36, y + 84, cw - 72, 60, side["name"], 44, INK, bold=False)
            self.text(s, x + 36, y + 146, cw - 72, 64, side["lead"], 21, FG2, lh=1.35)
            qy = y + 222
            qs = side.get("questions", [])[:5]
            qh = (hh - 222 - 86) / max(1, len(qs))
            for q in qs:
                self.icon(s, "help-circle", x + 36, qy + 4, 24, "teal" if i == 0 else "coral")
                self.text(s, x + 74, qy, cw - 110, qh, q, 22, FG, lh=1.28)
                qy += qh
            tx = x + 36
            for t in side.get("tags", [])[:5]:
                tw = self.pill(s, tx, y + hh - 62, t, fill=WHITE, color=FG2, size=16, padx=14, h=34, bold=False)
                tx += tw + 10
        if d.get("punchline"):
            self.text(s, PADX, 906, CONTENT_W, 50, d["punchline"], 30, INK, align="c", accent=TEAL)
        return s

    def outputs_impact(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        lw = 980
        self.text(s, PADX, y, lw, 30, d.get("outputs_label", ""), 20, TEAL, bold=True, fit_box=False)
        outs = d["outputs"][:4]
        gap = 20
        cw = (lw - gap) / 2
        ch = (960 - y - 50 - gap) / 2
        for i, o in enumerate(outs):
            r, c = divmod(i, 2)
            x, yy = PADX + c * (cw + gap), y + 46 + r * (ch + gap)
            self.box(s, x, yy, cw, ch, radius=18)
            self.icobox(s, o.get("icon", "reports"), x + 28, yy + 28, 52)
            self.text(s, x + 28, yy + 100, cw - 56, 36, o["name"], 25, INK, bold=True)
            self.text(s, x + 28, yy + 142, cw - 56, ch - 160, o["text"], 20, FG2, lh=1.35)
        rx = PADX + lw + 50
        rw = CONTENT_W - lw - 50
        self.box(s, rx, y, rw, 960 - y, fill=TEAL_SOFT, line=None, radius=22)
        self.text(s, rx + 40, y + 36, rw - 80, 30, d.get("impact_label", ""), 20, TEAL, bold=True, fit_box=False)
        iy = y + 90
        imps = d["impacts"][:4]
        ih = (960 - y - 120) / max(1, len(imps))
        for im in imps:
            self.icon(s, im.get("icon", "check-circle"), rx + 40, iy + 4, 28)
            self.text(s, rx + 84, iy, rw - 124, ih - 10, im["text"], 23, INK, lh=1.3)
            iy += ih
        return s

    def cooperations(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        items = d["items"][:3]
        gap = 24
        cw = (CONTENT_W - gap * (len(items) - 1)) / len(items)
        bottom = 880 if d.get("foot") else 960
        hh = bottom - y
        for i, it in enumerate(items):
            x = PADX + i * (cw + gap)
            hi = i == d.get("highlight", -1)
            self.box(s, x, y, cw, hh, fill=TEAL_SOFT if hi else SURFACE, line=None if hi else BORDER, radius=20)
            self.icobox(s, it.get("icon", "sparks"), x + 34, y + 34, 56, fill=WHITE if hi else TEAL_SOFT)
            if it.get("kicker"):
                self.text(s, x + 34, y + 112, cw - 68, 28, it["kicker"], 17, TEAL, bold=True, fit_box=False)
            self.text(s, x + 34, y + 146, cw - 68, 90, it["name"], 30, INK, bold=True, lh=1.15)
            self.text(s, x + 34, y + 250, cw - 68, hh - 380, it["text"], 21, FG2, lh=1.38)
            if it.get("price"):
                self.rule(s, x + 34, y + hh - 110, cw - 68, BORDER2)
                self.text(s, x + 34, y + hh - 92, cw - 68, 26, it.get("price_label", ""), 17, FG2, fit_box=False)
                self.text(s, x + 34, y + hh - 62, cw - 68, 46, it["price"], 34, TEAL, bold=True, fit_box=False)
        if d.get("foot"):
            self.box(s, PADX, 900, CONTENT_W, 60, fill=TEAL_SOFT, line=None, radius=14)
            self.text(s, PADX + 30, 900, CONTENT_W - 60, 60, d["foot"], 22, INK, anchor="m", accent=TEAL)
        return s

    def engine(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        hh = 960 - y
        if not d.get("methods"):
            # no method chips (a proposal never names methods): three cards as tall as what they
            # hold, centred, so the middle one is not two thirds empty
            rows = max(len(d["sources"][:5]), len(d["impacts"][:4]))
            hh = min(hh, max(440, 110 + rows * 130))
            y += (960 - y - hh) / 2
        lw, mw, gap = 470, 640, 60
        rw = CONTENT_W - lw - mw - 2 * gap
        # sources
        self.box(s, PADX, y, lw, hh, radius=20)
        self.text(s, PADX + 34, y + 30, lw - 68, 28, d["sources_label"], 20, TEAL, bold=True, fit_box=False)
        sy = y + 80
        for src in d["sources"][:5]:
            bx = PADX + 34
            for slug in src.get("brands", [])[:5]:
                self.brand_chip(s, slug, bx, sy, 34)
                bx += 42
            if src.get("icon") and not src.get("brands"):
                self.icobox(s, src["icon"], bx, sy, 34)
                bx += 42
            self.text(s, PADX + 34, sy + 42, lw - 68, 50, src["name"], 20, FG, bold=True, lh=1.25)
            sy += (hh - 110) / max(1, len(d["sources"][:5]))
        # arrows
        ay = y + hh / 2 - 18
        self.icon(s, "arrow-right", PADX + lw + gap / 2 - 18, ay, 36, "grey")
        mx = PADX + lw + gap
        self.icon(s, "arrow-right", mx + mw + gap / 2 - 18, ay, 36, "grey")
        # brain
        self.box(s, mx, y, mw, hh, fill=TEAL_SOFT, line=None, radius=22)
        self.image(s, os.path.join(ASSETS, "logo", "noisia.png"), mx + 40, y + 36, h=34)
        self.text(s, mx + 40, y + 92, mw - 80, 70, d["brain_title"], 30, INK, bold=True, lh=1.15)
        self.text(s, mx + 40, y + 170, mw - 80, 80, d.get("brain_text", ""), 20, FG2, lh=1.35)
        my = y + 270
        chips = d.get("methods", [])
        cx = mx + 40
        for m in chips:
            cwid = len(m) * 18 * 0.56 + 32
            if cx + cwid > mx + mw - 40:
                cx = mx + 40; my += 52
            self.pill(s, cx, my, m, fill=WHITE, color=TEAL, size=18, padx=16, h=40)
            cx += cwid + 10
        # impact
        rx = mx + mw + gap
        self.box(s, rx, y, rw, hh, radius=20)
        self.text(s, rx + 34, y + 30, rw - 68, 28, d["impact_label"], 20, TEAL, bold=True, fit_box=False)
        iy = y + 84
        imps = d["impacts"][:4]
        ih = (hh - 110) / max(1, len(imps))
        for im in imps:
            self.icon(s, im.get("icon", "check-circle"), rx + 34, iy + 2, 26)
            self.text(s, rx + 72, iy, rw - 106, ih - 8, im["text"], 21, INK, lh=1.3)
            iy += ih
        return s

    def steps(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        st = d["steps"][:5]
        arrow = 46
        cw = (CONTENT_W - arrow * (len(st) - 1)) / len(st)
        bottom = 820 if d.get("note") else 960
        hh = min(bottom - y, 400)
        for i, it in enumerate(st):
            x = PADX + i * (cw + arrow)
            hi = i == 0
            self.box(s, x, y, cw, hh, fill=TEAL_SOFT if hi else SURFACE, line=None if hi else BORDER, radius=20)
            self.text(s, x + 32, y + 30, 120, 50, f"{i+1:02d}", 40, TEAL, bold=True, fit_box=False)
            if it.get("tag"):
                tw = len(it["tag"]) * 16 * 0.6 + 28
                self.pill(s, x + cw - 32 - tw, y + 36, it["tag"], fill=WHITE if hi else TEAL_SOFT,
                          color=TEAL, size=16, padx=14, h=34)
            self.text(s, x + 32, y + 104, cw - 64, 84, it["name"], 32, INK, bold=True, lh=1.15)
            self.text(s, x + 32, y + 196, cw - 64, hh - 220, it["text"], 23, FG2, lh=1.4)
            if i < len(st) - 1:
                self.icon(s, "arrow-right", x + cw + (arrow - 30) / 2, y + hh / 2 - 15, 30, "grey")
        if d.get("note"):
            ny = y + hh + 30
            self.box(s, PADX, ny, CONTENT_W, 100, fill=TEAL_SOFT, line=None, radius=16)
            self.icon(s, "light-bulb", PADX + 32, ny + 35, 30)
            self.text(s, PADX + 84, ny, CONTENT_W - 120, 100, d["note"], 24, INK, anchor="m", lh=1.35)
        return s

    def catalog(self, d):
        """Study catalogue. With prices: a table (name | what you get | price). Without: a grid."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        items = d["items"]
        priced = any(it.get("price") for it in items)
        bottom = 920 if d.get("foot") else 960
        if priced:
            hdr = d.get("headers", ["", "", ""])
            self.text(s, PADX, y, 500, 26, hdr[0], 16, EDGE, bold=True, fit_box=False)
            self.text(s, PADX + 520, y, 900, 26, hdr[1], 16, EDGE, bold=True, fit_box=False)
            self.text(s, W - PADX - 260, y, 260, 26, hdr[2], 16, EDGE, bold=True, align="r", fit_box=False)
            y += 36
            rh = (bottom - y) / len(items)
            for i, it in enumerate(items):
                ry = y + i * rh
                self.rule(s, PADX, ry, CONTENT_W)
                self.text(s, PADX, ry, 500, rh, it["name"], 23, INK, bold=True, anchor="m")
                self.text(s, PADX + 520, ry + 4, 940, rh - 8, "\n".join(it.get("bullets", [])[:2]), 18, FG2,
                          anchor="m", lh=1.25)
                self.text(s, W - PADX - 260, ry, 260, rh, it.get("price", ""), 26, TEAL, bold=True,
                          align="r", anchor="m", fit_box=False)
        else:
            cols = 3
            rows = math.ceil(len(items) / cols)
            gap = 18
            cw = (CONTENT_W - gap * (cols - 1)) / cols
            ch = (bottom - y - gap * (rows - 1)) / rows
            for i, it in enumerate(items):
                r, c = divmod(i, cols)
                x, yy = PADX + c * (cw + gap), y + r * (ch + gap)
                self.box(s, x, yy, cw, ch, radius=16)
                self.icon(s, it.get("icon", "sparks"), x + 28, yy + 28, 30)
                self.text(s, x + 72, yy + 24, cw - 98, 40, it["name"], 25, INK, bold=True)
                by = yy + 82
                for b in it.get("bullets", [])[:2]:
                    n = min(2, _lines(b, cw - 56, 20))
                    self.text(s, x + 28, by, cw - 56, 20 * 1.3 * n + 4, b, 20, FG2, lh=1.3)
                    by += 20 * 1.3 * n + 10
        if d.get("foot"):
            self.text(s, PADX, 935, CONTENT_W, 30, d["foot"], 18, EDGE, italic=True)
        return s

    def detail_slide(self, d):
        """Report or study detail: what it answers on the left, how it is delivered on the right."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d, w=1000)
        lw = 1000
        if d.get("lead"):
            self.text(s, PADX, y - 6, lw - 60, 110, d["lead"], 24, FG, lh=1.4)
            y += 24 * 1.4 * min(3, _lines(d["lead"], lw - 60, 24)) + 24
        self.text(s, PADX, y, lw, 28, d.get("list_label", ""), 20, TEAL, bold=True, fit_box=False)
        ly = y + 44
        lst = d.get("list", [])[:6]
        for it in lst:
            self.icon(s, "check-circle", PADX, ly + 3, 26)
            n = min(3, _lines(it, lw - 100, 23))
            self.text(s, PADX + 42, ly, lw - 100, 23 * 1.32 * n + 6, it, 23, FG, lh=1.32)
            ly += 23 * 1.32 * n + 30
        rx = PADX + lw + 40
        rw = CONTENT_W - lw - 40
        self.box(s, rx, 200, rw, 760, radius=22)
        sy = 236
        for blk in d.get("side", [])[:3]:
            self.text(s, rx + 36, sy, rw - 72, 28, blk["label"], 18, TEAL, bold=True, fit_box=False)
            sy += 42
            if blk.get("chips"):
                cx = rx + 36
                for c in blk["chips"]:
                    cwid = len(c) * 17 * 0.6 + 30
                    if cx + cwid > rx + rw - 36:
                        cx = rx + 36; sy += 48
                    self.pill(s, cx, sy, c, fill=WHITE, color=FG, size=17, padx=15, h=38, bold=False)
                    cx += cwid + 10
                sy += 66
            for item in blk.get("items", []):
                self.icon(s, blk.get("icon", "nav-arrow-right"), rx + 36, sy + 2, 22, "teal")
                self.text(s, rx + 68, sy, rw - 104, 60, item, 20, FG, lh=1.3)
                sy += 20 * 1.3 * min(2, _lines(item, rw - 104, 20)) + 14
            sy += 18
        if d.get("sample"):
            self.box(s, rx + 36, 960 - 36 - 80, rw - 72, 80, fill=WHITE, line=BORDER2, radius=14)
            self.icon(s, "arrow-up-right", rx + 60, 960 - 36 - 80 + 26, 28)
            self.text(s, rx + 104, 960 - 36 - 80, rw - 160, 80, d["sample"], 19, INK, bold=True, anchor="m")
        return s

    def factor_pricing(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        lw = 820
        self.box(s, PADX, y, lw, 960 - y, radius=22)
        hdr = d["headers"]
        cx = [PADX + 40, PADX + 260, PADX + 560]
        for j, h in enumerate(hdr):
            self.text(s, cx[j], y + 34, 280, 26, h, 17, EDGE, bold=True, fit_box=False)
        rows = d["rows"]
        ry = y + 78
        rh = (960 - y - 78 - 110) / len(rows)
        for r in rows:
            self.rule(s, PADX + 40, ry, lw - 80)
            self.text(s, cx[0], ry, 200, rh, r[0], 30, INK, bold=True, anchor="m", fit_box=False)
            self.text(s, cx[1], ry, 280, rh, r[1], 28, TEAL, bold=True, anchor="m", fit_box=False)
            self.text(s, cx[2], ry, 240, rh, r[2], 24, FG2, anchor="m", fit_box=False)
            ry += rh
        if d.get("table_foot"):
            self.text(s, PADX + 40, 960 - 90, lw - 80, 60, d["table_foot"], 18, FG2, italic=True, lh=1.3)
        rx = PADX + lw + 50
        rw = CONTENT_W - lw - 50
        feats = d["features"][:5]
        fh = (960 - y) / len(feats)
        for i, f in enumerate(feats):
            fy = y + i * fh
            if i:
                self.rule(s, rx, fy, rw)
            self.icon(s, f.get("icon", "check-circle"), rx, fy + 22, 28)
            self.text(s, rx + 46, fy + 18, rw - 46, 32, f["name"], 22, INK, bold=True)
            self.text(s, rx + 46, fy + 54, rw - 46, fh - 64, f["text"], 18, FG2, lh=1.3)
        return s

    def build_vs_buy(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        gap = 70
        cw = (CONTENT_W - gap) / 2
        bottom = 870 if d.get("foot") else 960
        self.text(s, PADX, y, cw, 32, d["left_label"], 22, FG2, bold=True, fit_box=False)
        self.box(s, PADX + cw + gap, y - 14, cw, bottom - y + 14, fill=TEAL_SOFT, line=None, radius=20)
        self.image(s, os.path.join(ASSETS, "logo", "noisia.png"), PADX + cw + gap + 36, y, h=30)
        rows = d["rows"]
        ry = y + 56
        rh = (bottom - ry) / len(rows)
        for a, b in rows:
            self.rule(s, PADX, ry, cw, BORDER2)
            self.icon(s, "xmark-circle", PADX, ry + rh / 2 - 12, 24, "grey")
            self.text(s, PADX + 40, ry, cw - 40, rh, a, 21, FG2, anchor="m", lh=1.3)
            self.icon(s, "arrow-right", PADX + cw + gap / 2 - 14, ry + rh / 2 - 14, 28, "grey")
            self.icon(s, "check-circle", PADX + cw + gap + 36, ry + rh / 2 - 12, 24)
            self.text(s, PADX + cw + gap + 76, ry, cw - 112, rh, b, 21, INK, anchor="m", lh=1.3)
            ry += rh
        if d.get("foot"):
            self.text(s, PADX, 895, CONTENT_W, 60, d["foot"], 24, INK, lh=1.35, accent=TEAL)
        return s

    def year_plan(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        lw = 470
        tx = PADX + lw + 30
        tw = CONTENT_W - lw - 30
        mw = tw / 12
        plans = d["plans"][:3]
        ph = (960 - y) / len(plans)
        for i, p in enumerate(plans):
            py = y + i * ph
            if i:
                self.rule(s, PADX, py, CONTENT_W)
            self.text(s, PADX, py + 20, 50, 48, f"{i+1}", 34, TEAL, bold=True, fit_box=False)
            self.text(s, PADX + 50, py + 24, lw - 60, 34, p["name"], 23, INK, bold=True)
            self.text(s, PADX + 50, py + 64, lw - 60, ph - 80, p["text"], 18, FG2, lh=1.3)
            ty = py + 28
            for m in range(12):
                self.text(s, tx + m * mw, ty, mw, 22, str(m + 1), 14, EDGE, align="c", fit_box=False)
            self.rule(s, tx, ty + 30, tw, BORDER2)
            for blk in p["blocks"]:
                bx = tx + (blk["start"] - 1) * mw + 3
                bw = blk["span"] * mw - 6
                first = blk.get("first", False)
                self.box(s, bx, ty + 44, bw, ph - 96, fill=TEAL_SOFT if first else SURFACE,
                         line=None if first else BORDER, radius=12)
                self.text(s, bx + 16, ty + 54, bw - 32, 30, blk["name"], 19, INK, bold=True)
                if blk.get("price"):
                    self.text(s, bx + 16, ty + 86, bw - 32, 30, blk["price"], 19, TEAL, bold=True)
        return s

    def understood(self, d):
        """The business question in a card sized to it, and the decisions it has to resolve.
        The question is the slide: it runs at 56px and the card wraps it, so a short question
        no longer leaves half a card empty. Card and decisions sit as one block, centred in the
        space under the title. The decisions are plain text that reaches the right edge, so the
        slide never takes a fragment that enters from there."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        lw = 820
        rx = PADX + lw + 50
        rw = CONTENT_W - lw - 50
        q = d["question"]
        qsize, _ = fit(q, lw - 88, 960 - y - 160, d.get("question_size", 56), 1.14, min_ratio=0.7)
        qh = _lines(q, lw - 88, qsize) * qsize * 1.14
        card_h = 96 + qh + 56
        # each decision takes the height its text needs, with a floor so few decisions still breathe
        rows = []
        for dec in d["decisions"][:4]:
            if isinstance(dec, dict):
                det = self.detail(s, dec.get("text"))
                nh = _lines(dec["name"], rw - 80, 24) * 24 * 1.25
                th = _lines(det, rw - 80, 19) * 19 * 1.3 if det else 0
                rows.append({"name": dec["name"], "det": det, "bold": True, "nh": nh, "th": th,
                             "h": max(104, 22 + nh + (10 + th if th else 0) + 26)})
            else:
                nh = _lines(dec, rw - 80, 24) * 24 * 1.3
                rows.append({"name": dec, "det": None, "bold": False, "nh": nh, "th": 0, "h": max(104, 18 + nh + 26)})
        need = sum(r["h"] for r in rows)
        if 50 + need > 960 - y:   # too many or too long: share the height that there is
            for r in rows:
                r["h"] *= (960 - y - 50) / need
        dec_h = 50 + sum(r["h"] for r in rows)
        card_h = min(max(card_h, 300), 960 - y)
        top = y + max(0, (960 - y - max(card_h, dec_h)) / 2)
        self.box(s, PADX, top, lw, card_h, fill=TEAL_SOFT, line=None, radius=22)
        self.text(s, PADX + 44, top + 40, lw - 88, 28, d.get("question_label", ""), 19, TEAL, bold=True, fit_box=False)
        self.text(s, PADX + 44, top + 96, lw - 88, card_h - 130, q, qsize, INK, lh=1.14, fit_box=False)
        self.text(s, rx, top, rw, 28, d.get("decisions_label", ""), 19, TEAL, bold=True, fit_box=False)
        dy = top + 50
        for i, r in enumerate(rows):
            self.rule(s, rx, dy, rw)
            self.text(s, rx, dy + 18, 70, 50, f"{i+1:02d}", 34, TEAL, bold=True, fit_box=False)
            # every box stays inside its row: when the rows were compressed the text is fitted to
            # what is left (and warned about if it still does not fit), never let run into the next
            if r["bold"]:
                self.text(s, rx + 80, dy + 22, rw - 80, r["nh"] + 6, r["name"], 24, INK, bold=True, lh=1.25)
                if r["det"]:
                    self.text(s, rx + 80, dy + 32 + r["nh"], rw - 80, max(19, r["h"] - r["nh"] - 58),
                              r["det"], 19, FG2, lh=1.3)
            else:
                self.text(s, rx + 80, dy + 18, rw - 80, max(24, r["h"] - 36), r["name"], 24, INK, lh=1.3)
            dy += r["h"]
        return s

    def formats(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        items = d["items"][:3]
        gap = 24
        cw = (CONTENT_W - gap * (len(items) - 1)) / len(items)
        bottom = 900 if d.get("foot") else 960
        need = max(150 + 20 * 1.36 * _lines(it.get("text", ""), cw - 68, 20) + 40 + 160 for it in items)
        hh = min(bottom - y, max(440, need))
        for i, it in enumerate(items):
            x = PADX + i * (cw + gap)
            hi = i == d.get("highlight", 0)
            self.box(s, x, y, cw, hh, fill=TEAL_SOFT if hi else SURFACE, line=None if hi else BORDER, radius=20)
            self.text(s, x + 34, y + 30, 80, 44, f"{i+1:02d}", 34, TEAL, bold=True, fit_box=False)
            if it.get("kicker"):
                self.text(s, x + 120, y + 40, cw - 154, 26, it["kicker"], 16, TEAL, bold=True, fit_box=False)
            self.text(s, x + 34, y + 96, cw - 68, 50, it["name"], 32, INK, bold=True)
            self.text(s, x + 34, y + 150, cw - 68, hh - 330, it["text"], 20, FG2, lh=1.36)
            my = y + hh - 160
            for m in it.get("meta", [])[:2]:
                self.rule(s, x + 34, my, cw - 68, "bfe6e6" if hi else BORDER2)
                self.text(s, x + 34, my + 12, cw - 68, 22, m["label"], 15, EDGE, bold=True, fit_box=False)
                self.text(s, x + 34, my + 38, cw - 68, 30, m["value"], 19, INK, bold=True)
                my += 78
        if d.get("foot"):
            self.text(s, PADX, y + hh + 22, CONTENT_W, 40, d["foot"], 20, FG2, italic=True)
        return s

    def blocks(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        items = d["items"][:8]
        cols = 4 if len(items) > 4 else len(items)
        rows = math.ceil(len(items) / cols)
        gap = 18
        cw = (CONTENT_W - gap * (cols - 1)) / cols
        ch = min((960 - y - gap * (rows - 1)) / rows, 330)
        for i, it in enumerate(items):
            r, c = divmod(i, cols)
            x, yy = PADX + c * (cw + gap), y + r * (ch + gap)
            self.box(s, x, yy, cw, ch, radius=16)
            self.text(s, x + 26, yy + 22, 60, 48, it.get("letter", chr(65 + i)), 36, TEAL, bold=True, fit_box=False)
            self.text(s, x + 82, yy + 28, cw - 108, 64, it["name"], 25, INK, bold=True, lh=1.2)
            qy = yy + 100
            for q in it.get("questions", [])[:3]:
                n = min(3, _lines(q, cw - 52, 20))
                self.text(s, x + 26, qy, cw - 52, 20 * 1.32 * n + 6, q, 20, FG2, lh=1.32)
                qy += 20 * 1.32 * n + 12
        return s

    def investment(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        lw = 1060
        rows = d["rows"][:4]
        bottom = 900 if d.get("terms") else 960
        rh = min((bottom - y) / len(rows), 230)
        bottom = y + rh * len(rows)
        for i, r in enumerate(rows):
            ry = y + i * rh
            self.box(s, PADX, ry + 6, lw, rh - 12, fill=TEAL_SOFT if i == 0 else SURFACE,
                     line=None if i == 0 else BORDER, radius=18)
            self.text(s, PADX + 34, ry + 30, lw - 420, 40, r["name"], 30, INK, bold=True)
            self.text(s, PADX + 34, ry + 80, lw - 420, rh - 100, r.get("text", ""), 22, FG2, lh=1.35)
            self.text(s, PADX + lw - 360, ry + 22, 326, 50, r["price"], 38, TEAL, bold=True, align="r", fit_box=False)
            if r.get("unit"):
                self.text(s, PADX + lw - 360, ry + 76, 326, 26, r["unit"], 17, FG2, align="r", fit_box=False)
        rx = PADX + lw + 40
        rw = CONTENT_W - lw - 40
        self.box(s, rx, y + 6, rw, bottom - y - 12, radius=18)
        # "Not included" is a boundary, not a warning: neutral ink and grey, never coral, which is
        # the colour of a barrier and read as an alert in a proposal.
        self.text(s, rx + 34, y + 34, rw - 68, 28, d.get("excluded_label", ""), 19, FG, bold=True, fit_box=False)
        ey = y + 84
        for e in d.get("excluded", [])[:7]:
            self.icon(s, "minus", rx + 34, ey + 3, 22, "grey")
            self.text(s, rx + 68, ey, rw - 100, 90, e, 21, FG, lh=1.3)
            ey += 21 * 1.3 * min(3, _lines(e, rw - 100, 21)) + 18
        if d.get("terms"):
            self.text(s, PADX, bottom + 22, CONTENT_W, 40, d["terms"], 18, FG2, italic=True)
        return s

    def sample(self, d):
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d, w=900)
        lw = 860
        if d.get("kicker"):
            self.pill(s, PADX, y, d["kicker"], size=18, padx=16, h=38)
            y += 60
        self.text(s, PADX, y, lw, 110, d["study_title"], 40, INK, lh=1.12)
        y += 40 * 1.12 * min(2, _lines(d["study_title"], lw, 40)) + 24
        self.text(s, PADX, y, lw - 40, 240, d["text"], 25, FG2, lh=1.42)
        y += 25 * 1.42 * min(6, _lines(d["text"], lw - 40, 25)) + 40
        if d.get("link_label"):
            self.box(s, PADX, y, 520, 70, fill=WHITE, line=BORDER2, radius=14)
            self.icon(s, "arrow-up-right", PADX + 24, y + 21, 28)
            self.text(s, PADX + 66, y, 440, 70, d["link_label"], 20, INK, bold=True, anchor="m")
            if d.get("link_url"):
                self.note(s, d["link_url"])
        rx = PADX + lw + 60
        rw = CONTENT_W - lw - 60
        thumb = d.get("thumbnail")
        if thumb and os.path.exists(thumb):
            self.image(s, thumb, rx, 200, w=rw, name="Portada del estudio")
        else:
            self.box(s, rx, 200, rw, rw * 9 / 16, fill=SURFACE, line=BORDER2, radius=18)
            self.text(s, rx, 200, rw, rw * 9 / 16, {"es": "Portada del estudio de muestra",
                                                    "en": "Sample study cover"}[self.lang],
                      20, EDGE, align="c", anchor="m", fit_box=False)
        return s

    # ------------------------------------------------------------ a proposal with a pilot
    # Four slides for a proposal that sells a service in stages (COMMERCIAL.md §4.5): how the
    # client's team uses it, illustrative screens, the technical goal as a range, and the
    # roadmap. They draw only with the primitives above, so they edit like every other slide.

    def illustrative(self, s, right, y):
        """The "Ilustrativo" label on a wireframe or diagram that shows no real data."""
        lab = {"es": "Ilustrativo", "en": "Illustrative"}[self.lang]
        w = len(lab) * 15 * 0.56 + 28
        self.pill(s, right - w, y, lab, fill=WHITE, color=EDGE, size=15, padx=14, h=32)

    def skeleton(self, s, x, y, w, h=14, fill=SKELETON):
        """A grey bar that stands for text in a wireframe. Never a number, never a word."""
        self.box(s, x, y, w, h, fill=fill, line=None, radius=h / 2)

    def flow(self, d):
        """How the service works, as a journey: round icon nodes on one line, name and a short
        text under each, and an optional band under the whole flow (who reviews, how long).
        The line runs centre to centre behind the nodes, so the flow never shows a gap."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        nodes = d["nodes"][:6]
        n = len(nodes)
        cw = CONTENT_W / n
        size = 108 if n <= 5 else 92
        texts = [self.detail(s, nd.get("text")) for nd in nodes]
        nl = max(_lines(nd["name"], cw - 28, 28, True) for nd in nodes)
        th = max(_lines(t or "", cw - 36, 20) for t in texts) * 20 * 1.4
        band = d.get("band")
        block = size + 30 + nl * 28 * 1.15 + 16 + th + (56 + 108 if band else 0)
        cy = y + max(0, (960 - y - block) / 2)
        centers = [PADX + cw * i + cw / 2 for i in range(n)]
        hl = d.get("highlight", [n - 1])   # the delivery, unless the spec says otherwise
        self.rule(s, centers[0], cy + size / 2, centers[-1] - centers[0], BORDER2, 2)
        for i, nd in enumerate(nodes):
            cx, on = centers[i], i in hl
            self.box(s, cx - size / 2, cy, size, size, fill=TEAL if on else TEAL_SOFT, line=None, shape="oval")
            g = size * 0.48
            self.icon(s, nd.get("icon", "sparks"), cx - g / 2, cy + size / 2 - g / 2, g, "white" if on else "teal")
            if i < n - 1:
                mx = (cx + centers[i + 1]) / 2
                self.box(s, mx - 22, cy + size / 2 - 22, 44, 44, fill=WHITE, line=None, shape="oval")
                self.icon(s, "nav-arrow-right", mx - 14, cy + size / 2 - 14, 28, "grey")
            ty = cy + size + 30
            self.text(s, cx - cw / 2 + 14, ty, cw - 28, nl * 28 * 1.15 + 6, nd["name"], 28, INK, bold=True,
                      align="c", lh=1.15)
            txt = texts[i]
            if txt:
                self.text(s, cx - cw / 2 + 18, ty + nl * 28 * 1.15 + 16, cw - 36, th + 10, txt, 20, FG2,
                          align="c", lh=1.4)
        if band:
            by = cy + block - 108
            self.box(s, PADX, by, CONTENT_W, 108, fill=TEAL_SOFT, line=None, radius=16)
            self.icon(s, d.get("band_icon", "shield-check"), PADX + 34, by + 38, 32)
            self.text(s, PADX + 90, by, CONTENT_W - 130, 108, band, 23, INK, anchor="m", lh=1.35)
        return s

    # the three wireframes a pilot usually needs to show: a board of requests, an assistant
    # that asks for the brief, and the report or dashboard that comes out
    def _screen_list(self, s, x, y, w, h, p):
        btn = p.get("button") or {"es": "Nueva solicitud", "en": "New request"}[self.lang]
        self.pill(s, x, y, btn, fill=TEAL, color=WHITE, size=17, padx=18, h=40)
        rows = p.get("rows") or ["", "", ""]
        ry = y + 64
        rh = min(78, (h - 70) / len(rows))
        for i, st in enumerate(rows):
            self.box(s, x, ry, w, rh - 12, fill=WHITE, line=BORDER2, radius=12)
            mid = ry + (rh - 12) / 2
            self.icon(s, p.get("icon", "reports"), x + 18, mid - 12, 24, "grey")
            self.skeleton(s, x + 56, mid - 14, w * 0.40, 12)
            self.skeleton(s, x + 56, mid + 6, w * 0.24, 10, SKELETON_SOFT)
            if st:
                pw = len(st) * 15 * 0.56 + 24
                self.pill(s, x + w - pw - 16, mid - 15, st, fill=TEAL_SOFT if i == 0 else SURFACE,
                          color=TEAL if i == 0 else FG2, size=15, padx=12, h=30)
            ry += rh

    def _screen_chat(self, s, x, y, w, h, p):
        qs = (p.get("questions") or ["", "", ""])[:4]
        bh = (h - 10) / len(qs)
        for i, q in enumerate(qs):
            by = y + i * bh
            qw = min(w * 0.84, len(q) * 17 * 0.53 + 40) if q else w * 0.6
            self.box(s, x, by, qw, 48, fill=SURFACE, line=BORDER2, radius=16)
            if q:
                self.text(s, x + 18, by, qw - 30, 48, q, 17, FG, anchor="m", fit_box=False)
            else:
                self.skeleton(s, x + 18, by + 18, qw - 60, 12)
            aw = w * (0.38 + 0.1 * (i % 2))
            self.box(s, x + w - aw, by + 56, aw, 38, fill=TEAL_SOFT, line=None, radius=14)
            self.skeleton(s, x + w - aw + 16, by + 69, aw - 60, 12, "bfe6e6")

    def _screen_chart(self, s, x, y, w, h, p):
        self.skeleton(s, x, y + 4, w * 0.55, 16)
        bx = x
        for slug in p.get("brands", [])[:5]:
            self.brand_chip(s, slug, bx, y + 36, 34)
            bx += 42
        base, top = y + h - 56, y + (100 if p.get("brands") else 60)
        heights = p.get("bars") or [0.55, 0.8, 0.45, 0.95, 0.6, 0.35]
        gap = 14
        bw = (w - gap * (len(heights) - 1)) / len(heights)
        self.rule(s, x, base, w, BORDER2)
        acc = p.get("accent", heights.index(max(heights)))
        for i, hv in enumerate(heights):
            bh = (base - top - 30) * hv
            bx = x + i * (bw + gap)
            self.box(s, bx, base - bh, bw, bh, fill=TEAL if i == acc else "d9eded", line=None, radius=6)
            self.text(s, bx, base - bh - 26, bw, 22, "XX", 14, EDGE, bold=True, align="c", fit_box=False)
        lab = p.get("export") or {"es": "Exportar a PDF", "en": "Export to PDF"}[self.lang]
        pw = len(lab) * 15 * 0.56 + 60
        self.box(s, x + w - pw, base + 16, pw, 34, fill=WHITE, line=BORDER2, radius=17)
        self.icon(s, "download", x + w - pw + 12, base + 23, 20, "grey")
        self.text(s, x + w - pw + 38, base + 16, pw - 44, 34, lab, 15, FG2, bold=True, anchor="m", fit_box=False)

    SCREENS = {"list": _screen_list, "chat": _screen_chat, "chart": _screen_chart}

    def screens(self, d):
        """Up to three illustrative wireframes of what the client will use: skeleton UI, no
        data, figures as XX, each labelled "Ilustrativo", with a name and a line under it. For a
        service built to measure, where there is nothing real to screenshot yet."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        panels = d["panels"][:3]
        gap = 30
        cw = (CONTENT_W - gap * (len(panels) - 1)) / len(panels)
        texts = [self.detail(s, p.get("text")) for p in panels]
        tl = max(_lines(t or "", cw - 12, 19) for t in texts)
        ch = 960 - y - 66 - tl * 19 * 1.35 - 14
        for i, p in enumerate(panels):
            x = PADX + i * (cw + gap)
            self.box(s, x, y, cw, ch, fill=WHITE, line=BORDER2, radius=20)
            for k in range(3):
                self.box(s, x + 24 + k * 20, y + 24, 11, 11, fill="dddddd", line=None, shape="oval")
            self.illustrative(s, x + cw - 18, y + 14)
            kind = p.get("kind", "list")
            if kind not in self.SCREENS:
                self.warnings.append(f"slide {self.n}: pantalla '{kind}' no existe (list, chat, chart)")
                kind = "list"
            self.SCREENS[kind](self, s, x + 30, y + 70, cw - 60, ch - 96, p)
            self.text(s, x + 6, y + ch + 22, cw - 12, 38, p["name"], 26, INK, bold=True)
            txt = texts[i]
            if txt:
                self.text(s, x + 6, y + ch + 64, cw - 12, tl * 19 * 1.35 + 6, txt, 19, FG2, lh=1.35)
        return s

    def spectrum(self, d):
        """A technical goal said as a target to confirm, never as a promised ratio: an
        illustrative spectrum in three bands with its cuts as XX %, the goal in a box under it,
        and what the client gets on the left. Fits any probabilistic classification."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d, w=760)
        lw = 720
        lead = d.get("lead")
        if lead:
            n = min(5, _lines(lead, lw, 24))
            self.text(s, PADX, y - 6, lw, 24 * 1.4 * n + 10, lead, 24, FG, lh=1.4)
            y += 24 * 1.4 * n + 28
        for it in d.get("list", [])[:4]:
            self.icon(s, "check-circle", PADX, y + 3, 26)
            n = min(3, _lines(it, lw - 46, 21))
            self.text(s, PADX + 42, y, lw - 46, 21 * 1.32 * n + 6, it, 21, FG, lh=1.32)
            y += 21 * 1.32 * n + 22
        rx = PADX + lw + 70
        rw = CONTENT_W - lw - 70
        top = TITLE_Y + 40
        ch = 520 if d.get("goal") else 960 - top
        self.box(s, rx, top, rw, ch, fill=WHITE, line=BORDER2, radius=22)
        self.illustrative(s, rx + rw - 20, top + 18)
        bands = d["bands"][:3]
        cuts = d.get("cuts", [0.5, 0.78])
        edges = [0] + cuts + [1]
        bx, bw = rx + 44, rw - 88
        by = top + ch - 190
        soft, solid = [TEAL_SOFT, "eeeeee", CORAL_SOFT], [TEAL, "b5b5b5", CORAL]
        icons = d.get("band_icons", ["group", "help-circle", "cpu"])
        tones = ["teal", "grey", "coral"]
        zh = by - top - 100
        for k in range(len(bands)):
            x0, x1 = bx + bw * edges[k], bx + bw * edges[k + 1]
            self.box(s, x0, top + 80, x1 - x0, zh, fill=soft[k], line=None, shape="rect")
            self.icon(s, icons[k], (x0 + x1) / 2 - 32, top + 80 + zh / 2 - 32, 64, tones[k])
            self.box(s, x0, by, x1 - x0, 20, fill=solid[k], line=None, shape="rect")
            self.text(s, x0 + 4, by + 40, x1 - x0 - 8, 50, bands[k]["name"], 18, INK, bold=True, lh=1.2)
            if bands[k].get("text"):
                self.text(s, x0 + 4, by + 96, x1 - x0 - 8, 54, bands[k]["text"], 15, FG2, lh=1.25)
        for c in cuts[:len(bands) - 1]:
            cx = bx + bw * c
            self.box(s, cx - 1, by - 10, 3, 40, fill=INK, line=None, shape="rect")
            self.text(s, cx - 40, by - 40, 80, 24, "XX %", 15, INK, bold=True, align="c", fit_box=False)
        g = d.get("goal")
        if g:
            gy = top + ch + 30
            self.box(s, rx, gy, rw, 960 - gy, fill=TEAL_SOFT, line=None, radius=20)
            self.text(s, rx + 40, gy + 30, rw - 80, 28, g.get("label", ""), 19, TEAL, bold=True, fit_box=False)
            self.text(s, rx + 40, gy + 66, rw - 80, 46, g["value"], 34, INK, bold=True)
            if g.get("text"):
                self.text(s, rx + 40, gy + 118, rw - 80, 960 - gy - 130, g["text"], 19, FG2, lh=1.35)
        return s

    def roadmap(self, d):
        """What is promised by stage: pilot, growth, full service. A timeline with each
        stage's indicative date, and under it a card with the name, a lead and what it brings.
        The note carries the conditions (the client's accesses, what moves the dates)."""
        s = self.new(bg=self.content_bg(d), notes=d.get("notes"))
        self.chrome(s)
        y = self.head(s, d)
        stages = d["stages"][:4]
        gap = 26
        cw = (CONTENT_W - gap * (len(stages) - 1)) / len(stages)
        note = d.get("note")
        leads = [self.detail(s, st.get("lead")) for st in stages]

        def need(st, lead):   # the card is as tall as its longest stage, never half empty
            h = 84 + (19 * 1.35 * min(3, _lines(lead, cw - 68, 19)) + 22 if lead else 0) + 22
            h += sum(19 * 1.3 * min(3, _lines(it, cw - 100, 19)) + 14 for it in st.get("items", [])[:7])
            return h + 26
        room = 960 - y - 44 - (126 if note else 0)
        hh = min(room, max(300, max(need(st, ld) for st, ld in zip(stages, leads))))
        if hh == room and max(need(st, ld) for st, ld in zip(stages, leads)) > room:
            self.warnings.append(f"slide {self.n}: las etapas no caben; recorta las listas")
        ty = y + 14 + max(0, (room - hh) / 2)
        self.rule(s, PADX, ty, CONTENT_W, BORDER2, 2)
        for i, st in enumerate(stages):
            x = PADX + i * (cw + gap)
            on = i == d.get("highlight", 0)
            self.box(s, x, ty - 9, 18, 18, fill=TEAL if on else WHITE, line=None if on else TEAL, line_w=2,
                     shape="oval")
            self.text(s, x + 30, ty - 16, cw - 40, 30, st.get("when", ""), 19, TEAL, bold=True, fit_box=False)
        cy = ty + 44
        for i, st in enumerate(stages):
            x = PADX + i * (cw + gap)
            on = i == d.get("highlight", 0)
            self.box(s, x, cy, cw, hh, fill=TEAL_SOFT if on else SURFACE, line=None if on else BORDER, radius=20)
            self.text(s, x + 34, cy + 30, cw - 68, 44, st["name"], 32, INK, bold=True)
            yy = cy + 84
            if leads[i]:
                nl = min(3, _lines(leads[i], cw - 68, 19))
                self.text(s, x + 34, yy, cw - 68, 19 * 1.35 * nl + 6, leads[i], 19, FG2, lh=1.35)
                yy += 19 * 1.35 * nl + 22
            self.rule(s, x + 34, yy, cw - 68, "bfe6e6" if on else BORDER2)
            yy += 22
            for it in st.get("items", [])[:7]:
                self.icon(s, "check-circle", x + 34, yy + 2, 22)
                nl = min(3, _lines(it, cw - 100, 19))
                self.text(s, x + 66, yy, cw - 100, 19 * 1.3 * nl + 6, it, 19, FG, lh=1.3)
                yy += 19 * 1.3 * nl + 14
        if note:
            ny = cy + hh + 30
            self.box(s, PADX, ny, CONTENT_W, 96, fill=WHITE, line=BORDER2, radius=16)
            self.icon(s, d.get("note_icon", "calendar"), PADX + 32, ny + 33, 30)
            self.text(s, PADX + 84, ny, CONTENT_W - 120, 96, note, 21, FG, anchor="m", lh=1.35)
        return s

    def closing(self, d):
        s = self.new(bg=d.get("bg", f"closing-{self.variant}.jpg"), notes=d.get("notes"))
        self.chrome(s)
        size, _ = fit(d["title"].replace("**", ""), 1000, 360, 72, 1.05)
        lines = min(4, _lines(d["title"].replace("**", ""), 1000, size))
        y = 330
        self.text(s, PADX, y, 1000, size * 1.1 * lines + 10, d["title"], size, INK, lh=1.05)
        y += size * 1.1 * lines + 30
        if d.get("subtitle"):
            self.text(s, PADX, y, 900, 110, d["subtitle"], 27, FG2, lh=1.4)
            y += 27 * 1.4 * min(3, _lines(d["subtitle"], 900, 27)) + 36
        if d.get("cta"):
            w = len(d["cta"]) * 24 * 0.55 + 70
            self.box(s, PADX, y, w, 70, fill=INK, line=None, radius=35)
            self.text(s, PADX, y, w, 70, d["cta"], 24, WHITE, bold=True, align="c", anchor="m", fit_box=False)
            y += 110
        if d.get("contact"):
            self.text(s, PADX, y, 1100, 40, d["contact"], 21, FG2, fit_box=False)
        return s

    def onepager(self, d):
        """A4 portrait: the offer or pilot on one page. Canvas 1191 x 1684 px."""
        PW, PH, M = 1191, 1684, 84
        cw = PW - 2 * M
        s = self.new(notes=d.get("notes"))
        bg = os.path.join(ASSETS, "shapes", "onepager.jpg")
        self.image(s, bg, 0, 0, w=PW, h=PH, name="Fondo")
        self.image(s, os.path.join(ASSETS, "logo", "noisia.png"), M, 64, h=28, name="Logo Noisia")
        logo = d.get("client_logo")
        if logo and os.path.exists(logo):
            self.image_contain(s, logo, PW - M - 200, 54, 200, 48, name="Logo del cliente")
        elif d.get("client_logo_slot", True):
            slot = os.path.join(ASSETS, "art", f"client-logo-slot-{self.lang}.png")
            self.image(s, slot, PW - M - 180, 52, w=180, h=56, name="Logo del cliente (reemplazar)")
            self.text(s, PW - M - 180, 52, 180, 56, {"es": "Logo del cliente", "en": "Client logo"}[self.lang],
                      14, EDGE, align="c", anchor="m", fit_box=False)
        y = 170
        tsize, _ = fit(d["title"].replace("**", ""), cw, 160, 46, 1.1)
        tl = min(3, _lines(d["title"].replace("**", ""), cw, tsize))
        self.text(s, M, y, cw, tsize * 1.12 * tl + 6, d["title"], tsize, INK, lh=1.1)
        y += tsize * 1.12 * tl + 12
        if d.get("label"):
            self.text(s, M, y, cw, 26, d["label"], 17, EDGE, bold=True, fit_box=False)
            y += 40
        y += 10
        self.text(s, M, y, cw, 130, d["intro"], 21, FG2, lh=1.42)
        y += 21 * 1.42 * min(4, _lines(d["intro"], cw, 21)) + 34
        # challenge | decisions
        gap = 26
        colw = (cw - gap) / 2
        boxh = 380
        for i, side in enumerate([d["left"], d["right"]]):
            x = M + i * (colw + gap)
            hi = i == 1
            self.box(s, x, y, colw, boxh, fill=TEAL_SOFT if hi else SURFACE, line=None if hi else BORDER, radius=16)
            self.text(s, x + 26, y + 22, colw - 52, 28, side["label"], 18, TEAL, bold=True, fit_box=False)
            iy = y + 64
            for it in side["items"][:6]:
                self.icon(s, "check-circle" if hi else "nav-arrow-right", x + 26, iy + 2, 20, "teal")
                self.text(s, x + 56, iy, colw - 82, 80, it, 19, FG, lh=1.32)
                iy += 19 * 1.32 * min(3, _lines(it, colw - 82, 19)) + 14
        y += boxh + 30
        # proposal
        self.text(s, M, y, cw, 26, d["proposal_label"], 18, TEAL, bold=True, fit_box=False)
        y += 34
        self.text(s, M, y, cw, 44, d["proposal"], 28, INK, bold=True)
        y += 46
        if d.get("proposal_text"):
            self.text(s, M, y, cw, 60, d["proposal_text"], 18, FG2, lh=1.38)
            y += 18 * 1.38 * min(2, _lines(d["proposal_text"], cw, 18)) + 22
        # how
        self.text(s, M, y, cw, 26, d["how_label"], 18, TEAL, bold=True, fit_box=False)
        y += 36
        how = d["how"][:5]
        hw = (cw - 12 * (len(how) - 1)) / len(how)
        for i, h in enumerate(how):
            x = M + i * (hw + 12)
            self.box(s, x, y, hw, 170, radius=14)
            self.text(s, x + 16, y + 18, hw - 32, 22, h["label"], 15, EDGE, bold=True, fit_box=False)
            self.text(s, x + 16, y + 48, hw - 32, 110, h["value"], 17, INK, bold=True, lh=1.28)
        y += 170 + 30
        # price band
        self.box(s, M, y, cw, 96, fill=TEAL_SOFT, line=None, radius=16)
        self.text(s, M + 30, y, cw * 0.55, 96, d["price"], 34, TEAL, bold=True, anchor="m", fit_box=False)
        self.text(s, M + cw * 0.55, y, cw * 0.45 - 30, 96, d.get("price_note", ""), 18, FG, anchor="m", align="r")
        y += 96 + 28
        self.text(s, M, y, cw, 26, d["next_label"], 18, TEAL, bold=True, fit_box=False)
        y += 34
        self.text(s, M, y, cw, 90, d["next"], 20, FG, lh=1.4)
        self.rule(s, M, PH - 92, cw)
        self.text(s, M, PH - 74, cw * 0.7, 24, d.get("contact", ""), 14, FG2, fit_box=False)
        self.text(s, M + cw * 0.6, PH - 74, cw * 0.4, 24, d.get("confidential", ""), 14, EDGE, align="r", fit_box=False)
        return s

    # ---------------------------------------------------------------- output
    def render(self, d):
        """Draw one slide spec. Keeps the spec at hand for what the chrome reads from it."""
        self.current = d
        try:
            return SLIDES[d["type"]](self, d)
        finally:
            self.current = None

    def save(self, path):
        self.finish_notes()
        self.prs.save(path)
        return path


SLIDES = {
    "cover": Deck.cover, "statement": Deck.statement, "questions": Deck.questions,
    "what_we_do": Deck.what_we_do, "where_we_stand": Deck.where_we_stand,
    "coverage": Deck.coverage, "portfolio": Deck.portfolio, "outputs_impact": Deck.outputs_impact,
    "cooperations": Deck.cooperations, "engine": Deck.engine, "steps": Deck.steps,
    "catalog": Deck.catalog, "detail": Deck.detail_slide, "factor_pricing": Deck.factor_pricing,
    "build_vs_buy": Deck.build_vs_buy, "year_plan": Deck.year_plan, "understood": Deck.understood,
    "formats": Deck.formats, "blocks": Deck.blocks, "investment": Deck.investment,
    "sample": Deck.sample, "closing": Deck.closing, "onepager": Deck.onepager,
    "flow": Deck.flow, "screens": Deck.screens, "spectrum": Deck.spectrum, "roadmap": Deck.roadmap,
}
