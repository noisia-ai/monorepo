// capture-dom.js: injected by build-pptx-dom.py into a copy of a kit deck's index.html. Walks every
// section.slide at 1920x1080 (deck-stage with noscale) and leaves in a <pre> a JSON of what is
// drawn, in paint order: boxes, text with its runs, images and SVG charts (native or as PNG layers).
(() => {
  const W = 1920;
  const filled = c => c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c);
  const px = v => parseFloat(v) || 0;
  const INLINE = new Set(['inline', 'contents']);
  const GRAPH = 'rect,line,circle,ellipse,text,path,polyline,polygon,image,use';

  function rgba(c) {
    const m = c && c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
    return { hex: p.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join(''), a: p.length > 3 ? p[3] : 1 };
  }

  function visible(cs) {
    return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity !== 0;
  }

  function rotation(cs) {
    const t = cs.transform;
    if (!t || t === 'none') return 0;
    const m = t.match(/matrix\(([^)]+)\)/);
    if (!m) return 0;
    const [a, b] = m[1].split(',').map(Number);
    const deg = Math.atan2(b, a) * 180 / Math.PI;
    return Math.abs(deg) < 0.5 ? 0 : deg;
  }

  async function rasterSvg(clone, w, h) {
    clone.setAttribute('width', w);
    clone.setAttribute('height', h);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const s = new XMLSerializer().serializeToString(clone);
    const img = new Image();
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(s)));
    try { await img.decode(); } catch (e) { return null; }
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w * 2));
    cv.height = Math.max(1, Math.round(h * 2));
    const g = cv.getContext('2d');
    g.scale(2, 2);
    g.drawImage(img, 0, 0, w, h);
    return cv.toDataURL('image/png');
  }

  // Copies computed styles onto the clone, so the detached SVG looks the same outside the page.
  const SVGPROPS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray',
    'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor',
    'dominant-baseline', 'visibility', 'display'];
  function inlineStyles(src, dst) {
    const a = [src, ...src.querySelectorAll('*')], b = [dst, ...dst.querySelectorAll('*')];
    a.forEach((e, i) => {
      const cs = getComputedStyle(e), color = cs.color;
      const st = SVGPROPS.map(p => {
        let v = cs.getPropertyValue(p);
        if (v === 'currentcolor' || v === 'currentColor') v = color;
        return v ? `${p}:${v}` : '';
      }).filter(Boolean).join(';');
      b[i].setAttribute('style', st);
    });
    return b;
  }

  async function capture() {
    const stage = document.querySelector('deck-stage');
    if (stage) stage.setAttribute('noscale', '');
    const out = { slides: [] };
    const secs = [...document.querySelectorAll('section.slide')];
    for (const [si, sec] of secs.entries()) {
      const sr = sec.getBoundingClientRect(), k = sr.width / W || 1;
      const R = r => ({ x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k });
      const items = [];
      const root = sec.querySelector(':scope > .frame') || sec;

      const box = (e, cs, r, op) => {
        const bg = rgba(cs.backgroundColor), bi = cs.backgroundImage;
        const sides = ['Top', 'Right', 'Bottom', 'Left'].map(s => ({
          w: cs['border' + s + 'Style'] === 'none' ? 0 : px(cs['border' + s + 'Width']),
          c: rgba(cs['border' + s + 'Color'])
        }));
        const hatch = /repeating-linear-gradient/.test(bi) ? (bi.match(/rgba?\([^)]+\)|#[0-9a-f]{3,6}/gi) || []) : null;
        const url = (bi.match(/url\("?([^")]+)"?\)/) || [])[1];
        const grad = !hatch && /linear-gradient/.test(bi) ? bi : null;
        const hasBg = (bg && bg.a > 0) || hatch || grad;
        const hasBorder = sides.some(s => s.w > 0 && s.c && s.c.a > 0);
        if (!hasBg && !hasBorder && !url) return;
        const rad = px(cs.borderTopLeftRadius) || px(cs.borderTopRightRadius) || px(cs.borderBottomLeftRadius);
        items.push({ t: 'box', ...R(r), fill: hasBg && bg && bg.a > 0 ? bg : null, hatch, grad, url, size: cs.backgroundSize,
          sides, radius: rad, op, rot: rotation(cs), cls: (e.getAttribute('class') || e.tagName).slice(0, 40) });
      };

      // An absolutely positioned ::before/::after with a fill or a border is a mark of its own (the
      // .rband estimate and its band are drawn this way). Its box comes from its used offsets,
      // measured from the element's padding box, which is its containing block when it is positioned.
      const pseudo = (e, cs, r, op) => {
        if (cs.position === 'static') return;
        for (const which of ['::before', '::after']) {
          const ps = getComputedStyle(e, which);
          if (!ps.content || ps.content === 'none' || ps.display === 'none' || !visible(ps)) continue;
          if (ps.position !== 'absolute') continue;
          const w = px(ps.width), h = px(ps.height);
          if (w < 0.5 || h < 0.5) continue;
          const pl = r.left + px(cs.borderLeftWidth) * k, pt = r.top + px(cs.borderTopWidth) * k;
          const pw = r.width - (px(cs.borderLeftWidth) + px(cs.borderRightWidth)) * k;
          const ph = r.height - (px(cs.borderTopWidth) + px(cs.borderBottomWidth)) * k;
          const x = ps.left !== 'auto' ? pl + px(ps.left) * k : pl + pw - (px(ps.right) + w) * k;
          const y = ps.top !== 'auto' ? pt + px(ps.top) * k : pt + ph - (px(ps.bottom) + h) * k;
          box(e, ps, { left: x, top: y, width: w * k, height: h * k }, op * (+ps.opacity));
        }
      };

      const textRuns = (e, op) => {
        // Runs of e's inline content. Stops at children that are not inline (they are walked on their own).
        const runs = [], nodes = [], later = [];
        const walk = (n, link) => {
          for (const c of n.childNodes) {
            if (c.nodeType === 3) {
              const p = c.parentElement, cs = getComputedStyle(p);
              let t = c.textContent;
              if (!/pre/.test(cs.whiteSpace)) t = t.replace(/[ \t\n\r\f]+/g, ' ');
              if (cs.textTransform === 'uppercase') t = t.toUpperCase();
              else if (cs.textTransform === 'lowercase') t = t.toLowerCase();
              if (!t) continue;
              const col = rgba(cs.color);
              const sw = px(cs.webkitTextStrokeWidth);
              const stroke = sw > 0 ? { w: sw, c: rgba(cs.webkitTextStrokeColor) } : null;
              runs.push({ stroke, t, font: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), size: px(cs.fontSize),
                w: +cs.fontWeight || 400, i: cs.fontStyle === 'italic', c: col, ls: px(cs.letterSpacing),
                u: /underline/.test(cs.textDecorationLine), link });
              Object.defineProperty(runs[runs.length - 1], '_n', { value: c, enumerable: false });
              if (t.trim()) nodes.push(c);
            } else if (c.nodeType === 1) {
              const cs = getComputedStyle(c);
              if (!visible(cs)) continue;
              if (c.tagName === 'BR') { runs.push({ br: true }); continue; }
              if (c.tagName.toLowerCase() === 'svg' || c.tagName === 'IMG' || !INLINE.has(cs.display)) { later.push(c); continue; }
              if (cs.display === 'inline') {
                for (const cr of c.getClientRects()) {
                  const bg = rgba(cs.backgroundColor);
                  if (bg && bg.a > 0) items.push({ t: 'box', ...R(cr), fill: bg, sides: [], radius: px(cs.borderTopLeftRadius), op: op * (+cs.opacity) });
                }
              }
              walk(c, c.tagName === 'A' && /^https?:/.test(c.getAttribute('href') || '') ? c.href : link);
            }
          }
        };
        // the element itself may be the link (a .qcta walked on its own), or sit inside one
        const a0 = e.closest('a[href]');
        walk(e, a0 && /^https?:/.test(a0.getAttribute('href') || '') ? a0.href : null);
        return { runs, nodes, later };
      };

      const isTextContainer = e => {
        for (const c of e.childNodes) {
          if (c.nodeType === 3 && c.textContent.trim()) return true;
          if (c.nodeType === 1 && c.tagName !== 'BR' && INLINE.has(getComputedStyle(c).display) &&
              c.tagName.toLowerCase() !== 'svg' && c.textContent.trim()) return true;
        }
        return false;
      };

      const svgOut = async (s, op) => {
        const r = s.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return;
        const rr = R(r);
        const els = [...s.querySelectorAll(GRAPH)];
        const icon = s.classList.contains('ic') || (rr.w <= 64 && rr.h <= 64) || !s.querySelector('text,rect,line,circle');
        const kinds = els.map(g => {
          if (icon) return 'r';
          const cs = getComputedStyle(g);
          if (!visible(cs) || g.closest('defs,pattern,clipPath,mask,marker,symbol')) return 'x';
          const m = g.getScreenCTM && g.getScreenCTM();
          const straight = m && Math.abs(m.b) < 1e-3 && Math.abs(m.c) < 1e-3;
          const fill = cs.fill || '';
          if (g.tagName === 'text') return g.querySelector('textPath') ? 'r' : 'n';
          if (g.parentElement && g.parentElement.closest('text')) return 'x';
          if (/url\(/.test(fill) || /url\(/.test(cs.stroke || '')) return 'r';
          if (g.tagName === 'rect' && straight) return 'n';
          if (g.tagName === 'line') return 'n';
          if ((g.tagName === 'circle' || g.tagName === 'ellipse') && straight) return 'n';
          return 'r';
        });
        const flush = async idx => {
          if (!idx.length) return;
          const clone = s.cloneNode(true);
          const cl = inlineStyles(s, clone);
          const set = new Set(idx);
          const cg = [...clone.querySelectorAll(GRAPH)];
          cg.forEach((g, j) => { if (!set.has(j)) g.setAttribute('visibility', 'hidden'), g.style.visibility = 'hidden'; });
          // native text never goes into the image
          clone.querySelectorAll('text').forEach(t => { t.style.visibility = 'hidden'; });
          const png = await rasterSvg(clone, rr.w, rr.h);
          if (png) items.push({ t: 'png', ...rr, data: png, op });
        };
        let group = [];
        for (const [j, g] of els.entries()) {
          const kd = kinds[j];
          if (kd === 'x') continue;
          if (kd === 'r') { group.push(j); continue; }
          await flush(group); group = [];
          const cs = getComputedStyle(g), gop = op * (+cs.opacity || 1);
          const color = cs.color;
          const col = v => rgba(v === 'currentcolor' ? color : v);
          if (g.tagName === 'text') {
            const tspans = [...g.querySelectorAll('tspan')].filter(t => t.textContent.trim());
            const parts = tspans.length > 1 && tspans.some(t => t.hasAttribute('x') || t.hasAttribute('y') || t.hasAttribute('dy')) ? tspans : [g];
            for (const p of parts) {
              const pr = p.getBoundingClientRect(), pcs = getComputedStyle(p);
              const m = p.getScreenCTM ? p.getScreenCTM() : g.getScreenCTM();
              const deg = m ? Math.atan2(m.b, m.a) * 180 / Math.PI : 0;
              const scale = m ? Math.hypot(m.a, m.b) / k : 1;
              const anchor = pcs.textAnchor || cs.textAnchor;
              let t = p.textContent.replace(/\s+/g, ' ').trim();
              if (pcs.textTransform === 'uppercase') t = t.toUpperCase();
              const fc = col(pcs.fill);
              const size = px(pcs.fontSize) * scale;
              if (!t || !fc) continue;
              let bw = pr.width / k, bh = pr.height / k;
              let cx = (pr.left + pr.right) / 2 / k - sr.left / k, cy = (pr.top + pr.bottom) / 2 / k - sr.top / k;
              if (Math.abs(deg) > 0.5) {
                // unrotated box: text length by line height
                const len = p.getComputedTextLength ? p.getComputedTextLength() * scale : Math.max(bw, bh);
                bw = len; bh = size * 1.25;
              }
              items.push({ t: 'text', x: cx - bw / 2, y: cy - bh / 2, w: bw, h: bh, rot: Math.abs(deg) > 0.5 ? deg : 0, svg: true,
                align: anchor === 'middle' ? 'c' : anchor === 'end' ? 'r' : 'l', lh: size * 1.2,
                runs: [{ t, font: pcs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), size, w: +pcs.fontWeight || 400,
                  i: pcs.fontStyle === 'italic', c: { hex: fc.hex, a: fc.a * (+pcs.fillOpacity || 1) }, ls: px(pcs.letterSpacing) }], op: gop });
            }
            continue;
          }
          const m = g.getScreenCTM(), sc = Math.hypot(m.a, m.b) / k;
          const fill = col(cs.fill), stroke = col(cs.stroke);
          const fo = +cs.fillOpacity, so = +cs.strokeOpacity, sw = px(cs.strokeWidth) * sc;
          const dash = cs.strokeDasharray && cs.strokeDasharray !== 'none';
          if (g.tagName === 'line') {
            const P = (x, y) => { const q = new DOMPoint(x, y).matrixTransform(m); return [(q.x - sr.left) / k, (q.y - sr.top) / k]; };
            const a = P(g.x1.baseVal.value, g.y1.baseVal.value), b = P(g.x2.baseVal.value, g.y2.baseVal.value);
            if (stroke && stroke.a * so > 0 && sw > 0)
              items.push({ t: 'line', a, b, c: { hex: stroke.hex, a: stroke.a * so }, w: sw, dash, cap: cs.strokeLinecap, op: gop });
            continue;
          }
          const gr = R(g.getBoundingClientRect());
          let rad = 0;
          if (g.tagName === 'rect') rad = (g.rx && g.rx.baseVal ? g.rx.baseVal.value : 0) * sc;
          items.push({ t: 'box', ...gr, fill: fill && fill.a * fo > 0 ? { hex: fill.hex, a: fill.a * fo } : null,
            sides: stroke && stroke.a * so > 0 && sw > 0 ? [0, 1, 2, 3].map(() => ({ w: sw, c: { hex: stroke.hex, a: stroke.a * so } })) : [],
            radius: rad, oval: g.tagName !== 'rect', op: gop, svg: true });
        }
        await flush(group);
      };

      const walk = async (e, op) => {
        const cs = getComputedStyle(e);
        if (cs.display === 'none') return;
        const hidden = cs.visibility === 'hidden';
        op = op * (+cs.opacity);
        if (op <= 0.01) return;
        const tag = e.tagName.toLowerCase();
        if (tag === 'svg') { if (!hidden) await svgOut(e, op); return; }
        if (tag === 'img') {
          if (hidden) return;
          const r = e.getBoundingClientRect();
          if (r.width >= 1 && r.height >= 1)
            items.push({ t: 'img', ...R(r), src: e.currentSrc || e.src, fit: cs.objectFit, pos: cs.objectPosition,
              nw: e.naturalWidth, nh: e.naturalHeight, op, alt: e.alt || '', filter: cs.filter && cs.filter !== 'none' ? cs.filter : null, svgsrc: /\.svg(\?|$)|^data:image\/svg/i.test(e.currentSrc || e.src) });
          return;
        }
        if (tag === 'script' || tag === 'style' || tag === 'template') return;
        const r = e.getBoundingClientRect();
        if (!hidden && cs.display !== 'contents' && r.width >= 0.5 && r.height >= 0.5 && e !== root) {
          box(e, cs, r, op);
          pseudo(e, cs, r, op);
        }
        if (!hidden && isTextContainer(e)) {
          const { runs, nodes, later } = textRuns(e, op);
          if (nodes.length) {
            let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, lines = new Set();
            for (const n of nodes) {
              const rg = document.createRange(); rg.selectNodeContents(n);
              for (const q of rg.getClientRects()) {
                if (q.width < 0.5) continue;
                x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom);
                lines.add(Math.round(q.top / k / 4));
              }
            }
            const lhp = cs.lineHeight === 'normal' ? px(cs.fontSize) * 1.2 : px(cs.lineHeight);
            const cl = (r.left + px(cs.paddingLeft) + px(cs.borderLeftWidth)), cr = (r.right - px(cs.paddingRight) - px(cs.borderRightWidth));
            const ta = cs.textAlign;
            const align = /center/.test(ta) ? 'c' : /right|end/.test(ta) ? 'r' : 'l';
            const flexc = /flex|grid/.test(cs.display) && /center/.test(cs.justifyContent);
            const al = flexc ? 'c' : align;
            const tb = R({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 });
            const cbox = R({ left: cl, top: r.top, width: Math.max(cr - cl, x1 - x0), height: r.height });
            const nl = Math.max(1, Math.round((y1 - y0) / k / lhp));
            // width: the longest line Chrome drew, plus room for Slides; position from the text
            let w = tb.w, x = tb.x;
            const extra = Math.max(3, w * 0.03);
            if (al === 'l') w += extra; else if (al === 'r') { x -= extra; w += extra; } else { x -= extra / 2; w += extra; }
            const h = nl * lhp, y = tb.y + tb.h / 2 - h / 2;
            const big = Math.max(...runs.filter(q => !q.br).map(q => q.size));
            if (nl > 1 && lhp < big * 1.1) {
              // one box per line: with tight leading every app measures the first line differently
              const lines = [];
              for (const q of runs) {
                if (q.br || !q._n) continue;
                const node = q._n, txt = node.textContent, re = /\S+\s*/g;
                let mm;
                while ((mm = re.exec(txt))) {
                  const rg = document.createRange(); rg.setStart(node, mm.index); rg.setEnd(node, mm.index + mm[0].trimEnd().length);
                  const rc = rg.getBoundingClientRect(); if (rc.width < 0.5) continue;
                  let L = lines.find(l => Math.abs(l.top - rc.top) < big * 0.4 * k);
                  if (!L) { L = { top: rc.top, x0: rc.left, x1: rc.right, y0: rc.top, y1: rc.bottom, runs: [] }; lines.push(L); }
                  L.x0 = Math.min(L.x0, rc.left); L.x1 = Math.max(L.x1, rc.right); L.y1 = Math.max(L.y1, rc.bottom);
                  let word = mm[0];
                  if (cs.textTransform === 'uppercase' || getComputedStyle(node.parentElement).textTransform === 'uppercase') word = word.toUpperCase();
                  const last = L.runs[L.runs.length - 1];
                  if (last && last._src === q) last.t += word.replace(/\s+/g, ' ');
                  else { const nr = { ...q, t: word.replace(/\s+/g, ' ') }; Object.defineProperty(nr, '_src', { value: q, enumerable: false }); L.runs.push(nr); }
                }
              }
              lines.sort((a, b) => a.top - b.top);
              for (const L of lines) {
                const lb = R({ left: L.x0, top: L.y0, width: L.x1 - L.x0, height: L.y1 - L.y0 });
                const ex = Math.max(3, lb.w * 0.03);
                let lx = lb.x, lw = lb.w + ex;
                if (al === 'c') lx -= ex / 2; else if (al === 'r') lx -= ex;
                const lh2 = big * 1.2;
                items.push({ t: 'text', x: lx, y: lb.y + lb.h / 2 - lh2 / 2, w: lw, h: lh2, align: al, lh: lh2, nl: 1, single: true,
                  runs: L.runs, op, rot: 0, cls: (e.getAttribute('class') || tag).slice(0, 40) + ' · line' });
              }
              for (const c of later) await walk(c, op);
              return;
            }
            items.push({ t: 'text', x, y, w, h, align: al, lh: lhp, nl, single: nl === 1, runs, op, rot: rotation(cs),
              cls: (e.getAttribute('class') || tag).slice(0, 40) });
          }
          for (const c of later) await walk(c, op);
          return;
        }
        for (const c of e.children) await walk(c, op);
      };

      await walk(root, 1);
      out.slides.push({ n: si + 1, id: sec.id, label: sec.getAttribute('data-label') || '', items });
    }
    const pre = document.createElement('pre');
    pre.id = '__pptx_dom';
    pre.textContent = JSON.stringify(out);
    document.body.appendChild(pre);
  }
  window.addEventListener('load', () => setTimeout(() => capture().catch(err => {
    const pre = document.createElement('pre'); pre.id = '__pptx_dom'; pre.textContent = JSON.stringify({ error: String(err && err.stack || err) });
    document.body.appendChild(pre);
  }), 1500));
})();
