import { copyBoxes } from "../study-spec/image-plan";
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
export async function bakePhoto(png: string, shape: "cover" | "divider" | "portrait", boxes: Box[]) {
  if (png.length > 20_000_000 || !boxes.length) throw Error("invalid_photo");
  const encoded = await offline((page) =>
    page.evaluate(
      async ({ png, shape, boxes }) => {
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
        // Copy can also sit on the photographic side. Feather only the local
        // area, leaving the subject outside the copy untouched. Check the JPEG below.
        for (const [x, y, right, bottom] of boxes) {
          if (x >= right || y >= bottom) throw Error("invalid_box");
          const margin = 16;
          ctx.save();
          ctx.shadowBlur = 72;
          ctx.shadowColor = "white";
          ctx.fillRect(x - margin, y - margin, right - x + 2 * margin, bottom - y + 2 * margin);
          ctx.restore();
        }
        const result = canvas.toDataURL("image/jpeg", 0.94);
        image.src = result;
        await image.decode();
        ctx.drawImage(image, 0, 0);
        for (const [x, y, right, bottom] of boxes) {
          if (x < 0 || y < 0 || right > w || bottom > h || x >= right || y >= bottom) throw Error("invalid_box");
          const pixels = ctx.getImageData(x, y, right - x, bottom - y).data;
          let dark = 0;
          for (let p = 0; p < pixels.length; p += 4) {
            const l = Math.round(0.299 * pixels[p]! + 0.587 * pixels[p + 1]! + 0.114 * pixels[p + 2]!) / 255;
            if (l < 0.98) dark++;
          }
          if (dark * 400 >= pixels.length) throw Error("low_luminance");
        }
        return result.split(",")[1]!;
      },
      { png, shape, boxes: copyBoxes(shape, boxes) },
    ),
  );
  return Buffer.from(encoded, "base64");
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
