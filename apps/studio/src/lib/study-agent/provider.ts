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
export async function withRenderRetry<T>(stage:"review"|"slides"|"stories",work:()=>Promise<T>,sleep=delay) {
  for(let attempt=0;;attempt++){
    try { return await work(); }
    catch(error) {
      const cause=renderFailure(error);
      console.warn("study_visual_failure",{stage,cause,attempt});
      if(attempt || !["study_render_timeout","story_render_timeout","browser_closed","chromium_unavailable"].includes(cause))throw error;
      await sleep(1000);
    }
  }
}
