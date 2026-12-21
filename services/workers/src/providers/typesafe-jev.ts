import { createHash } from 'node:crypto';

import type { JevRequestV1, JevResponseV1 } from '@noisia/query-engine/src/signal-mention-facets-jev-v1';
export type { JevRequestV1, JevResponseV1 } from '@noisia/query-engine/src/signal-mention-facets-jev-v1';
export type JevRawResponseV1 = { body: string; http_status: number; latency_ms: number; attempts?:number; throttled?:number };
export type JevOutcomeV1 = 'definitely_not_sent' | 'outcome_unknown' | 'known_response_invalid';
export class JevProviderErrorV1 extends Error {
  constructor(readonly code: string, readonly outcome: JevOutcomeV1,
    readonly evidence: { response_digest?: string; usage?: JevResponseV1['usage']; http_status?: number; attempts?:number; throttled?:number } = {}) {
    super(code); this.name = 'JevProviderErrorV1';
  }
}
export function jevProviderErrorV1(error: unknown): JevProviderErrorV1 {
  return error instanceof JevProviderErrorV1 ? error : new JevProviderErrorV1('jev_transport_unknown', 'outcome_unknown');
}
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
async function readBounded(response: Response): Promise<string> {
  const length = response.headers.get('content-length');
  if ((length !== null && (!/^\d+$/u.test(length) || Number(length) > MAX_RESPONSE_BYTES)) || !response.body) {
    await response.body?.cancel().catch(() => undefined);
    throw new JevProviderErrorV1('jev_response_unavailable', 'outcome_unknown');
  }
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel().catch(() => undefined); throw new JevProviderErrorV1('jev_response_too_large', 'outcome_unknown'); }
      chunks.push(part.value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}
export type JevProviderV1 = { readonly max_concurrency?: number; evaluate(request: JevRequestV1, options?: { signal?: AbortSignal; beforeSend?:()=>Promise<void> }): Promise<JevRawResponseV1> };
/** One attempt only. Callers persist submitting before invoking this client. Raw responses
 * are returned without JSON parsing so the shared ledger can persist them first. */
export function createTypesafeJevClientV1(options: {
  api_key?: string; enabled?: boolean; timeout_ms?: number; concurrency?: number; fetch?: typeof fetch;
} = {}): JevProviderV1 {
  const concurrency = options.concurrency ?? Number(process.env.NOISIA_JEV_CONCURRENCY ?? '2');
  let active = 0; const waiting: Array<() => void> = [];
  return { max_concurrency: concurrency, async evaluate(request, cancellation = {}) {
    const key = options.api_key ?? process.env.TYPESAFE_API_KEY;
    const timeout = options.timeout_ms ?? 60_000;
    if (!(options.enabled ?? process.env.NOISIA_JEV_PROVIDER_ENABLED === 'true')) throw new JevProviderErrorV1('jev_disabled', 'definitely_not_sent');
    if (!key?.trim() || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120_000
      || !Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 80) throw new JevProviderErrorV1('jev_configuration_invalid', 'definitely_not_sent');
    let body: string;
    try {
      if (!request.model || !request.questions || Object.keys(request.questions).length === 0 || request.state == null) throw new Error();
      body = JSON.stringify(request);
    } catch { throw new JevProviderErrorV1('jev_request_invalid', 'definitely_not_sent'); }
    const signal = cancellation.signal;
    if (signal?.aborted) throw new JevProviderErrorV1('jev_send_canceled', 'definitely_not_sent');
    if (active >= concurrency) await new Promise<void>((resolve, reject) => {
      const ready = () => { signal?.removeEventListener('abort', cancel); resolve(); };
      const cancel = () => {
        const index = waiting.indexOf(ready);
        if (index >= 0) { waiting.splice(index, 1); reject(new JevProviderErrorV1('jev_send_canceled', 'definitely_not_sent')); }
      };
      waiting.push(ready); signal?.addEventListener('abort', cancel, { once: true });
    }); else active++;
    const controller = new AbortController(); const start = performance.now();
    const timer = setTimeout(() => controller.abort(), timeout); timer.unref?.();
    try {
      // Cancellation fences queued work immediately before fetch. Already sent calls keep
      // their response channel so raw billing evidence can still be persisted.
      if (signal?.aborted) throw new JevProviderErrorV1('jev_send_canceled', 'definitely_not_sent');
      const response = await (options.fetch ?? fetch)('https://api.typesafe.ai/v1/systemone', {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body
      });
      return { body: await readBounded(response), http_status: response.status, latency_ms: performance.now() - start };
    } catch (error) { throw jevProviderErrorV1(error); }
    finally { clearTimeout(timer); const next = waiting.shift(); if (next) next(); else active--; }
  } };
}
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const probability = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
/** Invoke only after raw persistence. Any invalid response keeps billing evidence and cannot
 * become an unrelated/spam decision. No silent acceptance of missing or extra questions. */
