#!/usr/bin/env python3
"""
build-pptx-dom.py: an editable PPTX of any kit deck, captured from its rendered DOM.

    python3 build-pptx-dom.py <deck-dir>/index.html <out.pptx> [--slides 1-10] [--notes notes.json] [--work DIR]

Unlike build-pptx.py, which builds from its own deck.json spec, this one converts the deck
itself: what Chrome draws is what lands in the PPTX, so a study, a report or a press deck all
come out the same way.

1. Capture: injects capture-dom.js into a copy of index.html, opens it in headless Chrome at
   1920x1080 with deck-stage in `noscale`, and reads the JSON it leaves in the DOM (boxes, text
   with its runs, images, SVG).
2. Background: one screenshot per slide with the content (`.frame`) hidden, placed as the slide's
   back image. Blobs, grain and a baked cover never cross over as shapes.
3. Draw: every box is a native shape and every text block a text box with its runs (Google Sans,
   no autofit, zero margins, 3% extra width). Every rect/line/circle/text of an SVG is native;
   curves go as a 2x PNG in their exact box, under the native text.

Needs Chrome (CHROME_PATH), python-pptx and Pillow. Line-break estimates use the Google Sans
TTFs in NOISIA_FONT_DIR (default ~/Library/Fonts); without them the boxes keep Chrome's widths.
Never writes to the deck: its temporary copies are removed on exit. The PPTX looks like the PDF
and its text is editable, but it does not survive a redesign: change index.html and export again.
"""
import argparse, base64, html, io, json, os, re, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote, urlparse

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.dml import MSO_PATTERN, MSO_LINE_DASH_STYLE
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR, MSO_AUTO_SIZE
from pptx.oxml.ns import qn
from pptx.util import Emu, Pt

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = os.environ.get("CHROME_PATH", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
FONT = os.environ.get("NOISIA_FONT", "Google Sans")
EMU_PX = 6350  # 13.333 in / 1920 px
PT_PX = 0.5    # 960 pt / 1920 px


def E(v):
    return Emu(int(round(v * EMU_PX)))


# ---------------------------------------------------------------- capture

def chrome(args, timeout=600):
    return subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                           "--force-device-scale-factor=1", "--window-size=1920,1080",
                           "--allow-file-access-from-files"] + args,
                          capture_output=True, text=True, timeout=timeout)


def capture(index):
    deck = os.path.dirname(os.path.abspath(index))
    src = open(index, encoding="utf-8").read()
    probe = ("<style>deck-stage > section { visibility: visible !important; opacity: 1 !important; }</style>"
             "<script>" + open(os.path.join(HERE, "capture-dom.js"), encoding="utf-8").read() + "</script>")
    src = src.replace("<deck-stage", "<deck-stage noscale", 1)
    tmp = os.path.join(deck, "_pptx_dom.html")
    i = src.rfind("</body>")
    open(tmp, "w", encoding="utf-8").write(src[:i] + probe + src[i:] if i >= 0 else src + probe)
    try:
        dom = chrome(["--virtual-time-budget=60000", "--run-all-compositor-stages-before-draw",
                      "--dump-dom", "file://" + tmp]).stdout
    finally:
        os.remove(tmp)
    ms = re.findall(r'<pre id="__pptx_dom">(.*?)</pre>', dom, re.S)
    m = ms[-1] if ms else None
    if not m:
        sys.exit("build-pptx-dom: no capture came back (does the deck load?)")
    data = json.loads(html.unescape(m))
    if "error" in data:
        sys.exit("build-pptx-dom: the capture failed:\n" + data["error"])
    return data


