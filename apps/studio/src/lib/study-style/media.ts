import { embedArtwork } from "../study-page/embed";
import type { Page } from "playwright";

export async function offline<T>(run: (page: Page) => Promise<T>) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    headless: true,
    env: { LANG: "en_US.UTF-8" },
    args: ["--disable-background-networking"],
  });
  try {
    const page = await browser.newPage({ offline: true, serviceWorkers: "block" });
    await page.route("**/*", (route) => route.abort());
    return await run(page);
  } finally {
    await browser.close();
  }
}

export type Box = [number, number, number, number];
export async function bakePhoto(
  png: string,
  shape: "cover" | "divider" | "portrait",
  boxes: Box[],
  moved?: (boxes: Box[]) => void,
) {
  if (png.length > 20_000_000 || !boxes.length) throw Error("invalid_photo");
  const encoded = await offline((page) =>
    page.evaluate(
      async ({ png, shape, boxes, relocate }) => {
        const image = new Image();
        image.src = "data:image/png;base64," + png;
        await image.decode();
        const portrait = shape === "portrait";
        if (image.width !== (portrait ? 1024 : 1536) || image.height !== (portrait ? 1536 : 1024))
          throw Error("invalid_size");
        const canvas = document.createElement("canvas");
        const w = (canvas.width = portrait ? 1024 : 1920),
          h = (canvas.height = portrait ? 1536 : 1080);
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, w, h);
        const width = (image.width * h) / image.height;
        ctx.drawImage(image, w - width, 0, width, h);
        if (!portrait) {
          const [a, b] = shape === "divider" ? [0.46, 0.78] : [0.36, 0.68];
          for (let x = 0; x < w * b; x++) {
            const t = Math.max(0, (x / w - a) / (b - a));
            ctx.globalAlpha = 1 - t * t * (3 - 2 * t);
            ctx.fillRect(x, 0, 1, h);
          }
          ctx.globalAlpha = 1;
        }
        // Measure the final JPEG. Text boxes never change any pixels.
        for (const crop of portrait ? [false] : [false,true]) {
          if(crop) {
            // Keep the right-hand subject at full scale and reserve a fixed
            // column outside the photo. No pixels are painted over the subject.
            const start=Math.round(w*.56);
            ctx.fillRect(0,0,w,h);
            const sourceWidth=(w-start)*image.height/h;
            ctx.drawImage(image,image.width-sourceWidth,0,sourceWidth,image.height,start,0,w-start,h);
          }
          const result = canvas.toDataURL("image/jpeg", 0.94);
          const sealed = new Image();
          sealed.src = result;
          await sealed.decode();
          ctx.drawImage(sealed, 0, 0);
          let best: typeof boxes | undefined;
          let brightest = -1;
          // Try the original first. Translate the whole group only after a failed contrast check.
          const shifts = new Set([0]);
          if (relocate) {
            shifts.add(-Math.min(...boxes.map((b) => b[0])));
            shifts.add(w - Math.max(...boxes.map((b) => b[2])));
          }
          candidate: for (const dx of shifts) {
            const layout = boxes.map<Box>(([x, y, r, b]) => [x + dx, y, r + dx, b]);
            let minimum = 1;
            for (const [x, y, right, bottom] of layout) {
              if (x < 0 || y < 0 || right > w || bottom > h || x >= right || y >= bottom) throw Error("invalid_box");
              const pixels = ctx.getImageData(x, y, right - x, bottom - y).data;
              let dark = 0,
                total = 0;
              for (let p = 0; p < pixels.length; p += 4) {
                const l = Math.round(0.299 * pixels[p]! + 0.587 * pixels[p + 1]! + 0.114 * pixels[p + 2]!) / 255;
                if (l < 0.98) dark++;
                total += l;
              }
              if (dark * 400 >= pixels.length) continue candidate;
              minimum = Math.min(minimum, (total * 4) / pixels.length);
            }
            if (!dx) return { jpeg: result.split(",")[1]!, best: undefined };
            if (minimum > brightest) {
              best = layout;
              brightest = minimum;
            }
          }
          if (best) return { jpeg: result.split(",")[1]!, best };
        }
        throw Error("low_luminance");
      },
      { png, shape, boxes, relocate: !!moved },
    ),
  );
  if (encoded.best) moved?.(encoded.best);
  return Buffer.from(encoded.jpeg, "base64");
}

// Only the current brand's images can leave storage for a visual comparison.
export async function contactSheet(files: Buffer[]) {
  if (!files.length || files.length > 30) throw Error("invalid_sheet");
  return offline((page) =>
    page.evaluate(
      async (sources) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1200;
        canvas.height = Math.ceil(sources.length / 5) * 160;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        for (const [index, src] of sources.entries()) {
          const image = new Image();
          image.src = src;
          await image.decode();
          const scale = Math.min(236 / image.width, 156 / image.height);
          ctx.drawImage(
            image,
            (index % 5) * 240,
            Math.floor(index / 5) * 160,
            image.width * scale,
            image.height * scale,
          );
        }
        return canvas.toDataURL("image/jpeg", 0.84).split(",")[1]!;
      },
      files.map((file) => "data:image/jpeg;base64," + file.toString("base64")),
    ),
  );
}

// Theme marks use the same cache and renderer as the document batch.
export async function sealedAsset(source: string) {
  const { image } = await embedArtwork({ image: source }, "logo");
  return image;
}
