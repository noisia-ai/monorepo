import Anthropic from "@anthropic-ai/sdk";

export const SONNET_JSON_AGENT_MODEL_V1 = "claude-sonnet-4-6" as const;
/** USD per million tokens of the agent model. */
export const SONNET_JSON_AGENT_PRICE_V1 = { input_usd_per_mtok: 3, output_usd_per_mtok: 15 } as const;
export type SonnetJsonUsageV1 = { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };
export type SonnetJsonAnswerV1 = { output: unknown; usage: SonnetJsonUsageV1; model: string };
/** One judgment by the agent: rules, one JSON document, one JSON answer constrained to a schema. */
export type SonnetJsonAgentV1 = (request: { system: string; payload: string; schema: unknown; author?: { model:"claude-sonnet-5-5"|"claude-sonnet-4-6"; max_tokens:number } }) => Promise<SonnetJsonAnswerV1>;

/** An answer that was billed but cannot be used. Its usage is kept so the caller can still charge it. */
export class StudyStreamInterrupted extends Error {
  constructor(readonly requestId?: string) { super("study_author_delivery_unknown"); }
}

export class SonnetJsonAgentErrorV1 extends Error {
  constructor(readonly code: string, readonly usage?: SonnetJsonUsageV1) { super(code); this.name = "SonnetJsonAgentErrorV1"; }
}
export function authorPrice(model:string, env:NodeJS.ProcessEnv=process.env) {
  if(model===SONNET_JSON_AGENT_MODEL_V1)return SONNET_JSON_AGENT_PRICE_V1;
  const input_usd_per_mtok=Number(env.NOISIA_STUDY_AUTHOR_INPUT_USD_PER_MTOK);
  const output_usd_per_mtok=Number(env.NOISIA_STUDY_AUTHOR_OUTPUT_USD_PER_MTOK);
  if(model!=="claude-sonnet-5-5" || ![input_usd_per_mtok,output_usd_per_mtok].every(n=>Number.isFinite(n)&&n>0))
    throw new Error("study_author_price_required");
  return {input_usd_per_mtok,output_usd_per_mtok};
}

export function sonnetJsonCostMicroUsdV1(usage: SonnetJsonUsageV1,price:{input_usd_per_mtok:number;output_usd_per_mtok:number}=SONNET_JSON_AGENT_PRICE_V1): number {
  return Math.ceil((usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1) * price.input_usd_per_mtok
    + usage.output_tokens * price.output_usd_per_mtok);
}

/**
 * Product judgments use 4.6. Guided authoring uses the recipe model. The request
 * is streamed because answers can be long. Only 4.6 turns thinking off:
 * thinking shares the output limit with the answer and, over a whole map, left
 * no room for it. Each schema asks for its reasons before its verdict instead.
 * A refusal, a truncated answer or broken JSON is an error, never a partial result.
 */
export function createSonnetJsonAgentV1(options: { apiKey: string; client?: Pick<Anthropic, "messages"> }): SonnetJsonAgentV1 {
  const client = options.client ?? new Anthropic({ apiKey: options.apiKey, maxRetries: 0 });
  return async request => {
    const guided = request.author?.model === "claude-sonnet-5-5";
    const stream = client.messages.stream({
      model: request.author?.model ?? SONNET_JSON_AGENT_MODEL_V1, max_tokens: request.author?.max_tokens ?? 64_000,
      ...(guided ? {} : { thinking: { type: "disabled" as const } }),
      system: request.system,
      output_config: { ...(guided ? { effort: "low" as const } : {}), format: { type: "json_schema", schema: request.schema as Record<string, unknown> } },
      messages: [{ role: "user", content: request.payload }],
    });
    let started = false, requestId: string | undefined;
    stream.on?.("streamEvent", event => {
      if (event.type === "message_start") { started = true; requestId = event.message.id; }
    });
    const message = await stream.finalMessage().catch(error => {
      if (started && request.author) throw new StudyStreamInterrupted(requestId);
      throw error;
    });
    if (message.stop_reason === "refusal") throw new SonnetJsonAgentErrorV1("agent_refused", message.usage);
    if (message.stop_reason === "max_tokens") throw new SonnetJsonAgentErrorV1("agent_answer_truncated", message.usage);
    const text = message.content.flatMap(block => block.type === "text" ? [block.text] : []).join("");
    try { return { output: JSON.parse(text), usage: message.usage, model: message.model }; }
    catch { throw new SonnetJsonAgentErrorV1("agent_answer_invalid", message.usage); }
  };
}
