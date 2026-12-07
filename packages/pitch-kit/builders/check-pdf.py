#!/usr/bin/env python3
"""
check-pdf.py: revisa el PDF exportado contra su HTML. Lo que el render en pantalla no ve.

    python3 builders/check-pdf.py <deck>.pdf --html <deck-dir>/index.html [--layout qa_layout.json]
                                  [--allow-links ligas.txt] [--skip ligas,fondos,tamaños,portadas]
    python3 builders/check-pdf.py <deck>.pdf --html <deck-dir>/index.html --goto

En un caso las ligas de las citas murieron en el PDF entregado: el HTML las tenía, el aligerado del
PDF las tiró. En otro, todas las slides salieron sin su fondo. Revisa:

1. **Páginas:** tantas como slides.
2. **Ligas:** cada `<a href="http…">` de una slide sigue en su página del PDF (`page.get_links()`),
   y cada liga interna (`href="#pNN"` o `#id`) llega a la página de su destino. Una liga interna
   que Chrome escribió como destino con nombre se acepta si resuelve; `--goto` las reescribe como
   GoTo con número de página (algunos visores no siguen los destinos con nombre) y guarda el PDF
   en su lugar con `garbage=4`.
   Ojo al aligerar un PDF con PyMuPDF: `show_pdf_page` y rasterizar una página tiran las ligas;
   `insert_pdf` y guardar con `garbage=4` las conservan (lo prueba `tests/test_check_pdf.py`).
3. **Fondos:** con --layout (el JSON de `qa-layout.py --json`), cada slide que en el HTML tiene un
   fondo a sangre lleva en su página una imagen que cubre al menos el 90% de la hoja. Sin
   --layout, se marca la página sin imagen a sangre cuando la mayoría sí la tiene.
4. **Tamaños:** la tabla de tamaños de texto de las páginas de contenido, leída de los spans del
   PDF y llevada al lienzo de 1920, y los tamaños fuera de la escala del engine (la misma de
   `qa-layout.py`) con más de --stray spans (3). Se reporta como aviso: en el PDF el texto de una
   gráfica SVG, que escala con su viewBox, no se distingue del texto de la slide, así que la
   compuerta de tamaños es la de `qa-layout.py` sobre el DOM. `--strict-sizes` lo vuelve falla.
5. **Portada y subportadas a resolución:** con --layout, la imagen principal de una portada o
   subportada no baja en el PDF de min(su tamaño original, 1,5 × su tamaño en la slide). Hoy
   `build-pdf.mjs` no comprime; esto atrapa a un aligerado posterior que la reduzca.

Salidas: --allow-links (una URL o prefijo por renglón que puede faltar, p. ej. una liga que el
cliente pidió quitar), --skip para apagar una revisión entera. Sale con 1 si algo falla. Necesita
PyMuPDF (`pip install pymupdf`).
"""
import argparse, html, importlib.util, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))


