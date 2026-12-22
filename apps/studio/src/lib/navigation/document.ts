import { isRedirectError } from "next/dist/client/components/redirect-error";

export function isDocument(request: Request) {
  const mode = request.headers.get("sec-fetch-mode");
  return (
    mode === "navigate" ||
    ["document", "iframe"].includes(request.headers.get("sec-fetch-dest") ?? "") ||
    (!mode && !!request.headers.get("accept")?.includes("text/html"))
  );
}

/** Keep programmatic contracts, authorized attachments, SDK redirects and the
 * two trusted HTML renderers intact. Never put the failed URL in the fallback. */
export async function documentResponse(request: Request, run: () => Promise<Response>, allowHtml = false) {
  if (!isDocument(request)) return run();
  try {
    const response = await run();
    if (response.status >= 300 && response.status < 400 && response.headers.has("location")) return response;
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && response.body && /^attachment(?:\s*;|$)/i.test(response.headers.get("content-disposition") ?? ""))
      return response;
    if (allowHtml && response.ok && response.body && /^text\/html(?:\s*;|$)/i.test(type)) return response;
    void response.body?.cancel().catch(() => {});
  } catch (error) {
    if (isRedirectError(error)) throw error;
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/link-unavailable",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
