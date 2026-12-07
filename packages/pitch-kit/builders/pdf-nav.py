#!/usr/bin/env python3
"""
pdf-nav.py: deja el PDF exportado listo para mandar. Ligas internas que siguen todos los visores
y un peso que pasa por el conector de Drive, sin bajar la portada ni las subportadas.

    python3 builders/pdf-nav.py <deck>.pdf --html <deck-dir>/index.html [--max-mb 7] [--out otro.pdf]
                                [--no-compress]

`build-pdf.mjs` lo corre solo después de exportar (con `PDF_NAV=0` no). Dos pasos:

1. **Ligas internas a GoTo.** Chrome escribe cada `<a href="#pNN">` como destino con nombre y
   algunos visores no lo siguen. Aquí pasan a GoTo con número de página: las tarjetas del índice
   a su subportada, la lista de una subportada a sus slides, el logo del header al índice
   (`snippets.homelink`), un "Ver página N" a su página. Después cuenta las ligas de cada página
   contra el HTML (`check-pdf.py`) y sale con 1 si alguna se perdió.
2. **Peso.** Solo si el PDF pasa de `--max-mb` (7 por omisión; el conector de Drive se atora arriba
   de 7,2). Las imágenes opacas de más de 25 KB pasan a JPEG, de nivel en nivel, desde el original
   cada vez, hasta quedar abajo del tope. Nunca bajan de 1,5 × el ancho al que se muestran
   (px a 1920). No se tocan: la imagen principal de la portada y de cada subportada
   (`data-kind="cover"`/`"subcover"`, o la primera slide), las imágenes con transparencia (un logo
   o un recorte se ensucia al aplanarlo) ni una imagen que no baja de peso. Un fondo difuminado
   que se muestra a más de 2,5 × su tamaño va a calidad 88 para que no salgan bloques.

Guarda con `garbage=4` y `deflate`: así las ligas se quedan (lo prueba tests/test_pdf_nav.py).
Necesita PyMuPDF y Pillow.
"""
import argparse, importlib.util, io, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
# (ancho mínimo en px, calidad JPEG): de lo más fino a lo más ligero
LEVELS = [(1600, 82), (1400, 74), (1200, 66), (1000, 58), (800, 50), (640, 44)]
SHARP = 1.5          # nunca bajo 1,5 × lo que la imagen ocupa en la slide
PROTECT_PX = 1200    # la imagen principal de una portada o subportada: la más ancha de su página, desde este ancho
MIN_BYTES = 25000


