#!/usr/bin/env python3
"""
cover-fade.py: arma la portada a sangre de un estudio con el fundido a blanco horneado en la imagen,
y comprueba que detrás del texto quede blanco.

    python3 builders/cover-fade.py <imagen-3x2> <salida.jpg> [--from 0.36] [--to 0.68]
                                   [--copy x0,y0,x1,y1 …]

Es la receta de LAYOUTS.md ("Recipe for a study image as full-bleed background"): el cliente pidió
dos veces que la portada "se funda con el fondo", y en un caso se fingió con dos div de degradado
encima, que no es lo que pide la receta. Este script:

1. pone la imagen horizontal a la altura del canvas (1080 px), pegada a la derecha, sin recortarla
   al canvas; si es más ancha que 16:9, recorta lo que sobra a la izquierda;
2. funde a blanco con un smoothstep de --from a --to del ancho (36% a 68% por omisión): a la
   izquierda de --from es blanco, a la derecha de --to es la imagen;
3. mide la luminancia (0 a 1) en cada caja de texto --copy (x0,y0,x1,y1 en px del canvas) y falla si
   el percentil 1 baja de 0.98. Pasa las cajas reales del título y la bajada: sin --copy mide solo
   la franja izquierda hasta --from, que es blanca por construcción.

La salida es un JPEG opaco de 1920 × 1080: sin alfa, el aligerado del PDF sí lo puede recomprimir.
Va en la slide como `<img class="bg">` a sangre, con `atmos plain`. Sale con 1 si una caja no
queda blanca. Necesita Pillow.
"""
import argparse, sys
from PIL import Image

W, H = 1920, 1080


def smooth(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


def compose(img, start=0.36, end=0.68):
    img = img.convert("RGB")
    w = round(img.width * H / img.height)
    img = img.resize((w, H), Image.LANCZOS)
    if w > W:
        img = img.crop((w - W, 0, w, H))
        w = W
    canvas = Image.new("RGB", (W, H), "white")
    canvas.paste(img, (W - w, 0))
    ramp = bytes(round(255 * smooth((x / (W - 1) - start) / (end - start))) for x in range(W))
    mask = Image.frombytes("L", (W, 1), ramp).resize((W, H))
    return Image.composite(canvas, Image.new("RGB", (W, H), "white"), mask)


def luminance_p1(img, box):
    """1st percentile of relative luminance (0-1) inside box."""
    hist = img.crop(box).convert("L").histogram()
    total, seen = sum(hist), 0
    for v, n in enumerate(hist):
        seen += n
        if seen >= 0.01 * total:
            return v / 255
    return 1.0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("image")
    ap.add_argument("out")
    ap.add_argument("--from", dest="start", type=float, default=0.36)
    ap.add_argument("--to", dest="end", type=float, default=0.68)
    ap.add_argument("--copy", action="append", default=[],
                    help="caja de texto x0,y0,x1,y1 en px del canvas; se repite")
    a = ap.parse_args(argv)
    if not 0 <= a.start < a.end <= 1:
        sys.exit("cover-fade: --from tiene que ser menor que --to, entre 0 y 1")
    boxes = [tuple(int(v) for v in c.split(",")) for c in a.copy] or [(110, 90, int(a.start * W), 990)]
    with Image.open(a.image) as src:
        out = compose(src, a.start, a.end)
    out.save(a.out, quality=88, optimize=True)
    bad = 0
    for box in boxes:
        lum = luminance_p1(out, box)
        ok = lum >= 0.98
        bad += not ok
        print(f"cover-fade: caja {box}: luminancia p1 {lum:.3f} {'ok' if ok else 'BAJA, mueve --from/--to a la derecha o acorta la caja'}")
    print(f"cover-fade: {a.out} 1920 × 1080, fundido de {a.start:.0%} a {a.end:.0%}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
