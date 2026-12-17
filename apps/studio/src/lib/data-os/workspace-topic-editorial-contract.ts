/** Browser contract: no plans, source text, configuration, ledger IDs or provider switches. */
export const editorialUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(v);
export const editorialQuote = (v: unknown): v is string => typeof v === "string" && /^v[12]\.[0-9]{10}\.[a-f0-9]{64}$/u.test(v);
export const editorialMoney = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9]\d{0,18})$/u.test(v);
const POSTGRES_BIGINT_MAX = 9_223_372_036_854_775_807n;
/** The authorized amount is policy-owned; only PostgreSQL's storage range bounds it. */
export const editorialCap = (v: unknown): v is string => editorialMoney(v) && BigInt(v) > 0n && BigInt(v) <= POSTGRES_BIGINT_MAX;
const editorialQuoteCap = (reference: string, value: unknown): value is string | null => reference.startsWith("v2.") && value === null || editorialCap(value)
  && (reference.startsWith("v2.") || BigInt(value) <= 30_000_000n);
export const editorialKey = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._:-]{8,200}$/u.test(v);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: Record<string, unknown>, expected: string[]) => Object.keys(v).sort().join() === expected.sort().join();
export type WorkspaceTopicEditorialCommandV1 =
  | { action: "start_editorial"; numeric_execution_id: string }
  | { action: "authorize_editorial"; numeric_execution_id: string; quote_reference: string; confirmed_maximum_micro_usd: string | null }
  | { action: "retry_editorial"; numeric_execution_id: string; execution_id: string }
  | { action: "complete_catalog"; numeric_execution_id: string; execution_id: string };
export function parseWorkspaceTopicEditorialCommandV1(v: unknown): WorkspaceTopicEditorialCommandV1 | null {
  if (!object(v) || !editorialUuid(v.numeric_execution_id)) return null;
  if (v.action === "start_editorial" && keys(v, ["action", "numeric_execution_id"]))
    return { action: v.action, numeric_execution_id: v.numeric_execution_id };
  if (v.action === "authorize_editorial" && keys(v, ["action", "numeric_execution_id", "quote_reference", "confirmed_maximum_micro_usd"])
    && editorialQuote(v.quote_reference) && editorialQuoteCap(v.quote_reference, v.confirmed_maximum_micro_usd))
    return { action: v.action, numeric_execution_id: v.numeric_execution_id, quote_reference: v.quote_reference, confirmed_maximum_micro_usd: v.confirmed_maximum_micro_usd };
  if ((v.action === "retry_editorial" || v.action === "complete_catalog") && keys(v, ["action", "numeric_execution_id", "execution_id"]) && editorialUuid(v.execution_id))
    return { action: v.action, numeric_execution_id: v.numeric_execution_id, execution_id: v.execution_id };
  return null;
}
export const editorialStates = ["not_requested", "preparing", "start_failed", "runtime_unavailable", "access_required", "source_required", "source_stale", "policy_required",
  "policy_action_required", "budget_unavailable", "quote_expired", "ready_to_authorize", "queued", "running", "failed", "review_ready", "consolidation_pending", "completed"] as const;
