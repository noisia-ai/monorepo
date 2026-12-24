// SDK exceptions include the request body, response and authentication headers.
// Log only allowlisted identifiers. A chapter suffix may come from the plan.
export function providerEvent(stage: string, error: unknown) {
  const failure = error instanceof Error && error.message==="agent_disconnected" ? error.cause ?? error : error;
  const e = failure as { status?: number; code?: string; request_id?: string; requestID?: string; headers?: Headers };
  const id = e?.request_id ?? e?.requestID ?? e?.headers?.get?.("request-id");
  const code = e?.code ?? (error instanceof Error ? error.message : "");
  console.warn("study_provider_failure", {
    provider: "anthropic",
    stage: /^(?:plan|hallazgos|apertura|capitulo-c\d+|cierre|revision|lista|historias|listo|revisor)$/.test(stage) ? stage : "estudio",
    code: Number.isInteger(e?.status) ? e.status :
      failure instanceof Error && ["TimeoutError","APIConnectionTimeoutError"].includes(failure.name) ? "timeout" :
      /^(?:agent_unavailable|agent_disconnected|turn_superseded|ETIMEDOUT|ECONNRESET|EAI_AGAIN)$/.test(code) ? code : "transport",
    request_id: typeof id === "string" && /^req_[\w-]{1,100}$/.test(id) ? id : null,
  });
}

export const delay = (ms:number) => new Promise<void>(resolve=>setTimeout(resolve,ms));
const renderCodes = new Set(["study_render_timeout","story_render_timeout","chromium_unavailable","invalid_story_render","invalid_study_image","imagen_invalida","missing_frames",
  "invalid_slide_selection","unsealed_study_asset","unsealed_study_document","MODULE_NOT_FOUND","ENOENT"]);
export function renderFailure(error:unknown) {
  const e=error as {name?:string;message?:string;code?:string}|undefined;
  if(e?.name==="TimeoutError" || e?.message==="study_render_timeout") return "study_render_timeout";
  if(/Target page, context or browser has been closed|Target crashed|browser has disconnected/i.test(e?.message ?? ""))return "browser_closed";
  return [e?.code,e?.message].find(code=>code && renderCodes.has(code)) ?? "render_failed";
}
// Preserve the original exception for callers that handle validation and retries.
// A generic timeout outside the renderer is not evidence of a Chromium failure.
const renderCauses = new WeakMap<object, string>();
const toolCodes = new Set([
  "ref_resuelve", "referencia_privada", "asset_missing", "study_changed", "study_disabled",
  "study_required", "study_unavailable", "lease_changed", "theme_changed", "invalid_theme",
  "review_changed", "review_required", "review_invalid", "review_cap", "projection_failed",
  "proyeccion_invalida", "detalle_no_disponible", "publicacion_no_disponible", "scene_busy",
  "locked", "upload_unavailable", "story_unavailable", "logo_not_approved", "archive_failed",
  "ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "TimeoutError", "TypeError", "RangeError",
  "23502", "23503", "23505", "23514", "40001", "40P01", "42501", "55P03", "57014",
  ...renderCodes,
]);
export function toolDiagnostic(error: unknown) {
  if (!error || typeof error !== "object") return "tool_failed";
  const e = error as { code?: unknown; message?: unknown; name?: unknown };
  return renderCauses.get(error) ??
    [e.code, e.message, e.name].find((code): code is string => typeof code === "string" && toolCodes.has(code)) ??
    "tool_failed";
}

export async function withRenderRetry<T>(stage:"review"|"slides"|"stories",work:()=>Promise<T>,sleep=delay) {
  for(let attempt=0;;attempt++){
    try { return await work(); }
    catch(error) {
      const cause=renderFailure(error);
      console.warn("study_visual_failure",{stage,cause,attempt});
      if(attempt || !["study_render_timeout","story_render_timeout","browser_closed","chromium_unavailable"].includes(cause)) {
        if (error && typeof error === "object") renderCauses.set(error, cause);
        throw error;
      }
      await sleep(1000);
    }
  }
}