def plates(index, total, out, only):
    """One screenshot per slide with the content hidden: background, blobs, grain, cover."""
    deck = os.path.dirname(os.path.abspath(index))
    src = open(index, encoding="utf-8").read()
    hide = ("<style>section.slide > .frame { visibility: hidden !important; }"
            "deck-stage::part(overlay){display:none!important}</style>")
    tmp = os.path.join(deck, "_pptx_dom_plate.html")
    open(tmp, "w", encoding="utf-8").write(src.replace("</head>", hide + "</head>", 1))
    os.makedirs(out, exist_ok=True)

    def one(n):
        png = os.path.join(out, f"plate-{n:02d}.png")
        chrome([f"--screenshot={png}", f"file://{tmp}#{n}"], timeout=120)
        jpg = os.path.join(out, f"plate-{n:02d}.jpg")
        Image.open(png).convert("RGB").save(jpg, quality=86, optimize=True)
        os.remove(png)
        return jpg
    try:
        with ThreadPoolExecutor(4) as ex:
            res = dict(zip(only, ex.map(one, only)))
    finally:
        os.remove(tmp)
    return res


# ---------------------------------------------------------------- draw

def set_alpha(fill_or_color_parent, a):
    """Alpha on the last srgbClr of an element."""
    if a is None or a >= 0.999:
        return
    clrs = fill_or_color_parent.findall(".//" + qn("a:srgbClr"))
    if not clrs:
        return
    el = clrs[-1]
    for old in el.findall(qn("a:alpha")):
        el.remove(old)
    al = el.makeelement(qn("a:alpha"), {"val": str(int(max(0, min(1, a)) * 100000))})
    el.append(al)


def hexcolor(c):
    c = c.strip()
    if c.startswith("#"):
        c = c[1:]
        if len(c) == 3:
            c = "".join(ch * 2 for ch in c)
        return c
    m = re.match(r"rgba?\(([^)]+)\)", c)
    if m:
        p = [float(v) for v in re.split(r"[ ,/]+", m.group(1).strip()) if v][:3]
        return "".join(f"{int(round(v)):02x}" for v in p)
    return "cccccc"


def no_line(shape):
    shape.line.fill.background()


def add_box(s, it):
    x, y, w, h = it["x"], it["y"], it["w"], it["h"]
    if w < 0.5 or h < 0.5:
        return
    op = it.get("op", 1)
    sides = it.get("sides") or []
    uniform = len(sides) == 4 and all(sd["w"] > 0 and sd["c"] and abs(sd["w"] - sides[0]["w"]) < 0.01
                                      and sd["c"]["hex"] == sides[0]["c"]["hex"] for sd in sides)
    has_fill = it.get("fill") or it.get("hatch") or it.get("grad")
    rad = it.get("radius") or 0
    if has_fill or uniform:
        if it.get("oval") or (rad >= min(w, h) / 2 - 0.5 and abs(w - h) < 1):
            kind = MSO_SHAPE.OVAL
        elif rad > 0.5:
            kind = MSO_SHAPE.ROUNDED_RECTANGLE
        else:
            kind = MSO_SHAPE.RECTANGLE
        sh = s.shapes.add_shape(kind, E(x), E(y), E(w), E(h))
        sh.shadow.inherit = False
        if kind == MSO_SHAPE.ROUNDED_RECTANGLE:
            sh.adjustments[0] = min(0.5, rad / min(w, h))
        if it.get("hatch"):
            cols = it["hatch"]
            sh.fill.patterned()
            sh.fill.pattern = MSO_PATTERN.WIDE_UPWARD_DIAGONAL
            sh.fill.back_color.rgb = RGBColor.from_string(hexcolor(cols[0]))
            sh.fill.fore_color.rgb = RGBColor.from_string(hexcolor(cols[-1]))
        elif it.get("grad"):
            cols = re.findall(r"rgba?\([^)]+\)|#[0-9a-fA-F]{3,6}", it["grad"])
            if len(cols) >= 2:
                sh.fill.gradient()
                st = sh.fill.gradient_stops
                st[0].color.rgb = RGBColor.from_string(hexcolor(cols[0]))
                st[1].color.rgb = RGBColor.from_string(hexcolor(cols[-1]))
                m = re.search(r"(-?\d+(?:\.\d+)?)deg", it["grad"])
                sh.fill.gradient_angle = ((float(m.group(1)) - 90) % 360) if m else 90
            else:
                sh.fill.background()
        elif it.get("fill"):
            sh.fill.solid()
            sh.fill.fore_color.rgb = RGBColor.from_string(it["fill"]["hex"])
            set_alpha(sh.fill._xPr, it["fill"]["a"] * op)
        else:
            sh.fill.background()
        if uniform:
            sd = sides[0]
            sh.line.color.rgb = RGBColor.from_string(sd["c"]["hex"])
            sh.line.width = Pt(sd["w"] * PT_PX)
            set_alpha(sh.line._get_or_add_ln(), sd["c"]["a"] * op)
        else:
            no_line(sh)
        if it.get("rot"):
            sh.rotation = it["rot"]
        sh.name = "Box " + (it.get("cls") or "")
        sh.text_frame.text = ""
    if not uniform:
        # borders that differ by side: one thin bar per side that has one
        for i, sd in enumerate(sides):
            if not sd or sd["w"] <= 0 or not sd["c"] or sd["c"]["a"] <= 0:
                continue
            bw = sd["w"]
            bx, by, bw2, bh = [(x, y, w, bw), (x + w - bw, y, bw, h), (x, y + h - bw, w, bw), (x, y, bw, h)][i]
            b = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, E(bx), E(by), E(max(bw2, 0.5)), E(max(bh, 0.5)))
            b.shadow.inherit = False
            b.fill.solid()
            b.fill.fore_color.rgb = RGBColor.from_string(sd["c"]["hex"])
            set_alpha(b.fill._xPr, sd["c"]["a"] * op)
            no_line(b)
            b.name = "Border"