export type WorkspaceTopicEditorialViewV1 = {
  contract_version: "workspace-topic-editorial-view-v1"; workspace_id: string; numeric_execution_id: string;
  status: typeof editorialStates[number]; can_quote: boolean; can_retry: boolean; can_complete: boolean; activation: "not_activated";
  /** A failed, quiescent V1 owner can be superseded by the durable Message Batches path. */
  replaces_failed_v1?: boolean;
  start_error_code?: string;
  quote: null | { estimated_micro_usd?: string; reference: string; expires_at: string; maximum_micro_usd: string | null; group_count: number; screening_count: number; global_count: 0 | 1 };
  execution: null | { execution_id: string; status: "queued" | "running" | "failed" | "review_ready" | "consolidation_pending" | "completed";
    completed_screening_count: number; expected_screening_count: number; maximum_micro_usd: string | null;
    confirmed_micro_usd: string; reserved_micro_usd: string; ambiguous_micro_usd: string };
  batch_progress?: { topics:number;narratives:number;noise:number;insufficient_evidence:number;technical_errors:number;pending:number;
    /** Grammar-rate-limit decisions waiting for same-execution retry; never a terminal outcome. */
    recovering?:number;reused_results:number;batch_states:Record<string,number>;error_codes:string[] };
};
const natural = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const viewKeys = ["contract_version", "workspace_id", "numeric_execution_id", "status", "can_quote", "can_retry", "can_complete", "activation", "quote", "execution"];
const batchStates = ["prepared", "submitting", "submission_unknown", "in_progress", "canceling", "ended", "applied", "rejected"];
export type EditorialScreen = Omit<WorkspaceTopicEditorialViewV1, "quote"|"execution"> & {
  quote: null | (Omit<NonNullable<WorkspaceTopicEditorialViewV1["quote"]>, "estimated_micro_usd"|"maximum_micro_usd"> & {limit_reference: string});
  execution: null | Pick<NonNullable<WorkspaceTopicEditorialViewV1["execution"]>, "execution_id"|"status"|"completed_screening_count"|"expected_screening_count">;
};
const sealed = (x: unknown): x is string => typeof x==="string" && /^oq1\.[\w-]{48}$/u.test(x);
export function validEditorialScreen(v: unknown, workspace: string, numeric: string): v is EditorialScreen {
  return validate(v,workspace,numeric,true);
}
export function validWorkspaceTopicEditorialViewV1(v: unknown, workspace: string, numeric: string): v is WorkspaceTopicEditorialViewV1 {
  return validate(v,workspace,numeric,false);
}
function validate(v: unknown, workspace: string, numeric: string, screen: boolean) {
  if (!object(v) || !(keys(v, viewKeys) || keys(v, [...viewKeys, "start_error_code"]) || keys(v, [...viewKeys, "batch_progress"])
    || keys(v, [...viewKeys, "replaces_failed_v1"]) || keys(v, [...viewKeys, "batch_progress", "replaces_failed_v1"]))
    || v.contract_version !== "workspace-topic-editorial-view-v1" || v.workspace_id !== workspace || v.numeric_execution_id !== numeric
    || !editorialStates.includes(v.status as WorkspaceTopicEditorialViewV1["status"]) || v.activation !== "not_activated"
    || typeof v.can_quote !== "boolean" || typeof v.can_retry !== "boolean" || typeof v.can_complete !== "boolean") return false;
  if ("replaces_failed_v1" in v && v.replaces_failed_v1 !== true) return false;
  if ("start_error_code" in v && (v.status!=="start_failed" || typeof v.start_error_code!=="string"
    || !/^[a-z][a-z0-9_]{1,119}$/u.test(v.start_error_code))) return false;
  if (v.quote !== null) {
    const q = v.quote;
    if (!object(q) || (screen
      ? !keys(q, ["reference","expires_at","limit_reference","group_count","screening_count","global_count"]) || !sealed(q.limit_reference)
      : !(keys(q, ["reference", "expires_at", "maximum_micro_usd", "group_count", "screening_count", "global_count"]) || keys(q, ["estimated_micro_usd", "reference", "expires_at", "maximum_micro_usd", "group_count", "screening_count", "global_count"]))
      || "estimated_micro_usd" in q && !editorialMoney(q.estimated_micro_usd))
      || !editorialQuote(q.reference) || typeof q.expires_at !== "string" || !Number.isFinite(Date.parse(q.expires_at))
      || Math.floor(Date.parse(q.expires_at) / 1000) !== Number(q.reference.split(".")[1])
      || !screen && !editorialQuoteCap(q.reference, q.maximum_micro_usd) || !natural(q.group_count) || q.group_count < 1 || q.group_count > 5000
      || !natural(q.screening_count) || q.screening_count !== (q.reference.startsWith("v2.") ? q.group_count : Math.ceil(q.group_count / 40)) || (q.global_count !== 0 && q.global_count !== 1)
      || v.status !== "ready_to_authorize" || v.execution !== null || !v.can_quote) return false;
  } else if (v.status === "ready_to_authorize") return false;
  if (v.execution !== null) {
    const e = v.execution;
    if (!object(e) || !keys(e, ["execution_id", "status", "completed_screening_count", "expected_screening_count", ...(screen ? [] : ["maximum_micro_usd", "confirmed_micro_usd", "reserved_micro_usd", "ambiguous_micro_usd"])])
      || !editorialUuid(e.execution_id) || !["queued", "running", "failed", "review_ready", "consolidation_pending", "completed"].includes(String(e.status))
      || e.status !== v.status || !natural(e.completed_screening_count) || !natural(e.expected_screening_count)
      || e.expected_screening_count > 5000 || e.completed_screening_count > e.expected_screening_count
      || !screen && (e.maximum_micro_usd !== null && !editorialCap(e.maximum_micro_usd) || !editorialMoney(e.confirmed_micro_usd) || !editorialMoney(e.reserved_micro_usd)
      || !editorialMoney(e.ambiguous_micro_usd)) || v.can_quote || v.quote !== null) return false;
  } else if (["queued", "running", "failed", "review_ready", "consolidation_pending", "completed"].includes(String(v.status))) return false;
  if ("batch_progress" in v) {
    const p=v.batch_progress;
    if (!object(p) || !(keys(p,["topics","narratives","noise","insufficient_evidence","technical_errors","pending","reused_results","batch_states","error_codes"])
      || keys(p,["topics","narratives","noise","insufficient_evidence","technical_errors","pending","recovering","reused_results","batch_states","error_codes"]))
      || ![p.topics,p.narratives,p.noise,p.insufficient_evidence,p.technical_errors,p.pending,p.reused_results].every(natural)
      || "recovering" in p && !natural(p.recovering)
      || !object(p.batch_states) || !Array.isArray(p.error_codes) || p.error_codes.length>100
      || p.error_codes.some(code=>typeof code!=="string"||code.length>120||!/^[a-z][a-z0-9_]+$/u.test(code))
      || Object.entries(p.batch_states).some(([state,count])=>!batchStates.includes(state)||!natural(count))) return false;
    const counts=[p.topics,p.narratives,p.noise,p.insufficient_evidence,p.technical_errors,p.pending,p.recovering??0].map(Number);
    const execution=v.execution as WorkspaceTopicEditorialViewV1["execution"];
    if (execution && counts.reduce((sum,count)=>sum+count,0) !== execution.expected_screening_count) return false;
  }
  if (v.can_quote && !["not_requested", "start_failed", "ready_to_authorize"].includes(String(v.status))) return false;
  if (v.can_complete && (v.status !== "review_ready" || v.execution === null)) return false;
  return !v.can_retry || v.status === "failed" && v.execution !== null && (screen || (v.execution as Record<string, unknown>).ambiguous_micro_usd === "0");
}
type ScreenCommand = Exclude<WorkspaceTopicEditorialCommandV1,{action:"authorize_editorial"}> |
  {action:"authorize_editorial"; numeric_execution_id:string; quote_reference:string; limit_reference:string};
