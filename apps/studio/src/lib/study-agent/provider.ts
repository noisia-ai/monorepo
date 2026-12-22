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
      /^(?:agent_unavailable|agent_disconnected|turn_superseded|ETIMEDOUT|ECONNRESET|EAI_AGAIN)$/.test(code) ? code : "transport",
    request_id: typeof id === "string" && /^req_[\w-]{1,100}$/.test(id) ? id : null,
  });
}
