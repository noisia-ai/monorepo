#!/usr/bin/env python3
"""
qa-layout.py: mide el deck en Chrome headless y falla si una slide deja huecos, se sale de su
marco o trae gráficas que no llenan su caja.

    python3 builders/qa-layout.py <deck-dir>/index.html [--gap 80] [--fill 0.85]
                                  [--sizes layout_sizes.json] [--json qa_layout.json]

qa-render.py mira tinta en el borde del canvas; no ve un hueco a media slide ni una gráfica chica
dentro de su panel. Un V01 se rechazó por eso ("huecos", "gráficas que llenen su caja"); el V02
salió con este script en 0/0/0. Revisa, en cada slide:

1. **Huecos en la slide:** franjas verticales vacías de más de --gap px (80 por omisión) entre el
   encabezado y el footer. Cuenta como tinta lo que se ve: texto, svg, img, tablas, y cualquier caja
   con fondo o borde.
2. **Huecos en un panel:** lo mismo dentro de cada caja con fondo o borde de más de 160 px de alto,
   medido dentro de su padding.
3. **Se sale:** tinta por debajo del borde superior del footer o fuera del marco a los lados.
4. **Gráficas que no llenan:** cada `.cslot` (la caja dedicada a una gráfica, `CHARTS.md`) mide qué
   parte de su ancho y su alto ocupa lo que su `<svg>` dibuja, no su caja: un viewBox de otra
   proporción queda chico dentro de un svg al 100%. Por debajo de --fill (0.85) se marca.

Las portadas (la slide o un elemento suyo con "cover" en la clase) y las slides oscuras no se revisan por huecos: el aire es
parte del diseño. Una slide o un elemento con `data-qa="skip"` sale de la revisión, y un elemento
decorativo que sangra a propósito lleva `data-qa="decor"`. Ponlo con motivo, no para pasar.

Con --sizes escribe el tamaño real de cada `.cslot` (`{"<data-label>:<data-slot>": [ancho, alto]}`)
para una segunda pasada del builder que dibuje cada SVG a su caja exacta, en vez de estirarlo.

Sale con 1 si encuentra algo, 2 si no pudo medir. Necesita Chrome (CHROME_PATH para otra ruta).
"""
import argparse, html, json, os, re, subprocess, sys