def add_line(s, it):
    (x1, y1), (x2, y2) = it["a"], it["b"]
    ln = s.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, E(x1), E(y1), E(x2), E(y2))
    ln.line.color.rgb = RGBColor.from_string(it["c"]["hex"])
    ln.line.width = Pt(max(0.25, it["w"] * PT_PX))
    set_alpha(ln.line._get_or_add_ln(), it["c"]["a"] * it.get("op", 1))
    if it.get("dash"):
        ln.line.dash_style = MSO_LINE_DASH_STYLE.DASH
    ln.name = "Line"


def img_source(src, deck):
    if src.startswith("data:"):
        head, b64 = src.split(",", 1)
        return io.BytesIO(base64.b64decode(b64) if ";base64" in head else unquote(b64).encode())
    p = urlparse(src)
    if p.scheme == "file":
        return unquote(p.path)
    return os.path.join(deck, unquote(src))


_SVG_CACHE = {}


def css_filter(im, spec):
    """Apply the CSS filter functions a deck uses on logos (invert, brightness, grayscale), in order.
    A white mark on a dark slide is `brightness(0) invert(1)`; without this the PPTX shows it in its
    original colours. Other functions are left out. Alpha is kept."""
    if not spec:
        return im
    im = im.convert("RGBA")
    rgb, a = im.convert("RGB"), im.getchannel("A")
    for fn, arg in re.findall(r"([a-z-]+)\(([^)]*)\)", spec):
        v = arg.strip()
        v = float(v[:-1]) / 100 if v.endswith("%") else float(v or 1)
        if fn == "invert":
            rgb = rgb.point(lambda c, v=v: int(round(c * (1 - v) + (255 - c) * v)))
        elif fn == "brightness":
            rgb = rgb.point(lambda c, v=v: max(0, min(255, int(round(c * v)))))
        elif fn == "grayscale":
            g = rgb.convert("L").convert("RGB")
            rgb = Image.blend(rgb, g, max(0.0, min(1.0, v)))
    out = rgb.convert("RGBA")
    out.putalpha(a)
    return out


