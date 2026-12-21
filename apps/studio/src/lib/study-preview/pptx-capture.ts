// Executed in the isolated Chromium print page. Keep this function independent
// of the module scope. Geometry is relative to each 1920 × 1080 sheet.
type Rect = { x: number; y: number; w: number; h: number };
type Ink = { color: string; transparency: number };
type Pen = Ink & { width: number };
export type Run = Ink & {
  text: string;
  font: string;
  size: number;
  weight: number;
  italic: boolean;
  underline: boolean;
  spacing: number;
  link?: string;
};
export type Mark = Rect &
  (
    | { kind: "text"; runs: Run[] }
    | { kind: "box"; fill?: Ink; stroke?: Pen; radius: number; ellipse?: boolean }
    | { kind: "line"; stroke: Pen; flip?: boolean }
    | { kind: "png"; data: string }
  );

export async function captureSlides() {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const palette = canvas.getContext("2d", { willReadFrequently: true })!;
  // Object methods stay self-contained when tsx preserves function names.
  // A transpiler helper outside this function cannot run inside a page.
  const { ink } = {
    ink(color: string, opacity: number): Ink | undefined {
      if (!color || color === "none" || !opacity) return;
      // Chromium resolves color-mix, alpha and modern color spaces to sRGB.
      palette.clearRect(0, 0, 1, 1);
      palette.fillStyle = color;
      palette.fillRect(0, 0, 1, 1);
      const rgba = palette.getImageData(0, 0, 1, 1).data;
      if (!rgba[3]) return;
      return {
        color: Array.from(rgba.slice(0, 3), (v) => v.toString(16).padStart(2, "0")).join(""),
        transparency: Math.round(100 * (1 - (opacity * rgba[3]) / 255)),
      };
    },
  };

  const slides: { marks: Mark[]; clip: { x:number; y:number; width:number; height:number } }[] = [];
  const trailingSpace = new WeakSet<Mark>();
  for (const section of document.querySelectorAll<HTMLElement>("deck-stage > section.slide")) {
    const base = section.getBoundingClientRect();
    if (base.width !== 1920 || base.height !== 1080) throw Error("unexpected_print_size");
    const marks: Mark[] = [];
    const lastLine = new Map<Element, Extract<Mark, { kind: "text" }>>();
    const { rect, run, textNode, box, raster, svg, walk } = {
      rect(r: DOMRect): Rect {
        return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
      },
      run(element: Element, text: string, opacity: number, scale = 1): Run {
        const cs = getComputedStyle(element);
        const paint = ink(element instanceof SVGElement ? cs.fill : cs.color, opacity);
        if (!paint) throw Error("unpainted_study_text");
        const link = element.closest("a")?.getAttribute("href") ?? undefined;
        return {
          ...paint,
          text,
          link,
          font: cs.fontFamily.split(",")[0]!.replace(/["']/g, "").trim(),
          size: parseFloat(cs.fontSize) * scale,
          weight: Number(cs.fontWeight),
          italic: cs.fontStyle === "italic",
          underline: cs.textDecorationLine.includes("underline"),
          spacing: (parseFloat(cs.letterSpacing) || 0) * scale,
        };
      },
      // Use the browser's actual line breaks, including tight titles and long
      // words. Adjacent inline spans on the same line stay editable runs.
      textNode(node: Text, opacity: number) {
        if (!node.data.trim()) return;
        const el = node.parentElement!;
        let block = el;
        while (block.parentElement && ["inline", "contents"].includes(getComputedStyle(block).display))
          block = block.parentElement;
        const range = document.createRange();
        const transform = getComputedStyle(el).textTransform;
        const { line } = {
          line(from: number, to: number, r: DOMRect) {
            let text = node.data.slice(from, to).replace(/\s+/gu, " ");
            if (!text.trim() || r.width < 0.1) return;
            if (transform === "uppercase") text = text.toUpperCase();
            if (transform === "lowercase") text = text.toLowerCase();
            const box = rect(r);
            const prev = lastLine.get(block);
            const piece = run(el, text.trim(), opacity);
            if (
              prev &&
              Math.abs(prev.y + prev.h / 2 - box.y - box.h / 2) < box.h * 0.25 &&
              box.x >= prev.x + prev.w - 1
            ) {
              if (trailingSpace.has(prev) || text.startsWith(" ") || box.x > prev.x + prev.w + 1)
                piece.text = " " + piece.text;
              prev.runs.push(piece);
              prev.w = box.x + box.w - prev.x;
              prev.h = Math.max(prev.h, box.h);
            } else {
              const mark = { kind: "text" as const, ...box, runs: [piece] };
              marks.push(mark);
              lastLine.set(block, mark);
            }
            const line = lastLine.get(block)!;
            if (text.endsWith(" ")) trailingSpace.add(line);
            else trailingSpace.delete(line);
          },
        };
        range.selectNodeContents(node);
        const rows = [...range.getClientRects()].filter((r) => r.width > 0.1);
        if (rows.length === 1) {
          line(0, node.length, rows[0]!);
          return;
        }
        // Split on visual rows, not on whitespace, so a word broken by CSS
        // and a quoted non-ASCII string survive intact.
        let start = 0,
          previous: DOMRect | undefined;
        for (let i = 0; i < node.length; ) {
          const next = i + (node.data.codePointAt(i)! > 65535 ? 2 : 1);
          range.setStart(node, i);
          range.setEnd(node, next);
          const glyph = range.getBoundingClientRect();
          if (glyph.width > 0.1) {
            if (previous && Math.abs(previous.top - glyph.top) > 1) {
              range.setStart(node, start);
              range.setEnd(node, i);
              line(start, i, range.getBoundingClientRect());
              start = i;
            }
            previous = glyph;
          }
          i = next;
        }
        range.setStart(node, start);
        range.setEnd(node, node.length);
        line(start, node.length, range.getBoundingClientRect());
      },
      box(el: Element, cs: CSSStyleDeclaration, opacity: number) {
        const r = rect(el.getBoundingClientRect());
        if (!r.w || !r.h) return;
        const fill = ink(cs.backgroundColor, opacity);
        const sides = ["top", "right", "bottom", "left"].map((side) => {
          const width = parseFloat(cs.getPropertyValue("border-" + side + "-width"));
          const paint = width ? ink(cs.getPropertyValue("border-" + side + "-color"), opacity) : undefined;
          return paint ? { ...paint, width } : undefined;
        });
        const stroke = sides.every((p) => JSON.stringify(p) === JSON.stringify(sides[0])) ? sides[0] : undefined;
        if (fill || stroke)
          marks.push({ ...r, kind: "box", fill, stroke, radius: parseFloat(cs.borderTopLeftRadius) || 0 });
        if (!stroke)
          sides.forEach((pen, i) => {
            if (!pen) return;
            const { x, y, w, h } = r,
              b = pen.width / 2;
            marks.push({
              kind: "line",
              stroke: pen,
              x: x + (i === 1 ? w - b : i === 3 ? b : 0),
              y: y + (i === 2 ? h - b : i === 0 ? b : 0),
              w: i % 2 ? 0 : w,
              h: i % 2 ? h : 0,
            });
          });
      },
      async raster(image: HTMLImageElement, r: Rect, opacity: number) {
        await image.decode();
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(r.w * 2));
        out.height = Math.max(1, Math.round(r.h * 2));
        const ctx = out.getContext("2d")!;
        ctx.globalAlpha = opacity;
        ctx.drawImage(image, 0, 0, out.width, out.height);
        marks.push({ ...r, kind: "png", data: out.toDataURL("image/png") });
      },
      async svg(el: SVGSVGElement, opacity: number) {
        const bounds = rect(el.getBoundingClientRect());
        const copy = el.cloneNode(true) as SVGSVGElement;
        const native: Mark[] = [];
        const originals = [el, ...el.querySelectorAll("*")];
        const clones = [copy, ...copy.querySelectorAll("*")];
        const icon = el.classList.contains("ic") || (bounds.w <= 64 && bounds.h <= 64);
        let rasterize = false;
        for (const [i, g] of originals.entries()) {
          const cs = getComputedStyle(g),
            clone = clones[i]!;
          const props = [
            "fill",
            "fill-opacity",
            "stroke",
            "stroke-width",
            "stroke-opacity",
            "stroke-dasharray",
            "stroke-linecap",
            "stroke-linejoin",
            "opacity",
            "visibility",
            "display",
            "color",
          ];
          clone.setAttribute("style", props.map((k) => k + ":" + cs.getPropertyValue(k)).join(";"));
          if (!(g instanceof SVGGraphicsElement) || g === el || g.tagName === "g" || g.closest("defs")) continue;
          const m = g.getScreenCTM();
          if (!m) throw Error("missing_svg_matrix");
          const k = Math.hypot(m.a, m.b);
          const r = rect(g.getBoundingClientRect());
          const alpha = opacity * Number(cs.opacity);
          const fill = ink(cs.fill, alpha * Number(cs.fillOpacity));
          const border = ink(cs.stroke, alpha * Number(cs.strokeOpacity));
          const stroke = border ? { ...border, width: parseFloat(cs.strokeWidth) * k } : undefined;
          if (g instanceof SVGTextElement) {
            native.push({ ...r, kind: "text", runs: [run(g, g.textContent ?? "", alpha, k)] });
          } else if (!icon && (g.tagName === "circle" || g.tagName === "rect" || g.tagName === "ellipse")) {
            native.push({
              ...r,
              kind: "box",
              fill,
              stroke,
              ellipse: g.tagName !== "rect",
              radius: parseFloat(g.getAttribute("rx") ?? "0") * k,
            });
          } else if (!icon && g instanceof SVGLineElement && stroke) {
            const a = new DOMPoint(g.x1.baseVal.value, g.y1.baseVal.value).matrixTransform(m);
            const b = new DOMPoint(g.x2.baseVal.value, g.y2.baseVal.value).matrixTransform(m);
            native.push({ ...r, kind: "line", stroke, flip: (b.x - a.x) * (b.y - a.y) < 0 });
          } else if (
            !icon &&
            stroke &&
            g.tagName === "path" &&
            /^M[\d .,-]+[HV][\d .,-]+$/iu.test(g.getAttribute("d") ?? "")
          ) {
            native.push({ ...r, kind: "line", stroke });
          } else {
            rasterize = true;
            continue;
          }
          clone.remove();
        }
        if (rasterize) {
          copy.setAttribute("width", String(bounds.w));
          copy.setAttribute("height", String(bounds.h));
          const image = new Image();
          image.src =
            "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
          await raster(image, bounds, opacity);
        }
        marks.push(...native);
      },
      async walk(node: Node, opacity: number): Promise<void> {
        if (node instanceof Text) {
          textNode(node, opacity);
          return;
        }
        if (!(node instanceof Element)) return;
        const cs = getComputedStyle(node);
        opacity *= Number(cs.opacity);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.clipPath === "inset(50%)" || !opacity) return;
        if (node instanceof SVGSVGElement) {
          await svg(node, opacity);
          return;
        }
        if (node instanceof HTMLImageElement) {
          if (!node.classList.contains("cover-art"))
            await raster(node, rect(node.getBoundingClientRect()), opacity);
          return;
        }
        box(node, cs, opacity);
        for (const child of node.childNodes) await walk(child, opacity);
      },
    };
    const frame = section.querySelector<HTMLElement>(":scope > .frame")!;
    await walk(frame, 1);
    slides.push({ marks, clip: { x: base.left + scrollX, y: base.top + scrollY, width: base.width, height: base.height } });
    // The only visible content on the plate is the atmosphere and any
    // full-bleed cover art. In particular no text is baked into the image.
    frame.style.visibility = "hidden";
    const art = frame.querySelector<HTMLElement>(".cover-art");
    if (art) art.style.visibility = "visible";
  }
  return slides;
}
