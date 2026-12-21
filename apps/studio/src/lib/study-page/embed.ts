import { createHash } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import { withStudyPage } from "./chromium";
import { studyHead } from "./policy";

const svgPrefix = "data:image/svg+xml;base64,";
const limit = 64 * 1024 * 1024;
const cache = new Map<string, string>();
// Keep only hashes, with a separate bound so a burst of failures cannot evict PNGs.
const failures = new Map<string, number>();
const retryAfter = 10 * 60 * 1000;
const pending = new Map<string, Promise<string | undefined>>();
let size = 0;

function remember(hash: string, png: string) {
  // Data URLs are ASCII. Count their full base64 length, not just the decoded PNG.
  if (png.length > limit) return;
  while (size + png.length > limit) {
    const first = cache.keys().next().value!;
    size -= cache.get(first)!.length;
    cache.delete(first);
  }
  cache.set(hash, png);
  size += png.length;
}

// Browser decoding may silently replace invalid dimensions with a default,
// and a canvas can turn a zero dimension into a one-pixel strip.
function validSvg(bytes: Buffer) {
  const xml = bytes.toString("utf8");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return false;
  try {
    const root = new DOMParser({
      onError() {
        throw Error("invalid_svg");
      },
    }).parseFromString(xml, "image/svg+xml").documentElement;
    if (root?.localName !== "svg") return false;
    for (const name of ["width", "height"]) {
      if (!root.hasAttribute(name)) continue;
      const match = /^(\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:px|em|ex|cm|mm|in|pt|pc|%)?$/i.exec(
        root.getAttribute(name)!.trim(),
      );
      const n = Number(match?.[1]);
      if (!Number.isFinite(n) || n <= 0) return false;
    }
    if (root.hasAttribute("viewBox")) {
      const parts = root
        .getAttribute("viewBox")!
        .trim()
        .split(/\s*,\s*|\s+/);
      // Origins may be negative or zero. Only the last two numbers are extents.
      if (
        parts.length !== 4 ||
        parts.some((v) => !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v) || !Number.isFinite(Number(v))) ||
        Number(parts[2]) <= 0 ||
        Number(parts[3]) <= 0
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function validArtworkPng(bytes: Buffer) {
  if (
    bytes.length < 45 ||
    bytes.subarray(0, 16).toString("hex") !== "89504e470d0a1a0a0000000d49484452" ||
    bytes.subarray(-12).toString("hex") !== "0000000049454e44ae426082"
  )
    return false;
  const w = bytes.readUInt32BE(16),
    h = bytes.readUInt32BE(20);
  return Math.min(w, h) >= 8 && Math.max(w, h) <= 20 * Math.min(w, h);
}

async function paint(batch: Map<string, string>) {
  const results = new Map<string, string>();
  try {
    await withStudyPage(studyHead("en-US") + "</head><body></body></html>", async (page) => {
      for (const [hash, src] of batch) {
        try {
          const png = await page.evaluate(async (url) => {
            const image = new Image();
            image.src = url;
            await image.decode();
            if (!(image.naturalWidth > 0 && image.naturalHeight > 0)) return;
            const scale = Math.min(1920 / image.naturalWidth, 1080 / image.naturalHeight);
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(image.naturalWidth * scale);
            canvas.height = Math.round(image.naturalHeight * scale);
            canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL("image/png");
          }, src);
          const data = png && /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(png)?.[1];
          if (png && data && validArtworkPng(Buffer.from(data, "base64"))) results.set(hash, png);
        } catch {
          /* Isolate a broken image from the rest of the batch. */
        }
      }
    });
  } catch {
    /* Preserve completed siblings on a browser timeout. */
  }
  return results;
}

// Callers supply authorized bytes, never storage keys or remote URLs. Missing
// entries become located findings when resolving the document.
export async function embedArtwork(assets: Record<string, string>): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const batch = new Map<string, string>(),
    keys = new Map<string, string>();
  for (const [id, src] of Object.entries(assets)) {
    if (!src.startsWith(svgPrefix)) {
      result[id] = src;
      continue;
    }
    const bytes = Buffer.from(src.slice(svgPrefix.length), "base64");
    const hash = createHash("sha256").update(bytes).digest("hex");
    const cached = cache.get(hash);
    if (cached) {
      cache.delete(hash);
      cache.set(hash, cached);
      result[id] = cached;
      continue;
    }
    const until = failures.get(hash);
    if (until !== undefined) {
      if (until > Date.now()) continue;
      failures.delete(hash);
    }
    if (!pending.has(hash) && !batch.has(hash)) {
      if (!validSvg(bytes)) continue;
      batch.set(hash, svgPrefix + bytes.toString("base64"));
    }
    keys.set(id, hash);
  }
  if (batch.size) {
    const job = paint(batch);
    for (const hash of batch.keys())
      pending.set(
        hash,
        job.then((results) => {
          pending.delete(hash);
          const png = results.get(hash);
          if (png) remember(hash, png);
          else {
            if (failures.size >= 4096) failures.delete(failures.keys().next().value!);
            failures.set(hash, Date.now() + retryAfter);
          }
          return png;
        }),
      );
  }
  await Promise.all(
    [...keys].map(async ([id, hash]) => {
      const png = await pending.get(hash);
      if (png) result[id] = png;
    }),
  );
  return result;
}