def _qa_layout():
    spec = importlib.util.spec_from_file_location("qa_layout", os.path.join(HERE, "qa-layout.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def slides_html(src):
    out = []
    for m in re.finditer(r"<section\b([^>]*)>(.*?)</section>", src, flags=re.S | re.I):
        if re.search(r'class="[^"]*\bslide\b', m.group(1)):
            out.append((m.group(1), m.group(2)))
    return out


def expected_links(src):
    """Per slide (0-based): (set of external URLs, set of target page indexes, set of unresolved #ids)."""
    secs = slides_html(src)
    ids = {}
    for i, (attrs, body) in enumerate(secs):
        for x in re.findall(r'\bid="([^"]+)"', attrs + body):
            ids.setdefault(x, i)
    out = []
    for attrs, body in secs:
        ext, internal, bad = set(), set(), set()
        for href in re.findall(r'<a\b[^>]*href="([^"]+)"', body, flags=re.I):
            href = html.unescape(href).strip()
            if href.startswith(("http://", "https://", "mailto:")):
                ext.add(href)
            elif href.startswith("#") and len(href) > 1:
                t = href[1:]
                if t in ids:
                    internal.add(ids[t])
                elif re.fullmatch(r"\d{1,3}", t) and 1 <= int(t) <= len(secs):
                    internal.add(int(t) - 1)
                else:
                    bad.add(href)
        out.append((ext, internal, bad))
    return out


def norm_url(u):
    """Chrome writes a URL percent-encoded; the HTML may carry it raw (é, espacios, &amp;)."""
    from urllib.parse import unquote
    return unquote(html.unescape(u)).rstrip("/")


def check_links(doc, expect, allow=()):
    import fitz
    fails = []
    for i, page in enumerate(doc):
        if i >= len(expect):
            break
        ext, internal, bad = expect[i]
        links = page.get_links()
        uris = {norm_url(l.get("uri", "")) for l in links if l.get("kind") == fitz.LINK_URI}
        pages = {l.get("page") for l in links if l.get("kind") in (fitz.LINK_GOTO, fitz.LINK_NAMED) and l.get("page", -1) is not None and l.get("page", -1) >= 0}
        for u in sorted(ext):
            if norm_url(u) not in uris and not any(u.startswith(a) for a in allow):
                fails.append(f"página {i + 1}: la liga {u[:90]} no está en el PDF")
        for t in sorted(internal - pages):
            fails.append(f"página {i + 1}: la liga interna a la slide {t + 1} no está en el PDF")
        for b in sorted(bad):
            fails.append(f"página {i + 1}: liga {b} sin destino en el deck")
    return fails


def to_goto(doc):
    """Named destinations written by Chrome become GoTo links with a page number."""
    import fitz
    n = 0
    for page in doc:
        for l in page.get_links():
            if l.get("kind") == fitz.LINK_NAMED and l.get("page", -1) is not None and l.get("page", -1) >= 0:
                page.delete_link(l)
                page.insert_link({"kind": fitz.LINK_GOTO, "from": l["from"], "page": l["page"],
                                  "to": fitz.Point(0, 0), "zoom": 0})
                n += 1
    return n


def full_bleed(page, share=0.9):
    area = page.rect.width * page.rect.height
    for img in page.get_images(full=True):
        for r in page.get_image_rects(img[0]):
            x = r & page.rect
            if x.width * x.height >= share * area:
                return True
    return False


def check_backgrounds(doc, layout=None):
    pages = [full_bleed(p) for p in doc]
    fails = []
    if layout:
        for s in layout.get("slides", []):
            i = s["n"] - 1
            if s.get("bg") and i < len(pages) and not pages[i]:
                fails.append(f"página {i + 1} ({s.get('label', '')}): la slide tiene fondo y la página no")
    elif sum(pages) > len(pages) / 2:
        fails += [f"página {i + 1}: sin imagen a sangre, cuando {sum(pages)} de {len(pages)} la tienen"
                  for i, ok in enumerate(pages) if not ok]
    return fails


def pdf_sizes(doc, kinds=None):
    """{size_px: [(page, text)]} for content pages, at the 1920 canvas."""
    out = {}
    for i, page in enumerate(doc):
        if kinds and i < len(kinds) and kinds[i] != "body":
            continue
        k = 1920 / page.rect.width
        for b in page.get_text("dict")["blocks"]:
            for line in b.get("lines", []):
                for sp in line["spans"]:
                    t = sp["text"].strip()
                    if t:
                        out.setdefault(round(sp["size"] * k * 2) / 2, []).append((i + 1, t[:40]))
    return out


def check_sizes(doc, kinds=None, stray=3):
    scale = _qa_layout().engine_scale()
    table = pdf_sizes(doc, kinds)
    fails = []
    for size, where in sorted(table.items()):
        if any(abs(size - x) <= 0.5 for x in scale):
            continue
        if len(where) > stray:
            pages = sorted({p for p, _ in where})
            fails.append(f"texto a {size:g}px fuera de la escala del engine: {len(where)} spans en páginas "
                         f"{', '.join(map(str, pages[:10]))} (p. ej. «{where[0][1]}»)")
    return fails, table


def check_covers(doc, layout, factor=1.5):
    fails = []
    for s in layout.get("slides", []):
        if s.get("kind") not in ("cover", "subcover") or not s.get("imgs"):
            continue
        i = s["n"] - 1
        if i >= len(doc):
            continue
        shown_w, _, nat_w, _ = s["imgs"][0]
        need = min(nat_w, factor * shown_w) * 0.98
        page = doc[i]
        k = 1920 / page.rect.width
        best = 0
        for img in page.get_images(full=True):
            for r in page.get_image_rects(img[0]):
                if abs(r.width * k - shown_w) <= 0.1 * shown_w:
                    best = max(best, img[2])
        if best and best < need:
            fails.append(f"página {i + 1} ({s.get('label', '')}): la imagen principal quedó a {best}px de ancho; "
                         f"no baja de {need:.0f}px (su original o 1,5 × lo que ocupa)")
    return fails


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("pdf")
    ap.add_argument("--html", required=True)
    ap.add_argument("--layout", help="JSON de qa-layout.py --json")
    ap.add_argument("--allow-links", help="URLs o prefijos que pueden faltar, uno por renglón")
    ap.add_argument("--skip", default="", help="ligas, fondos, tamaños, portadas")
    ap.add_argument("--stray", type=int, default=3)
    ap.add_argument("--strict-sizes", action="store_true", help="los tamaños fuera de escala en el PDF fallan")
    ap.add_argument("--goto", action="store_true", help="reescribe las ligas internas con nombre como GoTo y guarda")
    a = ap.parse_args(argv)
    try:
        import fitz
    except ImportError:
        print("check-pdf: falta PyMuPDF (pip install pymupdf)")
        return 2
    with open(a.html, encoding="utf-8") as fh:
        src = fh.read()
    doc = fitz.open(a.pdf)
    if a.goto:
        n = to_goto(doc)
        if n:
            tmp = a.pdf + ".tmp"
            doc.save(tmp, garbage=4, deflate=True)
            doc.close()
            os.replace(tmp, a.pdf)
            doc = fitz.open(a.pdf)
        print(f"check-pdf: {n} liga(s) interna(s) pasadas a GoTo")
    layout = None
    if a.layout:
        with open(a.layout, encoding="utf-8") as fh:
            layout = json.load(fh)
    kinds = [s.get("kind", "body") for s in layout["slides"]] if layout else None
    skip = {s.strip() for s in a.skip.split(",") if s.strip()}
    allow = []
    if a.allow_links:
        with open(a.allow_links, encoding="utf-8") as fh:
            allow = [l.strip() for l in fh if l.strip() and not l.startswith("#")]
    fails = []
    n_slides = len(slides_html(src))
    if len(doc) != n_slides:
        fails.append(f"el PDF tiene {len(doc)} páginas y el deck {n_slides} slides")
    if "ligas" not in skip:
        fails += check_links(doc, expected_links(src), allow)
    if "fondos" not in skip:
        fails += check_backgrounds(doc, layout)
    if "tamaños" not in skip:
        f, table = check_sizes(doc, kinds, a.stray)
        if a.strict_sizes:
            fails += f
        else:
            for x in f:
                print(f"check-pdf: aviso · {x}")
        print("tamaños en el PDF, páginas de contenido (px: spans): " +
              ", ".join(f"{s:g}: {len(w)}" for s, w in sorted(table.items())))
    if "portadas" not in skip and layout:
        fails += check_covers(doc, layout)
    for f in fails:
        print(f"check-pdf: {f}")
    print(f"check-pdf: {len(fails)} problema(s)" if fails else f"check-pdf: limpio · {len(doc)} páginas")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