export function screenCommand(v: unknown): ScreenCommand | null {
  if (object(v) && v.action==="authorize_editorial") {
    if(!keys(v,["action","numeric_execution_id","quote_reference","limit_reference"]) ||
       !editorialUuid(v.numeric_execution_id) || !editorialQuote(v.quote_reference) || !sealed(v.limit_reference))return null;
    return {action:v.action,numeric_execution_id:v.numeric_execution_id,quote_reference:v.quote_reference,limit_reference:v.limit_reference};
  }
  const command=parseWorkspaceTopicEditorialCommandV1(v);
  return command?.action==="authorize_editorial" ? null : command;
}
export type WorkspaceTopicEditorialIntentV1 = { workspace_id: string; key: string; body: ScreenCommand };
export type WorkspaceTopicEditorialReceiptV1 = { contract_version: "workspace-topic-editorial-receipt-v1"; workspace_id: string;
  action: WorkspaceTopicEditorialCommandV1["action"]; numeric_execution_id: string; execution_id: string; idempotency_key: string; replayed: boolean; activation: "not_activated" };
export type WorkspaceTopicEditorialStartReceiptV2 = {contract_version:"workspace-topic-editorial-start-receipt-v2";
  workspace_id:string;action:"start_editorial";numeric_execution_id:string;start_id:string|null;
  execution_id:string|null;idempotency_key:string;replayed:boolean;activation:"not_activated"};
