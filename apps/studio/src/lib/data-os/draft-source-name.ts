/** The setup is authoritative. This request only suggests a label. */
export async function draftSourceName(workspaceId:string, signal:AbortSignal, request:typeof fetch = fetch) {
  const empty = { denied:false, name:null };
  try {
    const response = await request(`/api/data-os/signal/${workspaceId}/sources`, {cache:"no-store", signal});
    if ([401,403,404].includes(response.status)) return { denied:true, name:null };
    if (!response.ok) return empty;
    const payload = await response.json();
    if (payload.workspace_id !== workspaceId || !Array.isArray(payload.sources)) return empty;
    const manual = payload.sources.filter((row:Record<string,unknown>) =>
      row.source_contract_version==="signal-data-source-connector-v1" && row.provider==="sentione"
        && row.connection_method==="manual-csv" && row.status==="active");
    return manual.length===1 && typeof manual[0].name==="string"
      ? { denied:false, name:manual[0].name.trim() || null } : empty;
  } catch {
    return empty;
  }
}