CHROME = os.environ.get("CHROME_PATH", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")

MEASURE = r"""
<style>deck-stage > section { visibility: visible !important; opacity: 1 !important; }</style>
<script>
window.addEventListener('load', () => setTimeout(() => {
  const GAP = __GAP__, out = {sizes: {}, gaps: [], panel_gaps: [], overflow: [], fill: []};
  const skip = e => e.closest('[data-qa="skip"],[data-qa="decor"]');
  const filled = c => c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c);
  const box = cs => cs.backgroundImage !== 'none' || filled(cs.backgroundColor) ||
    ['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none');
  const inked = e => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    if (['SVG', 'svg', 'IMG', 'CANVAS', 'VIDEO', 'TABLE', 'PICTURE'].includes(e.tagName)) return true;
    for (const n of e.childNodes) if (n.nodeType === 3 && n.textContent.trim()) return true;
    return box(cs);
  };
  const name = e => (e.getAttribute('class') || e.tagName.toLowerCase()).slice(0, 48);
  document.querySelectorAll('section.slide').forEach((sec, i) => {
    const L = sec.getAttribute('data-label') || String(i + 1);
    const sr = sec.getBoundingClientRect(), k = sr.width / 1920 || 1;
    const Y = r => [(r.top - sr.top) / k, (r.bottom - sr.top) / k];
    sec.querySelectorAll('.cslot').forEach((c, j) => {
      const id = L + ':' + (c.dataset.slot || j + 1);
      out.sizes[id] = [c.clientWidth, c.clientHeight];
      const s = c.querySelector('svg');
      if (s) {
        // The drawing, not the svg's viewport: an 800×200 viewBox in a 400×400 slot fills its whole
        // box as an element but draws only 400×100. Union of what the svg actually paints.
        const cr = c.getBoundingClientRect(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        s.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,text,image,use').forEach(g => {
          const r = g.getBoundingClientRect(); if (r.width < 0.5 && r.height < 0.5) return;
          x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
        });
        const r = x1 > x0 ? { width: x1 - x0, height: y1 - y0 } : s.getBoundingClientRect();
        out.fill.push([L, c.dataset.slot || String(j + 1), +(Math.min(1, r.width / cr.width)).toFixed(2), +(Math.min(1, r.height / cr.height)).toFixed(2)]);
      }
    });
    if (sec.dataset.qa === 'skip') return;
    const frame = sec.querySelector('.frame'), hd = sec.querySelector('.slide-header'), ft = sec.querySelector('.slide-footer');
    if (!frame || !hd || !ft) return;
    const fcs = getComputedStyle(frame), fr = frame.getBoundingClientRect();
    const left = (fr.left - sr.left) / k + parseFloat(fcs.paddingLeft), right = (fr.right - sr.left) / k - parseFloat(fcs.paddingRight);
    const top = Y(hd.getBoundingClientRect())[1], bot = Y(ft.getBoundingClientRect())[0];
    const cover = /cover/.test(sec.className) || !!sec.querySelector('[class*="cover"]'), dark = sec.classList.contains('dark');
    const ink = [];
    frame.querySelectorAll('*').forEach(e => {
      if (e.closest('.slide-header') || e.closest('.slide-footer') || skip(e)) return;
      if (e.parentElement && e.parentElement.closest('svg')) return;
      if (!inked(e)) return;
      const r = e.getBoundingClientRect(); if (r.height < 2 || r.width < 2) return;
      const [a, b] = Y(r), x0 = (r.left - sr.left) / k, x1 = (r.right - sr.left) / k;
      ink.push([a, b, e]);
      if (!cover && (b > bot + 4 || x0 < left - 4 || x1 > right + 4))
        out.overflow.push([L, name(e), Math.round(Math.max(b - bot, left - x0, x1 - right))]);
    });
    if (cover || dark) return;
    const holes = (iv, from, to) => {
      iv.sort((p, q) => p[0] - q[0]); let cur = from; const g = [];
      for (const [a, b] of iv) { if (a - cur > GAP) g.push([Math.round(cur), Math.round(a)]); cur = Math.max(cur, b); }
      if (to - cur > GAP) g.push([Math.round(cur), Math.round(to)]);
      return g;
    };
    const g = holes(ink.map(([a, b]) => [a, b]), top, bot);
    if (g.length) out.gaps.push([L, g]);
    ink.forEach(([a, b, p]) => {
      if (b - a < 160 || p.tagName === 'svg' || p.tagName === 'IMG' || !box(getComputedStyle(p))) return;
      const cs = getComputedStyle(p), pa = a + parseFloat(cs.paddingTop) / 1, pb = b - parseFloat(cs.paddingBottom);
      const kids = ink.filter(([, , e]) => e !== p && p.contains(e)).map(([x, y]) => [x, y]);
      if (!kids.length) return;
      holes(kids, pa, pb).forEach(([x, y]) => out.panel_gaps.push([L, name(p), x, y]));
    });
  });
  const pre = document.createElement('pre'); pre.id = '__qa_layout'; pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
}, 1500));
</script>"""


def measure(index, gap):
    deck = os.path.dirname(os.path.abspath(index))
    with open(index, encoding="utf-8") as fh:
        src = fh.read()
    probe = MEASURE.replace("__GAP__", str(gap))
    tmp = os.path.join(deck, "_qa_layout.html")
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(src.replace("</body>", probe + "</body>") if "</body>" in src else src + probe)
    try:
        dom = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                              "--window-size=1920,1080", "--force-device-scale-factor=1",
                              "--virtual-time-budget=15000", "--run-all-compositor-stages-before-draw",
                              "--dump-dom", "file://" + tmp],
                             capture_output=True, text=True, timeout=240).stdout
    finally:
        os.remove(tmp)
    m = re.search(r'<pre id="__qa_layout">(.*?)</pre>', dom, re.S)
    return json.loads(html.unescape(m.group(1))) if m else None


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("index")
    ap.add_argument("--gap", type=int, default=80)
    ap.add_argument("--fill", type=float, default=0.85)
    ap.add_argument("--sizes", help="escribe aquí el tamaño de cada .cslot")
    ap.add_argument("--json", help="escribe aquí la medición completa")
    a = ap.parse_args(argv)
    if not os.path.exists(CHROME):
        print(f"qa-layout: no encontré Chrome en {CHROME}; usa CHROME_PATH")
        return 2
    out = measure(a.index, a.gap)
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
    bad_fill = [f for f in out["fill"] if f[2] < a.fill or f[3] < a.fill]
    print(f"huecos de más de {a.gap} px en la slide: {len(out['gaps'])}")
    for L, g in out["gaps"]:
        print(f"  slide {L}: " + ", ".join(f"{x}→{y} px" for x, y in g))
    print(f"huecos dentro de paneles: {len(out['panel_gaps'])}")
    for L, cls, x, y in out["panel_gaps"][:40]:
        print(f"  slide {L} · {cls}: {x}→{y} px")
    print(f"se sale del marco o baja al footer: {len(out['overflow'])}")
    for L, cls, d in out["overflow"][:40]:
        print(f"  slide {L} · {cls}: {d} px")
    print(f"gráficas que no llenan su caja (< {a.fill:.0%}): {len(bad_fill)}")
    for L, slot, w, h in bad_fill:
        print(f"  slide {L} · {slot}: ancho {w:.0%}, alto {h:.0%}")
    n = len(out["gaps"]) + len(out["panel_gaps"]) + len(out["overflow"]) + len(bad_fill)
    print("qa-layout: limpio" if not n else f"qa-layout: {n} problema(s)")
    return 1 if n else 0


if __name__ == "__main__":
    sys.exit(main())
