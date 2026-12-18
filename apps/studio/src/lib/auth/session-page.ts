import { createHash } from "node:crypto";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { loginPath, safeSessionReturnPath, sessionRefreshPath } from "./redirects";

const { color, font, text, space, radius, shadow } = tokens;
// No application shell, hydration or client-side navigation at the session boundary.
const style = `@font-face{font-family:"Product Sans";src:url(/fonts/ProductSans-Regular.ttf)}
body{margin:0;display:grid;min-height:100dvh;place-items:center;background:${color.work};color:${color.ink};font:${text.md} ${font.family}}
main{margin:${space[4]};padding:${space[6]};background:${color.canvas};border-radius:${radius.surface};box-shadow:${shadow.rest}}
h1{font-size:${text.lg};margin:0 0 ${space[5]}}
a{display:block;text-align:center;text-decoration:none;color:${color.inverse};background:${color.ink};padding:${space[3]} ${space[4]};border-radius:${radius.control}}`;
const digest = createHash("sha256").update(style).digest("base64");

export function sessionPage(request: Request, status: 200 | 503) {
  const es = request.headers.get("accept-language")?.toLowerCase().split(",")
    .map((entry) => {
      const [tag = "", weight = "1"] = entry.trim().split(/;\s*q=/);
      return { tag: tag.split("-")[0] ?? "", q: Number(weight) };
    })
    .filter(({ tag, q }) => ["es", "en"].includes(tag) && q > 0)
    .sort((a, b) => b.q - a.q)[0]?.tag === "es";
  const next = safeSessionReturnPath(new URL(request.url).searchParams.get("next"), "/studio");
  const title = status === 200 ? "Noisia Studio" : es ? "No pudimos recuperar tu sesión" : "We couldn’t restore your session";
  const action = status === 200
    ? es ? "Continuar a Noisia Studio" : "Continue to Noisia Studio"
    : es ? "Iniciar sesión de nuevo" : "Sign in again";
  const href = (status === 200 ? sessionRefreshPath(next) : loginPath(next))
    .replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
  return new Response(`<!doctype html><html lang="${es ? "es-MX" : "en-US"}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${style}</style></head>
<body><main><h1>${title}</h1><a href="${href}">${action}</a></main></body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Security-Policy": `default-src 'none'; style-src 'sha256-${digest}'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      "Vary": "Cookie, Accept-Language, Sec-Fetch-Site, Sec-Fetch-Mode, Sec-Fetch-Dest",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