export function validateJevResponseV1(request: JevRequestV1, raw: JevRawResponseV1): JevResponseV1 {
  const response_digest = `sha256:${createHash('sha256').update(raw.body).digest('hex')}`;
  let usage: JevResponseV1['usage'] | undefined;
  try {
    const json: unknown = JSON.parse(raw.body);
    if (!record(json)) throw new Error();
    if (record(json.usage) && Number.isSafeInteger(json.usage.input_tokens) && Number.isSafeInteger(json.usage.output_tokens)
      && (json.usage.input_tokens as number) >= 0 && (json.usage.output_tokens as number) >= 0) usage = json.usage as JevResponseV1['usage'];
    if (raw.http_status !== 200 || !usage || typeof json.model !== 'string' || !json.model
      || (!['jev-latest', 'jev-preview'].includes(request.model) && json.model !== request.model) || !record(json.answers)
      || Object.keys(json.answers).length !== Object.keys(request.questions).length) throw new Error();
    for (const [name, question] of Object.entries(request.questions)) {
      const answer = json.answers[name];
      if (!record(answer) || answer.type !== question.type) throw new Error();
      if (question.type === 'noul') { if (!probability(answer.noul)) throw new Error(); }
      else {
        if (typeof answer.choice !== 'string' || !Object.hasOwn(question.criteria, answer.choice)
          || !probability(answer.confidence) || !record(answer.probabilities)
          || Object.keys(answer.probabilities).length !== Object.keys(question.criteria).length) throw new Error();
        let sum = 0;
        for (const key of Object.keys(question.criteria)) {
          const value = answer.probabilities[key]; if (!probability(value)) throw new Error(); sum += value;
        }
        // Keep the documented inclusive ±0.01 tolerance despite binary summation
        // (1 - 0.99 is 0.010000000000000009). This only absorbs roundoff.
        const roundoff = Number.EPSILON * Math.max(1, Object.keys(question.criteria).length);
        if (Math.abs(sum - 1) > 0.01 + roundoff) throw new Error();
      }
    }
    return json as JevResponseV1;
  } catch { throw new JevProviderErrorV1('jev_response_invalid', 'known_response_invalid', { response_digest, usage, http_status: raw.http_status }); }
}

import type { JevAccountRateLimiter } from "./jev-account-rate-limit";
import {JevFatalErrorV1,createJevPacedClientV1,createJevTokenEstimatorV1} from "./jev-paced-client";

/** Only retry explicit throttles. Ambiguous transports must be reconciled,
 * and even a malformed 200 needs the original body for usage settlement. */
export function createMassPacedProviderV1(api_key:string,limiter:JevAccountRateLimiter,maxTokens:number,transport=fetch):JevProviderV1 {
  const history=createJevTokenEstimatorV1({max_tokens:maxTokens,initial_tokens_per_byte:1});
  // The account already holds back 10%. After warmup use the highest
  // observed ratio in the rolling window, rounded up, plus framing bytes.
  // Keep the initial conservative reservation while learning.
  let observations=0;
  const estimator={
    ratio:history.ratio,
    learn(bytes:number,tokens:number){
      history.learn(bytes,tokens);
      if(bytes>0&&tokens>0)observations++;
    },
    estimate(bytes:number){
      return observations<16 ? history.estimate(bytes) :
        Math.min(maxTokens,Math.ceil(bytes*history.ratio())+2);
    },
  };
  // Cooldown belongs to the account client, not to a single evaluation.
  const client=createJevPacedClientV1({api_key,limiter,estimator,max_input_tokens_per_request:maxTokens,
    max_attempts:1,max_throttles:4,retain_invalid_response:true,fetch:transport});
  return { max_concurrency:64, async evaluate(request,options){
    const result=await client.evaluate(request,options).catch(error=>{
      if(error instanceof JevFatalErrorV1 && /^jev_http_40[123]$/u.test(error.code))
        throw new JevProviderErrorV1(error.code,"definitely_not_sent",{attempts:1,http_status:error.http_status});
      throw error;
    });
    if(result.ok)return {body:result.raw_body,http_status:200,latency_ms:result.latency_ms,
      attempts:result.attempts,throttled:result.throttled};
    if(result.raw_body!==undefined)return {body:result.raw_body,http_status:200,latency_ms:0,
      attempts:result.attempts,throttled:result.throttled};
    const rejected=result.not_processed || result.http_status===429 || result.http_status===529;
    throw new JevProviderErrorV1(result.code,rejected?"definitely_not_sent":"outcome_unknown",{
      attempts:result.attempts,throttled:result.throttled,http_status:result.http_status});
  }};
}