def svg_png(src, w, h, deck, work, filt=None):
    """An SVG <img> to a transparent PNG with Chrome: drawn once at 800 px and cropped."""
    key = (src, round(w / max(h, 0.1), 3), filt)
    if key in _SVG_CACHE:
        return _SVG_CACHE[key]
    work = os.path.abspath(work)
    os.makedirs(work, exist_ok=True)
    n = len(_SVG_CACHE)
    page, png = os.path.join(work, f"svg-{n}.html"), os.path.join(work, f"svg-{n}.png")
    W = 800.0
    H = W * h / max(w, 0.1)
    if H > 800:
        H, W = 800.0, 800.0 * w / max(h, 0.1)
    fcss = ";filter:" + html.escape(filt) if filt else ""
    open(page, "w").write(f'<html><body style="margin:0;background:transparent">'
                          f'<img src="{html.escape(src)}" style="display:block;width:{W}px;height:{H}px;object-fit:contain{fcss}"></body></html>')
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                    "--window-size=1000,1000", "--default-background-color=00000000",
                    "--allow-file-access-from-files", f"--screenshot={png}", "file://" + page],
                   capture_output=True, timeout=120)
    if not os.path.exists(png):
        _SVG_CACHE[key] = None
        return None
    Image.open(png).crop((0, 0, int(round(W)), int(round(H)))).save(png)
    _SVG_CACHE[key] = png
    return png


def add_img(s, it, deck, work=None):
    if it.get("svgsrc"):
        png = svg_png(it["src"], it["w"], it["h"], deck, work or tempfile.mkdtemp(), it.get("filter"))
        if not png:
            return False
        pic = s.shapes.add_picture(png, E(it["x"]), E(it["y"]), E(it["w"]), E(it["h"]))
        pic.name = "Logo " + (it.get("alt") or "")
        return True
    srcf = img_source(it["src"], deck)
    x, y, w, h = it["x"], it["y"], it["w"], it["h"]
    try:
        im = Image.open(srcf)
        nw, nh = im.size
        if isinstance(srcf, io.BytesIO):
            srcf.seek(0)
        if it.get("filter"):
            buf = io.BytesIO()
            css_filter(im, it["filter"]).save(buf, "PNG")
            buf.seek(0)
            srcf = buf
        elif im.format not in ("PNG", "JPEG", "GIF", "BMP"):
            buf = io.BytesIO()
            im.convert("RGBA").save(buf, "PNG")
            buf.seek(0)
            srcf = buf
    except Exception:
        # not a raster Pillow can open: skip it here
        return False
    fit = it.get("fit") or "fill"
    pic = None
    if fit == "contain" and nw and nh:
        sc = min(w / nw, h / nh)
        pw, ph = nw * sc, nh * sc
        pic = s.shapes.add_picture(srcf, E(x + (w - pw) / 2), E(y + (h - ph) / 2), E(pw), E(ph))
    elif fit == "cover" and nw and nh:
        pic = s.shapes.add_picture(srcf, E(x), E(y), E(w), E(h))
        sc = max(w / nw, h / nh)
        cw, ch = (nw * sc - w) / (nw * sc), (nh * sc - h) / (nh * sc)
        pos = [float(v[:-1]) / 100 if v.endswith("%") else 0.5 for v in (it.get("pos") or "50% 50%").split()[:2]] + [0.5]
        pic.crop_left, pic.crop_right = cw * pos[0], cw * (1 - pos[0])
        pic.crop_top, pic.crop_bottom = ch * pos[1], ch * (1 - pos[1])
    else:
        pic = s.shapes.add_picture(srcf, E(x), E(y), E(w), E(h))
    pic.name = "Image " + (it.get("alt") or "")
    return True


def add_png(s, it):
    b = base64.b64decode(it["data"].split(",", 1)[1])
    im = Image.open(io.BytesIO(b))
    if im.getbbox() is None or (im.mode == "RGBA" and im.split()[-1].getbbox() is None):
        return
    pic = s.shapes.add_picture(io.BytesIO(b), E(it["x"]), E(it["y"]), E(it["w"]), E(it["h"]))
    pic.name = "Chart (curves)"


_FONTS = {}