def _check_pdf():
    spec = importlib.util.spec_from_file_location("check_pdf", os.path.join(HERE, "check-pdf.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def protected_pages(src):
    """0-based pages whose main image is never recompressed: cover and subcovers."""
    secs = _check_pdf().slides_html(src)
    out = set()
    for i, (attrs, _) in enumerate(secs):
        k = re.search(r'data-kind="([^"]*)"', attrs)
        kind = k.group(1) if k else ("cover" if i == 0 else "")
        if kind in ("cover", "subcover"):
            out.add(i)
    return out


def shown_px(doc):
    """{xref: widest width at which the image is shown, in px of the 1920 canvas}."""
    out = {}
    for page in doc:
        k = 1920 / page.rect.width
        for img in page.get_images(full=True):
            for r in page.get_image_rects(img[0]):
                out[img[0]] = max(out.get(img[0], 0), r.width * k)
    return out


def protected_images(doc, pages):
    """The widest image (>= PROTECT_PX) of each protected page, and its soft mask."""
    out = set()
    for p in pages:
        if p >= len(doc):
            continue
        imgs = [i for i in doc[p].get_images(full=True) if i[2] >= PROTECT_PX]
        if imgs:
            main = max(imgs, key=lambda i: i[2])
            out.add(main[0])
            if main[1]:
                out.add(main[1])
    return out


def target_width(level_w, shown, natural):
    """Never below SHARP × the shown width, never above the original."""
    return min(natural, max(level_w, round(shown * SHARP)))


def compress(doc, keep, level):
    """Re-encode opaque raster images in place at `level` (width, quality). Returns bytes saved."""
    import fitz
    from PIL import Image
    w_min, q = level
    shown = shown_px(doc)
    saved = 0
    for x in range(1, doc.xref_length()):
        try:
            if doc.xref_get_key(x, "Subtype")[1] != "/Image" or x in keep:
                continue
            if doc.xref_get_key(x, "SMask")[1] != "null" or doc.xref_get_key(x, "Mask")[1] != "null":
                continue                                   # transparency stays as it is
            raw = doc.xref_stream_raw(x)
            if len(raw) < MIN_BYTES or x not in shown:
                continue
            pix = fitz.Pixmap(doc, x)
            if pix.alpha:
                continue
            if pix.n != 3:
                pix = fitz.Pixmap(fitz.csRGB, pix)
            im = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            w = target_width(w_min, shown[x], im.width)
            qq = 88 if shown[x] > 2.5 * im.width else q   # a blurred background stretched to the slide
            if w < im.width:
                im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=qq, optimize=True, progressive=True)
            b = buf.getvalue()
            if len(b) >= len(raw):
                continue
            doc.update_stream(x, b, new=True, compress=False)
            for k, v in (("Filter", "/DCTDecode"), ("DecodeParms", "null"), ("Width", str(im.width)),
                         ("Height", str(im.height)), ("ColorSpace", "/DeviceRGB"), ("BitsPerComponent", "8")):
                doc.xref_set_key(x, k, v)
            saved += len(raw) - len(b)
        except Exception:   # an exotic image stays as Chrome wrote it
            continue
    return saved


def save(doc, path):
    kw = dict(garbage=4, deflate=True, deflate_fonts=True)
    try:
        doc.save(path, use_objstms=True, **kw)
    except TypeError:       # older PyMuPDF
        doc.save(path, **kw)


def run(pdf, src, out=None, max_mb=7.0, do_compress=True, log=print):
    """GoTo links, then compress only above max_mb. Returns (link failures, final size in MB, level or None)."""
    import fitz
    cp = _check_pdf()
    out = out or pdf
    tmp = out + ".nav.tmp"
    doc = fitz.open(pdf)
    n = cp.to_goto(doc)
    save(doc, tmp)
    doc.close()
    log(f"pdf-nav: {n} liga(s) interna(s) pasadas a GoTo")
    level_used = None
    size = os.path.getsize(tmp) / 1e6
    if do_compress and size > max_mb:
        keep_pages = protected_pages(src)
        for level in LEVELS:
            doc = fitz.open(tmp)
            keep = protected_images(doc, keep_pages)
            compress(doc, keep, level)
            trial = out + ".cmp.tmp"
            save(doc, trial)
            doc.close()
            size = os.path.getsize(trial) / 1e6
            level_used = level
            if size <= max_mb or level == LEVELS[-1]:
                os.replace(trial, tmp)
                break
            os.remove(trial)
        log(f"pdf-nav: comprimido a {size:.1f} MB (imágenes desde {level_used[0]} px, calidad {level_used[1]}; "
            f"portada y subportadas intactas)")
        if size > max_mb:
            log(f"pdf-nav: aviso · sigue arriba de {max_mb:g} MB; revisa las imágenes más pesadas")
    os.replace(tmp, out)
    doc = fitz.open(out)
    fails = cp.check_links(doc, cp.expected_links(src))
    doc.close()
    return fails, size, level_used


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("pdf")
    ap.add_argument("--html", required=True)
    ap.add_argument("--out", help="escribe aquí en vez de sobre el PDF")
    ap.add_argument("--max-mb", type=float, default=7.0)
    ap.add_argument("--no-compress", action="store_true")
    a = ap.parse_args(argv)
    try:
        import fitz  # noqa: F401
        from PIL import Image  # noqa: F401
    except ImportError:
        print("pdf-nav: falta PyMuPDF o Pillow (pip install pymupdf pillow); el PDF queda como lo dejó Chrome")
        return 2
    with open(a.html, encoding="utf-8") as fh:
        src = fh.read()
    if a.out and os.path.abspath(a.out) != os.path.abspath(a.pdf):
        shutil.copyfile(a.pdf, a.out)
    fails, size, _ = run(a.out or a.pdf, src, max_mb=a.max_mb, do_compress=not a.no_compress)
    for f in fails:
        print(f"pdf-nav: {f}")
    print(f"pdf-nav: {len(fails)} liga(s) perdida(s)" if fails else f"pdf-nav: limpio · {size:.1f} MB")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
