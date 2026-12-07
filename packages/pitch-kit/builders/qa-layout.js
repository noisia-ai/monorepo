// qa-layout.js: the probe qa-layout.py injects into a copy of the deck. It measures every slide in
// Chrome and writes one JSON into a <pre> at the end of the body. The rules that read it live in qa-layout.py;
// this file only measures. __CFG__ is replaced with the options as JSON.
(() => {
const CFG = __CFG__;
const settle = () => new Promise(r => setTimeout(r, 1500));
// An image that never fires load or error must not hang the probe: give each one a few seconds.
const loads = url => new Promise(res => {
  const im = new Image(); let done = false;
  const end = ok => { if (!done) { done = true; res(ok && im.naturalWidth > 0); } };
  im.onload = () => end(true); im.onerror = () => end(false); setTimeout(() => end(false), 6000); im.src = url;
});

window.addEventListener('load', async () => {
  try { await document.fonts.ready; } catch (e) { /* no fonts API */ }
  await settle();
  const GAP = CFG.gap;
  const out = {sizes: {}, gaps: [], panel_gaps: [], overflow: [], fill: [],
               slides: [], broken: [], overlap: [], titles: [], fnotes: [], align: [], roles: [],
               icons: [], cards: [], figures: []};
  const skip = e => e.closest('[data-qa="skip"],[data-qa="decor"]');
  const filled = c => c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c);
  const box = cs => cs.backgroundImage !== 'none' || filled(cs.backgroundColor) ||
    ['Top', 'Right', 'Bottom', 'Left'].some(s => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none');
  const ownText = e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
  const visible = e => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    const r = e.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5;
  };
  const inked = e => {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    if (['SVG', 'svg', 'IMG', 'CANVAS', 'VIDEO', 'TABLE', 'PICTURE'].includes(e.tagName)) return true;
    if (ownText(e)) return true;
    return box(cs);
  };
  const name = e => (e.getAttribute('class') || e.tagName.toLowerCase()).slice(0, 48);
  const words = e => (e.innerText || e.textContent || '').trim().replace(/\s+/g, ' ');
  const say = e => words(e).slice(0, 60) || (e.getAttribute && (e.getAttribute('alt') || '')) || '';
  const ctx = document.createElement('canvas').getContext('2d');
  const capOf = cs => { ctx.font = `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`;
                        const m = ctx.measureText('H'); return (m.actualBoundingBoxAscent || 72) / 100 * parseFloat(cs.fontSize); };
  const lineH = cs => { const v = parseFloat(cs.lineHeight); return isNaN(v) ? parseFloat(cs.fontSize) * 1.2 : v; };
  const HEAD = /(^|\s)(hl|eb|ph|title|display|kicker|eyebrow)(\s|$)|head|title|titulo/i;
  const isHeading = e => !!e && (/^H[1-6]$/.test(e.tagName) || HEAD.test(e.getAttribute('class') || ''));

  // Every url() a slide paints, loaded once each: a background that 404s leaves no img to inspect.
  const bgUrls = new Map();
  const sections = [...document.querySelectorAll('section.slide')];
  sections.forEach((sec, i) => {
    [sec, ...sec.querySelectorAll('*')].forEach(e => {
      const bi = getComputedStyle(e).backgroundImage;
      if (!bi || bi === 'none') return;
      for (const m of bi.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
        if (m[1].startsWith('data:')) continue;
        if (!bgUrls.has(m[1])) bgUrls.set(m[1], new Set());
        bgUrls.get(m[1]).add(i);
      }
    });
  });
  const urlOk = {};
  await Promise.all([...bgUrls.keys()].map(async u => { urlOk[u] = await loads(u); }));

  sections.forEach((sec, i) => {
    const L = sec.getAttribute('data-label') || String(i + 1);
    const N = i + 1;
    const sr = sec.getBoundingClientRect(), k = sr.width / 1920 || 1;
    const R = r => ({l: (r.left - sr.left) / k, t: (r.top - sr.top) / k, r: (r.right - sr.left) / k, b: (r.bottom - sr.top) / k});
    const Y = r => [(r.top - sr.top) / k, (r.bottom - sr.top) / k];
    const label = L.toLowerCase(), cls = (sec.getAttribute('class') || '').toLowerCase();
    let kind = (sec.dataset.kind || '').toLowerCase();
    if (!kind) {
      if (/sub-?cover|subportada|sub-portada|chapter-cover|capitulo|capítulo|chapter\b/.test(cls + ' ' + label)) kind = 'subcover';
      else if (/cover|portada|\bcapa\b/.test(cls + ' ' + label) || (i === 0 && sec.querySelector('[class*="cover"]'))) kind = i === 0 ? 'cover' : 'subcover';
      else if (/cierre|closing|fechamento|encerramento|contraportada|back-cover/.test(cls + ' ' + label)) kind = 'closing';
      else if (sec.querySelector('[class*="cover"]')) kind = 'subcover';
      else kind = 'body';
    }
    const display = kind !== 'body';
    const qaSkip = sec.dataset.qa === 'skip';

    // --- 1 · broken images: <img> that did not load or draws 0×0, and url() backgrounds that fail
    sec.querySelectorAll('img').forEach(im => {
      if (im.closest('[data-qa="decor"]') && !im.getAttribute('src')) return;
      const src = im.currentSrc || im.getAttribute('src') || '';
      if (!im.complete || !im.naturalWidth) out.broken.push([L, 'img', src.split('/').slice(-2).join('/')]);
      else if (visible(im) === false && getComputedStyle(im).display !== 'none') out.broken.push([L, 'img 0×0', src.split('/').slice(-2).join('/')]);
    });
    for (const [u, idx] of bgUrls) if (idx.has(i) && !urlOk[u]) out.broken.push([L, 'background', u.split('/').slice(-2).join('/')]);
    // what the PDF check needs per page: a full-bleed background, and the images' natural vs shown size
    const full = [...sec.querySelectorAll('img')].filter(im => im.naturalWidth && (() => { const b = R(im.getBoundingClientRect()); return (b.r - b.l) * (b.b - b.t) >= 0.9 * 1920 * 1080; })());
    const sbg = getComputedStyle(sec).backgroundImage !== 'none';
    const imgs = [...sec.querySelectorAll('img')].filter(im => im.naturalWidth && visible(im)).map(im => {
      const b = R(im.getBoundingClientRect()); return [Math.round(b.r - b.l), Math.round(b.b - b.t), im.naturalWidth, im.naturalHeight];
    }).sort((a, b) => b[0] * b[1] - a[0] * a[1]).slice(0, 3);
    out.slides.push({n: N, label: L, kind, bg: full.length > 0 || sbg, imgs});

    // --- existing: chart fill per .cslot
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
    if (qaSkip) return;

    // Elements that count, outside svg internals and decorations.
    const all = [...sec.querySelectorAll('*')].filter(e => !(e.closest('svg') && e.tagName.toLowerCase() !== 'svg') &&
      !e.closest('.atmos, [data-qa="decor"]') && !e.matches('.bg, .atmos') && !['STYLE', 'SCRIPT', 'BR', 'TEMPLATE'].includes(e.tagName));
    const inAll = new Set(all);
    const boxes = e => (getComputedStyle(e).display === 'inline' ? [...e.getClientRects()] : [e.getBoundingClientRect()]).map(R).filter(b => b.r - b.l > 0.5 && b.b - b.t > 0.5);
    const hit = (A, B) => { for (const a of A) for (const b of B) {
      const w = Math.min(a.r, b.r) - Math.max(a.l, b.l), h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
      if (w > CFG.overlapPx && h > CFG.overlapPx) return [Math.round(w), Math.round(h)]; } return null; };

    // --- existing: gaps and overflow inside the frame
    const frame = sec.querySelector('.frame'), hd = sec.querySelector('.slide-header'), ft = sec.querySelector('.slide-footer');
    const cover = /cover/.test(sec.className) || !!sec.querySelector('[class*="cover"]'), dark = sec.classList.contains('dark');
    if (frame && hd && ft) {
      const fcs = getComputedStyle(frame), fr = frame.getBoundingClientRect();
      const left = (fr.left - sr.left) / k + parseFloat(fcs.paddingLeft), right = (fr.right - sr.left) / k - parseFloat(fcs.paddingRight);
      const top = Y(hd.getBoundingClientRect())[1], bot = Y(ft.getBoundingClientRect())[0];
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
      if (!cover && !dark) {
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
          const cs = getComputedStyle(p), pa = a + parseFloat(cs.paddingTop), pb = b - parseFloat(cs.paddingBottom);
          const kids = ink.filter(([, , e]) => e !== p && p.contains(e)).map(([x, y]) => [x, y]);
          if (!kids.length) return;
          holes(kids, pa, pb).forEach(([x, y]) => out.panel_gaps.push([L, name(p), x, y]));
        });
      }
    }

    // --- 7 · cards and their lines, for the filler rule (any slide but covers)
    if (!display) {
      const cardLike = e => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect();
        return box(cs) && r.height / k >= 60 && r.width / k >= 120 && !e.matches('img, svg, table, .slide-footer, .slide-header'); };
      all.filter(e => inAll.has(e) && visible(e) && cardLike(e)).forEach(c => {
        if ([...c.querySelectorAll('*')].some(d => d !== c && inAll.has(d) && visible(d) && cardLike(d))) return;   // leaf cards only
        if (c.closest('[data-qa="repeat"]')) return;
        const linkText = new Set([...c.querySelectorAll('a, .qcta, [data-qa="repeat"]')].map(a => words(a).toLowerCase()));
        const lines = (c.innerText || '').split('\n').map(s => s.trim().replace(/\s+/g, ' ')).filter(s => s && !linkText.has(s.toLowerCase()));
        if (lines.length) out.cards.push([L, lines]);
      });
    }
    if (display) return;

    // --- 2 · overlaps: siblings, absolutes against the rest, and anything against the title
    // Two boxes that only paint shapes (a bar over its track) are design, not a collision; an image
    // collides only where it is opaque (a transparent PNG is bigger than what it draws); a badge
    // positioned inside a thumbnail is an overlay.
    const media = e => ['IMG', 'svg', 'SVG', 'CANVAS', 'VIDEO', 'PICTURE', 'TABLE'].includes(e.tagName);
    const content = e => media(e) || !!words(e);
    const alpha = new Map();
    const opaqueIn = (im, rects) => {
      if (im.tagName !== 'IMG' || !/\.(png|svg|webp|gif)(\?|#|$)/i.test(im.currentSrc || im.src || '')) return true;
      let a = alpha.get(im);
      if (a === undefined) {
        try {
          const W = 96, H = Math.max(1, Math.round(96 * im.naturalHeight / im.naturalWidth));
          const c = document.createElement('canvas'); c.width = W; c.height = H;
          const g = c.getContext('2d'); g.drawImage(im, 0, 0, W, H);
          a = {W, H, d: g.getImageData(0, 0, W, H).data};
        } catch (err) { a = null; }
        alpha.set(im, a);
      }
      if (!a) return true;
      const b = R(im.getBoundingClientRect());
      for (const r of rects) {
        const x0 = Math.max(0, Math.floor((r.l - b.l) / (b.r - b.l) * a.W)), x1 = Math.min(a.W - 1, Math.ceil((r.r - b.l) / (b.r - b.l) * a.W));
        const y0 = Math.max(0, Math.floor((r.t - b.t) / (b.b - b.t) * a.H)), y1 = Math.min(a.H - 1, Math.ceil((r.b - b.t) / (b.b - b.t) * a.H));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (a.d[(y * a.W + x) * 4 + 3] > 40) return true;
      }
      return false;
    };
    const inside = (A, B) => A.every(a => B.some(b => a.l >= b.l - 1 && a.r <= b.r + 1 && a.t >= b.t - 1 && a.b <= b.b + 1));
    const isAbs = e => ['absolute', 'fixed'].includes(getComputedStyle(e).position);
    // Art laid behind the copy on purpose: positioned, no text, and under it or out of the pointer's way.
    const backdrop = e => isAbs(e) && !words(e) && (parseInt(getComputedStyle(e).zIndex) <= 0 ||
      getComputedStyle(e).pointerEvents === 'none' || e.getAttribute('aria-hidden') === 'true');
    // What an element paints, not its box: the line boxes of its text, its media and its filled or
    // bordered descendants. A paragraph's block box spans the column, a float sits inside its
    // neighbour's box, and neither is a collision.
    const inkCache = new Map();
    const ink = e => {
      if (inkCache.has(e)) return inkCache.get(e);
      let rs = [];
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') rs = [];
      else if (media(e) || box(cs)) rs = boxes(e);
      else for (const n of e.childNodes) {
        if (n.nodeType === 3 && n.textContent.trim()) {
          // a tight line-height (a display figure at 0.9) leaves the content area taller than the
          // line; what reads is the line, so the rect is clamped to it, centred
          const rg = document.createRange(); rg.selectNodeContents(n);
          const lh = lineH(cs);
          rs.push(...[...rg.getClientRects()].map(R).filter(b => b.r - b.l > 0.5 && b.b - b.t > 0.5).map(b => {
            const h = b.b - b.t; if (h <= lh) return b; const c = (b.t + b.b) / 2; return {l: b.l, r: b.r, t: c - lh / 2, b: c + lh / 2}; }));
        } else if (n.nodeType === 1 && inAll.has(n) && !backdrop(n) && n.dataset.qa !== 'overlay') rs.push(...ink(n));
      }
      inkCache.set(e, rs); return rs;
    };
    const collide = (x, y) => {
      if (!content(x) && !content(y)) return null;
      if (backdrop(x) || backdrop(y)) return null;
      const X = ink(x), Y2 = ink(y);
      const h = hit(X, Y2);
      if (!h) return null;
      if ((media(x) && isAbs(y) && inside(Y2, boxes(x))) || (media(y) && isAbs(x) && inside(X, boxes(y)))) return null;
      const region = [];
      for (const a of X) for (const b of Y2) region.push({l: Math.max(a.l, b.l), r: Math.min(a.r, b.r), t: Math.max(a.t, b.t), b: Math.min(a.b, b.b)});
      if (x.tagName === 'IMG' && !opaqueIn(x, region)) return null;
      if (y.tagName === 'IMG' && !opaqueIn(y, region)) return null;
      return h;
    };
    const tag = e => name(e) + ' «' + say(e).slice(0, 30) + '»';
    all.forEach(p => {
      if (p.tagName.toLowerCase() === 'svg' || skip(p)) return;
      const kids = [...p.children].filter(c => inAll.has(c) && visible(c) && c.dataset.qa !== 'overlay' && !skip(c));
      for (let a = 0; a < kids.length; a++) for (let b = a + 1; b < kids.length; b++) {
        const h = collide(kids[a], kids[b]);
        if (h) out.overlap.push([L, 'hermanos', tag(kids[a]), tag(kids[b]), h]);
      }
    });
    const abs = all.filter(e => ['absolute', 'fixed'].includes(getComputedStyle(e).position) && visible(e) && !skip(e) && e.dataset.qa !== 'overlay');
    abs.forEach(a => {
      all.forEach(e => {
        if (e === a || a.contains(e) || e.contains(a) || !visible(e) || !inked(e) || skip(e)) return;
        if (e.parentElement === a.parentElement || e.closest('[data-qa="overlay"]')) return;   // siblings are already compared
        if (!ownText(e) && !media(e)) return;
        const h = collide(a, e);
        if (h) out.overlap.push([L, 'absoluto', tag(a), tag(e), h]);
      });
    });
    const title = sec.querySelector('.hl') || [...sec.querySelectorAll('h1, h2')].find(h => !h.closest('.slide-header'));
    if (title && visible(title)) {
      all.forEach(e => {
        if (e === title || title.contains(e) || e.contains(title) || !visible(e) || !inked(e) || skip(e)) return;
        if (e.parentElement === title.parentElement || ['absolute', 'fixed'].includes(getComputedStyle(e).position)) return;
        if (!ownText(e) && !media(e)) return;
        const h = collide(title, e);
        if (h) out.overlap.push([L, 'título', tag(title), tag(e), h]);
      });
      // --- 3 · title lines by rendered height
      const cs = getComputedStyle(title), lh = lineH(cs);
      const h = title.getBoundingClientRect().height / k - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      out.titles.push([L, Math.max(1, Math.round(h / lh)), Math.round(parseFloat(cs.fontSize) * 10) / 10, say(title)]);
    }
    const fn = sec.querySelector('.slide-footer .fnote');
    if (fn && visible(fn)) {
      const span = [...fn.children].filter(c => c.tagName !== 'svg' && c.tagName !== 'SVG').pop() || fn;
      const cs = getComputedStyle(span), h = span.getBoundingClientRect().height / k;
      out.fnotes.push([L, Math.max(1, Math.round(h / lineH(cs))), say(span)]);
    }

    // --- 4 · pixel-perfect siblings: equivalent pieces of cards in one row start at the same y
    const cards = new Set();
    all.forEach(p => {
      const kids = [...p.children].filter(c => inAll.has(c) && visible(c) && box(getComputedStyle(c)) &&
        !['absolute', 'fixed'].includes(getComputedStyle(c).position) && !c.matches('img, svg, table') && c.dataset.qa !== 'free');
      if (kids.length < 2 || p.dataset.qa === 'free') return;
      const rows = {};
      kids.forEach(c => { const b = R(c.getBoundingClientRect()); const key = Math.round(b.t / 6);
        (rows[key] = rows[key] || []).push([c, b]); });
      Object.values(rows).forEach(row => {
        if (row.length < 2) return;
        const w0 = row[0][1].r - row[0][1].l;
        if (row.some(([, b]) => Math.abs((b.r - b.l) - w0) > 6)) return;   // equivalent cards share a width
        const pieces = row.map(([c, b]) => {
          let inner = c; while (inner.children.length === 1 && !ownText(inner)) inner = inner.children[0];
          const m = {};
          [...inner.children].filter(x => visible(x) && !['absolute', 'fixed'].includes(getComputedStyle(x).position)).forEach(x => {
            const key = x.tagName.toLowerCase() + '.' + [...x.classList].sort().join('.');
            (m[key] = m[key] || []).push(R(x.getBoundingClientRect()).t - b.t);
          });
          return m;
        });
        // Report the first piece that breaks the row (in the order of the first card); the pieces
        // under it move with it and are counted, not listed.
        const keys = Object.keys(pieces[0]).filter(key => pieces.every(m => m[key] && m[key].length === pieces[0][key].length));
        const bad = [];
        keys.forEach(key => { for (let j = 0; j < pieces[0][key].length; j++) {
          const tops = pieces.map(m => m[key][j]); const spread = Math.max(...tops) - Math.min(...tops);
          if (spread > CFG.align) bad.push([pieces[0][key][j], key.replace(/\.$/, ''), tops.map(Math.round), Math.round(spread)]);
        } });
        if (bad.length) { bad.sort((x, y) => x[0] - y[0]); const [, key, tops, spread] = bad[0];
          out.align.push([L, name(row[0][0].parentElement), key, tops, spread, bad.length - 1]); }
        row.forEach(([c]) => cards.add(c));
      });
    });

    // --- 5 · font size per role, on content slides only (covers, sub-covers and closings are display type)
    const ROLES = CFG.roles;
    all.forEach(e => {
      if (!ownText(e) || !visible(e) || e.closest('svg')) return;
      const cs = getComputedStyle(e), fs = Math.round(parseFloat(cs.fontSize) * 2) / 2;
      let role = null;
      for (const [r, sel] of ROLES) if (e.matches(sel)) { role = r; break; }
      if (!role) for (const [r, sel] of ROLES) if (e.closest(sel)) { role = r; break; }
      if (!role) role = /^\s*[+\-−]?\d[\d.,\s]*(%|pp|x|×|k|K|M|mil)?\s*$/.test(words(e)) && fs >= 28 ? 'cifra' : 'cuerpo';
      out.roles.push([L, role, fs, name(e), say(e).slice(0, 40)]);
    });

    // --- 9 · inline icons at cap height
    sec.querySelectorAll('svg.ic').forEach(s => {
      if (!visible(s) || skip(s) || s.closest('[data-qa="icon-free"]')) return;
      const host = s.parentElement; if (!host) return;
      const ib = R(s.getBoundingClientRect()); const ih = ib.b - ib.t;
      if (ih >= 28) return;   // a tile or an illustration, not an inline icon
      let text = ownText(host) ? host : null;
      if (!text) {
        const sibs = [s.nextElementSibling, s.previousElementSibling].filter(x => x && words(x) && visible(x));
        text = sibs.find(x => { const b = R(x.getBoundingClientRect()); return Math.min(b.b, ib.b) - Math.max(b.t, ib.t) > 0; }) || null;
      }
      if (!text) return;
      if (isHeading(text) || isHeading(host) || text.closest('h1,h2,h3,h4,h5,h6,.hl,.eb')) return;   // header icons sit outside the rule
      let lead = text; while (lead.firstElementChild && !ownText(lead)) lead = lead.firstElementChild;
      const cs = getComputedStyle(lead);
      // a bold row or card head of 20 px or more is a header: its icon sits outside the rule
      if (parseFloat(cs.fontSize) > 22 || (parseFloat(cs.fontSize) >= 20 && parseInt(cs.fontWeight) >= 600)) return;
      const cap = capOf(cs);
      if (ih > cap * CFG.capTol + 0.5) out.icons.push([L, name(host), Math.round(ih * 10) / 10, Math.round(cap * 10) / 10, +(ih / cap).toFixed(2), say(text).slice(0, 40)]);
    });

    // --- 10 · figures with their label, for the cross-deck assert
    const FIG = /^\s*[+\-−]?\s?\d[\d.,   ]*\s?(%|pp|p\.p\.|x|×|k|K|M|mil|millones|mi|bi|mn)?\s*$/;
    all.forEach(e => {
      if (!visible(e) || e.closest('svg') || e.closest('[data-qa="fig-local"]')) return;
      const t = words(e);
      const declared = e.dataset.fig;
      if (!declared) {
        if (!FIG.test(t) || e.children.length > 1) return;
        if (parseFloat(getComputedStyle(e).fontSize) < CFG.figPx) return;
      }
      if (e.parentElement && e.parentElement.closest('[data-fig]') && !declared) return;
      let lab = declared || '';
      if (!lab) {
        let host = e.parentElement;
        for (let up = 0; up < 2 && host && !lab; up++, host = host.parentElement) {
          const cands = [...host.children].filter(x => x !== e && !x.contains(e) && visible(x)).map(words).filter(w => w && !FIG.test(w));
          const c = cands.find(w => { const n = w.split(' ').length; return n >= 2 && n <= 14; });
          if (c) lab = c;
        }
      }
      if (lab) out.figures.push([L, lab, t, !!declared, sec.dataset.scope || sec.dataset.brand || sec.dataset.chap || '']);
    });
  });
  const pre = document.createElement('pre'); pre.id = '__qa_layout'; pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
});
})();