def _measure(sz, bold):
    """Local Google Sans, to estimate line breaks the way Slides would."""
    k = (round(sz * 4), bold)
    if k not in _FONTS:
        from PIL import ImageFont
        fd = os.path.expanduser(os.environ.get("NOISIA_FONT_DIR", "~/Library/Fonts"))
        f = os.path.join(fd, "GoogleSans-Bold.ttf" if bold else "GoogleSans-Regular.ttf")
        _FONTS[k] = ImageFont.truetype(f, max(1, int(round(sz * 4)))) if os.path.exists(f) else None
    return _FONTS[k]


def est_lines(p, W):
    lines, cur = 1, 0.0
    for r in p.runs:
        if not r.font.size:
            continue
        f = _measure(r.font.size.pt, bool(r.font.bold))
        if f is None:
            return None
        for w in r.text.split(" "):
            lw = f.getlength(w + " ") / 4
            if cur + lw > W + 0.5 and cur > 0:
                lines, cur = lines + 1, lw
            else:
                cur += lw
    return lines


def widen(tb, p, it):
    """If the local metrics need more lines than Chrome drew, widen the box by up to 12%."""
    if p._p.findall(qn("a:br")):
        return
    W0 = tb.width / 12700.0
    for f in (1.0, 1.03, 1.06, 1.09, 1.12):
        n = est_lines(p, W0 * f)
        if n is None or n <= it["nl"]:
            if f > 1.0:
                extra = tb.width * (f - 1)
                if it.get("align") == "c":
                    tb.left = int(tb.left - extra / 2)
                elif it.get("align") == "r":
                    tb.left = int(tb.left - extra)
                tb.width = int(tb.width * f)
            return


ALIGN = {"l": PP_ALIGN.LEFT, "c": PP_ALIGN.CENTER, "r": PP_ALIGN.RIGHT}


def add_text(s, it):
    runs = it["runs"]
    # leading and trailing breaks and spaces are not text (e.g. the <br> after a chapter number)
    while runs and (runs[0].get("br") or not runs[0]["t"].strip()):
        runs = runs[1:]
    while runs and (runs[-1].get("br") or not runs[-1]["t"].strip()):
        runs = runs[:-1]
    if not runs:
        return
    runs = [dict(r) for r in runs]
    if not runs[0].get("br"):
        runs[0]["t"] = runs[0]["t"].lstrip()
    if not runs[-1].get("br"):
        runs[-1]["t"] = runs[-1]["t"].rstrip()
    tb = s.shapes.add_textbox(E(it["x"]), E(it["y"]), E(max(it["w"], 2)), E(max(it["h"], 2)))
    tf = tb.text_frame
    tf.word_wrap = not (it.get("svg") or it.get("single"))
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    # anchored to the middle: if Slides or PowerPoint measure the first line differently, the error splits
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf.paragraphs[0]
    p.alignment = ALIGN.get(it.get("align"), PP_ALIGN.LEFT)
    big = max((r["size"] for r in runs if not r.get("br")), default=16)
    if it.get("single"):
        p.line_spacing = 1.0
        c = it["y"] + it["h"] / 2
        tb.top, tb.height = E(c - big * 0.6), E(big * 1.2)
    else:
        p.line_spacing = round(max(0.6, it["lh"] / (big * 1.2)), 3)
    op = it.get("op", 1)
    text_all = []
    links = []
    prev_br = False
    for r in runs:
        if r.get("br"):
            p.add_line_break()
            prev_br = True
            continue
        t = r["t"]
        if prev_br:
            t = t.lstrip()
            prev_br = False
        if not t:
            continue
        run = p.add_run()
        run.text = t
        text_all.append(t)
        f = run.font
        f.name = FONT
        f.size = Pt(max(1, r["size"] * PT_PX))
        f.bold = r["w"] >= 600
        f.italic = bool(r.get("i"))
        if r.get("u"):
            f.underline = True
        rpr = run._r.get_or_add_rPr()
        if r.get("stroke") and r["stroke"].get("c") and (not r.get("c") or r["c"]["a"] < 0.05):
            # outline-only text (-webkit-text-stroke)
            ln = rpr.makeelement(qn("a:ln"), {"w": str(int(r["stroke"]["w"] * EMU_PX))})
            sf = ln.makeelement(qn("a:solidFill"), {})
            sf.append(sf.makeelement(qn("a:srgbClr"), {"val": r["stroke"]["c"]["hex"]}))
            ln.append(sf)
            rpr.insert(0, ln)
            rpr.insert(1, rpr.makeelement(qn("a:noFill"), {}))
        elif r.get("c"):
            f.color.rgb = RGBColor.from_string(r["c"]["hex"])
            set_alpha(rpr, r["c"]["a"] * op)
        if r.get("ls"):
            run._r.get_or_add_rPr().set("spc", str(int(round(r["ls"] * PT_PX * 100))))
        if r.get("link"):
            links.append((run, r["link"]))
    # links: with a single URL the link goes on the box, so the text keeps its colour in Slides and PowerPoint
    urls = {u for _, u in links}
    if len(urls) == 1:
        tb.click_action.hyperlink.address = urls.pop()
    else:
        for run, u in links:
            run.hyperlink.address = u
    if tf.word_wrap and it.get("nl", 1) > 1:
        widen(tb, p, it)
    if it.get("rot"):
        tb.rotation = it["rot"]
    tb.name = "Text " + "".join(text_all)[:40]


