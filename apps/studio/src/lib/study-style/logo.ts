import { get } from "node:https";
import { lookup } from "node:dns/promises";
import { isIPv4 } from "node:net";
import { createElement, type ComponentType } from "react";
import { renderIcon } from "./svg-render";
import { z } from "zod";
import { offline } from "./media";

const limit = 512 * 1024;
export const commons = "commons.wikimedia.org";
const uploads = "upload.wikimedia.org";
export type Download = (url: URL) => Promise<Response>;
export function allowedUrl(raw: string, domain?: string) {
  const url = new URL(raw);
  if (
    url.protocol !== "https:" ||
    url.hostname === uploads ||
    url.port ||
    url.username ||
    url.password ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(url.hostname) ||
    (url.hostname !== domain && url.hostname !== commons)
  )
    throw Error("host");
  return url;
}
function publicAddress(ip: string) {
  return (
    isIPv4(ip) &&
    !/^(?:0|10|127|169\.254|172\.(?:1[6-9]|2\d|3[01])|192\.(?:0|168)|100\.(?:6[4-9]|[78]\d|9\d|1[01]\d|12[0-7])|198\.(?:1[89]|51)|203\.0\.113|22[4-9]|2[3-5]\d)\./.test(
      ip,
    )
  );
}
// Pin the checked address. TLS verification and SNI still use the declared server name.
const download: Download = async (url) => {
  const signal = AbortSignal.timeout(4500);
  const { address } = await Promise.race([
    lookup(url.hostname, { family: 4 }),
    new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(Error("timeout")), { once: true });
    }),
  ]);
  if (!publicAddress(address)) throw Error("address");
  return new Promise((resolve, reject) => {
    get(
      url,
      {
        agent: false,
        signal,
        family: 4,
        lookup: (_host, _opts, done) => done(null, address, 4),
        headers: { "User-Agent": "StudyLogo/1.0 (study design asset verification)" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > limit) res.destroy(Error("size"));
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => {
          if (res.statusCode !== 200) reject(Error("invalid_response"));
          else resolve(new Response(Buffer.concat(chunks).toString("utf8")));
        });
      },
    ).on("error", reject);
  });
};
export async function loadSvg(raw: string, domain?: string, request: Download = download) {
  const url = allowedUrl(raw, domain);
  return fetchSvg(url, request);
}
async function fetchSvg(url: URL, request: Download) {
  const response = await request(url);
  if (response.status !== 200 || response.redirected || Number(response.headers.get("content-length")) > limit)
    throw Error("invalid_response");
  const svg = await response.text();
  if (Buffer.byteLength(svg) > limit) throw Error("size");
  return cleanSvg(svg);
}
export async function cleanSvg(raw: string) {
  if (
    Buffer.byteLength(raw) > limit ||
    /<!|<\?|<\s*(?:script|foreignObject)|\bon\w+\s*=/i.test(raw.replace(/^<\?xml[^?]*\?>/, ""))
  )
    throw Error("unsafe_svg");
  const svg = await offline((page) =>
    page.evaluate((raw) => {
      const doc = new DOMParser().parseFromString(raw, "image/svg+xml");
      if (doc.documentElement.localName !== "svg" || doc.querySelector("parsererror")) throw Error("invalid_svg");
      const nodes = doc.querySelectorAll("*");
      if (nodes.length > 3000) throw Error("size");
      for (const el of nodes) {
        if (
          el.namespaceURI !== "http://www.w3.org/2000/svg" ||
          !/^(svg|path|rect|circle|ellipse|polygon|polyline|line|g|title|desc|defs|linearGradient|radialGradient|stop|clipPath)$/.test(
            el.tagName,
          )
        )
          throw Error("unsafe_svg");
        for (const a of el.getAttributeNames()) {
          const v = el.getAttribute(a)!;
          if (a === "xmlns" && v === "http://www.w3.org/2000/svg") continue;
          if (
            !/^(id|viewBox|d|points|fill|fill-rule|fill-opacity|clip-rule|clip-path|stroke|stroke-width|stroke-linecap|stroke-linejoin|opacity|transform|width|height|x[12]?|y[12]?|cx|cy|r|rx|ry|offset|stop-color|stop-opacity|gradientUnits|gradientTransform)$/.test(
              a,
            ) ||
            (!/^url\(#[\w-]+\)$/.test(v) && !/^[\w# .,%+-]*(?:\([\d .,%+-]+\)[a-zA-Z ]*)*$/u.test(v))
          )
            throw Error("unsafe_svg");
        }
      }
      const el = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement;
      document.body.appendChild(el);
      const { x, y, width, height } = el.getBBox();
      if (!(width > 0 && height > 0 && width < 1e6 && height < 1e6)) throw Error("empty_logo");
      el.removeAttribute("width");
      el.removeAttribute("height");
      el.setAttribute("viewBox", [x, y, width, height].join(" "));
      return new XMLSerializer().serializeToString(el);
    }, raw),
  );
  if (Buffer.byteLength(svg) > limit) throw Error("size");
  return svg;
}

export async function simpleMark(name: string) {
  const icons = await import("@icons-pack/react-simple-icons");
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const key = Object.keys(icons).find((k) => k.toLowerCase() === "si" + slug);
  if (!key) return;
  const component = Reflect.get(icons, key) as ComponentType<{ color: string }>;
  const color = Reflect.get(icons, key + "Hex");
  if (!/^#[0-9a-f]{6}$/i.test(color)) return;
  const raw=renderIcon(createElement(component, { color: "#ffffff" }));
  // The export slug drops punctuation. It is not a proof of identity.
  const title=raw.match(/<title>(.*?)<\/title>/)?.[1]?.replaceAll("&amp;","&");
  if (title?.trim().toLowerCase()!==name.trim().toLowerCase()) return;
  return raw.replace(
    /<title>.*?<\/title>/,
    `<rect width="24" height="24" fill="${color}"/>`,
  );
}
export type BrandCard = { name: string; domain?: string; official?: string; parent?: string };
export async function logoCandidates(card: BrandCard, request: Download = download, mark = simpleMark) {
  // Preserve stored step IDs for previously approved artwork.
  const svg = await mark(card.name);
  if (svg) return { step: 2, source: "Simple Icons", svg, name: card.name };
  const direct = card.official ?? (card.domain ? "https://" + card.domain + "/logo.svg" : null);
  if (direct) {
    try {
      return { step: 1, source: direct, svg: await loadSvg(direct, card.domain, request), name: card.name };
    } catch {
      /* Unavailable or unsafe artwork never enters storage. */
    }
  }
  try {
    const api = new URL("https://" + commons + "/w/api.php");
    api.search = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrsearch: card.name + " logo filetype:svg",
      gsrnamespace: "6",
      gsrlimit: "1",
      prop: "imageinfo",
      iiprop: "url",
      format: "json",
      formatversion: "2",
    }).toString();
    const reply = await request(api);
    if (reply.status !== 200 || reply.redirected) throw Error("invalid_response");
    const raw = await reply.text();
    if (Buffer.byteLength(raw) > limit) throw Error("size");
    const source = z.string().url().parse(JSON.parse(raw)?.query?.pages?.[0]?.imageinfo?.[0]?.url);
    // Only a Commons API result can authorize a direct Wikimedia file.
    const file = new URL(source);
    if (
      file.origin !== "https://" + uploads ||
      file.username ||
      file.password ||
      !/^\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/]+\.svg$/i.test(file.pathname) ||
      file.search ||
      file.hash
    )
      throw Error("host");
    return { step: 1, source, svg: await fetchSvg(file, request), name: card.name };
  } catch {
    /* No licensed source inside the allowlist. */
  }
  const parent = card.parent && (await mark(card.parent));
  if (parent) return { step: 3, source: card.parent!, svg: parent, name: card.name, label: card.name };
  return { step: 4, source: "text", name: card.name, allText: true };
}