export function workspaceTopicEditorialIntentStorageKeyV1(workspace: string, numeric: string, actor: string) {
  return `noisia:topic-editorial-intent:v1:${actor}:${workspace}:${numeric}`;
}
/** Restores only the opaque idempotency key and its small public command; never evidence or a provider plan. */
export function restoreWorkspaceTopicEditorialIntentV1(raw: string | null, workspace: string, numeric: string): WorkspaceTopicEditorialIntentV1 | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!object(value) || !keys(value, ["workspace_id", "key", "body"]) || value.workspace_id !== workspace || !editorialKey(value.key)) return null;
    const body = screenCommand(value.body);
    if (!body || body.numeric_execution_id !== numeric) return null;
    return { workspace_id: workspace, key: value.key, body };
  } catch { return null; }
}
export function workspaceTopicEditorialIntentV1(workspace: string, body: ScreenCommand, previous: WorkspaceTopicEditorialIntentV1 | null, createKey: () => string) {
  if (previous?.workspace_id === workspace && previous.body.action === body.action && previous.body.numeric_execution_id === body.numeric_execution_id
    && (body.action === "start_editorial" ? true
      : body.action === "authorize_editorial"
        ? previous.body.action === "authorize_editorial" && previous.body.quote_reference === body.quote_reference
          && previous.body.limit_reference === body.limit_reference
        : previous.body.action !== "authorize_editorial" && previous.body.action !== "start_editorial"
          && previous.body.execution_id === body.execution_id)) return previous;
  return { workspace_id: workspace, body: { ...body }, key: createKey() };
}
export class WorkspaceTopicEditorialRequestError extends Error {
  constructor(readonly quoteRejected: boolean) { super("topic_editorial_request_failed"); }
}
export async function submitWorkspaceTopicEditorialIntentV1(intent: WorkspaceTopicEditorialIntentV1, fetcher: typeof fetch, signal?: AbortSignal): Promise<WorkspaceTopicEditorialReceiptV1|WorkspaceTopicEditorialStartReceiptV2> {
  const response = await fetcher(`/api/data-os/signal/${encodeURIComponent(intent.workspace_id)}/topics/consolidation/editorial`, {
    method: "POST", cache: "no-store", signal, headers: { "Content-Type": "application/json", "Idempotency-Key": intent.key }, body: JSON.stringify(intent.body)
  });
  const v: unknown = await response.json();
  if (intent.body.action==="start_editorial" && response.ok && object(v)
    && keys(v,["contract_version","workspace_id","action","numeric_execution_id","start_id","execution_id","idempotency_key","replayed","activation"])
    && v.contract_version==="workspace-topic-editorial-start-receipt-v2" && v.workspace_id===intent.workspace_id
    && v.numeric_execution_id===intent.body.numeric_execution_id && v.action==="start_editorial"
    && (editorialUuid(v.start_id)||v.start_id===null) && (editorialUuid(v.execution_id)||v.execution_id===null)
    && (v.start_id!==null||v.execution_id!==null) && v.idempotency_key===intent.key
    && typeof v.replayed==="boolean" && v.activation==="not_activated") return v as WorkspaceTopicEditorialStartReceiptV2;
  if (!response.ok || !object(v) || !keys(v, ["contract_version", "workspace_id", "action", "numeric_execution_id", "execution_id", "idempotency_key", "replayed", "activation"])
    || v.contract_version !== "workspace-topic-editorial-receipt-v1" || v.workspace_id !== intent.workspace_id || v.action !== intent.body.action
    || v.numeric_execution_id !== intent.body.numeric_execution_id || v.idempotency_key !== intent.key || !editorialUuid(v.execution_id)
    || typeof v.replayed !== "boolean" || v.activation !== "not_activated"
    || "execution_id" in intent.body && v.execution_id !== intent.body.execution_id)
    throw new WorkspaceTopicEditorialRequestError(response.status === 409 && object(v) && ["topic_editorial_quote_expired", "topic_editorial_quote_stale", "topic_editorial_existing_execution"].includes(String(v.error)));
  return v as WorkspaceTopicEditorialReceiptV1;
}