def build(data, index, out, plate_files, notes=None, work=None):
    deck = os.path.dirname(os.path.abspath(index))
    prs = Presentation()
    prs.slide_width, prs.slide_height = E(1920), E(1080)
    blank = prs.slide_layouts[6]
    stats = {"text": 0, "box": 0, "line": 0, "img": 0, "png": 0}
    for sd in data["slides"]:
        s = prs.slides.add_slide(blank)
        pf = plate_files.get(sd["n"])
        if pf:
            pic = s.shapes.add_picture(pf, 0, 0, E(1920), E(1080))
            pic.name = "Background"
        for it in sd["items"]:
            t = it["t"]
            try:
                if t == "box":
                    add_box(s, it)
                elif t == "text":
                    add_text(s, it)
                elif t == "line":
                    add_line(s, it)
                elif t == "img":
                    if not add_img(s, it, deck, os.path.join(work or ".", "svg")):
                        continue
                elif t == "png":
                    add_png(s, it)
                stats[t] += 1
            except Exception as ex:
                print(f"  slide {sd['n']}: could not draw a {t} ({ex})")
        if notes and str(sd["n"]) in notes:
            s.notes_slide.notes_text_frame.text = notes[str(sd["n"])]
    prs.save(out)
    return stats


def parse_range(spec, total):
    if not spec:
        return list(range(1, total + 1))
    res = []
    for part in spec.split(","):
        a, _, b = part.partition("-")
        res += list(range(int(a), int(b or a) + 1))
    return res


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("index")
    ap.add_argument("out")
    ap.add_argument("--slides")
    ap.add_argument("--notes", help="JSON {n: text} with speaker notes")
    ap.add_argument("--work", help="folder for the capture and the backgrounds (default: next to the output)")
    a = ap.parse_args(argv)
    work = a.work or os.path.join(os.path.dirname(os.path.abspath(a.out)), "_pptx_dom_work")
    os.makedirs(work, exist_ok=True)
    t0 = time.time()
    data = capture(a.index)
    total = len(data["slides"])
    only = parse_range(a.slides, total)
    data["slides"] = [sd for sd in data["slides"] if sd["n"] in only]
    json.dump(data, open(os.path.join(work, "capture-dom.json"), "w"), ensure_ascii=False)
    print(f"capture: {total} slides in {time.time() - t0:.0f} s")
    pl = plates(a.index, total, os.path.join(work, "plates"), only)
    print(f"backgrounds: {len(pl)} in {time.time() - t0:.0f} s")
    notes = json.load(open(a.notes)) if a.notes else None
    st = build(data, a.index, a.out, pl, notes, work)
    print(f"PPTX: {a.out} · {os.path.getsize(a.out) / 1e6:.1f} MB · {st} · {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main()
