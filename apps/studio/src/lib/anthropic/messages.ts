/**
 * The two calls Studio makes to the Messages API for the intake agent: count
 * the tokens of a request, which is free, and make the request with one tool
 * the model must call. Studio talks to the API with `fetch`, like the brand
 * research route; it does not carry the SDK.
 */

const API = "https://api.anthropic.com/v1";
const VERSION = "2023-06-01";

export type AnthropicUsage = {
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  input_tokens: number;
  output_tokens: number;
  /** The web searches the provider says it made and charged, for a request that could search. */
  web_search_requests?: number;
};

export type AnthropicToolRequest = {
  max_tokens: number;
  messages: Array<{ content: string; role: "user" }>;
  model: string;
  system: string;
  temperature?: number;
  /** `auto` when the model has something to do before it calls the tool, such as searching the web. */
  tool_choice: { name: string; type: "tool" } | { type: "auto" };
  tools: readonly unknown[];
};

export class AnthropicCallError extends Error {
  constructor(
    readonly code: "anthropic_key_missing" | "anthropic_key_rejected" | "anthropic_rejected" | "anthropic_request_failed" | "anthropic_timeout"
      | "anthropic_response_invalid",
    /**
     * What is known about the cost. `none`: the request never left, or the provider answered that it
     * would not take it. `unknown`: it went out and no readable answer came back, so nobody can say
     * it was free. Otherwise, the usage the provider reported.
     */
    readonly charged: AnthropicUsage | "none" | "unknown"
  ) {
    super(code);
    this.name = "AnthropicCallError";
  }
}

export type AnthropicDeps = { apiKey?: string; fetch?: typeof fetch; log?: (line: string) => void; timeoutMs?: number };

/** A key that is missing or that the provider refuses is the environment's to fix, not the request's: 503. Everything else is the provider's: 502. */
export const anthropicErrorStatus = (error: AnthropicCallError) =>
  (error.code === "anthropic_key_missing" || error.code === "anthropic_key_rejected" ? 503 : 502);

function headers(deps: AnthropicDeps) {
  const apiKey = deps.apiKey ?? process.env.ANTHROPIC_API_KEY ?? "";
  if (!apiKey) throw new AnthropicCallError("anthropic_key_missing", "none");
  return { "x-api-key": apiKey, "anthropic-version": VERSION, "content-type": "application/json" };
}

async function post(path: string, body: unknown, deps: AnthropicDeps) {
  const requestHeaders = headers(deps);
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(`${API}${path}`, {
      method: "POST", headers: requestHeaders, body: JSON.stringify(body), signal: AbortSignal.timeout(deps.timeoutMs ?? 120_000)
    });
  } catch (error) {
    // The request may have reached the provider before the wait ended or the connection dropped.
    throw new AnthropicCallError(error instanceof Error && error.name === "TimeoutError" ? "anthropic_timeout" : "anthropic_request_failed", "unknown");
  }
  const json = await response.json().catch(() => null) as Record<string, unknown> | null;
  // An error the provider itself answered with is a request it did not serve. A success nobody can read is not.
  if (!response.ok) {
    // Which refusal it was is all that tells a key that stopped working from a request the provider will not take.
    // Only the status and the provider's name for the error are written down: never the key, the request or the message.
    const type = (json?.error as { type?: unknown } | undefined)?.type;
    (deps.log ?? console.error)(`anthropic_refused ${JSON.stringify({ path, status: response.status, type: typeof type === "string" ? type.slice(0, 60) : null })}`);
    const keyRefused = response.status === 401 || response.status === 403;
    throw new AnthropicCallError(keyRefused ? "anthropic_key_rejected" : "anthropic_rejected", usageOf(json) ?? "none");
  }
  if (!json) throw new AnthropicCallError("anthropic_response_invalid", "unknown");
  return json;
}

const count = (value: unknown) => (Number.isInteger(value) && (value as number) >= 0 ? value as number : null);

function usageOf(json: Record<string, unknown> | null): AnthropicUsage | null {
  const usage = json?.usage as Record<string, unknown> | undefined;
  const input_tokens = count(usage?.input_tokens), output_tokens = count(usage?.output_tokens);
  if (input_tokens === null || output_tokens === null) return null;
  const searches = count((usage?.server_tool_use as Record<string, unknown> | undefined)?.web_search_requests);
  return {
    input_tokens, output_tokens,
    cache_creation_input_tokens: count(usage?.cache_creation_input_tokens) ?? 0,
    cache_read_input_tokens: count(usage?.cache_read_input_tokens) ?? 0,
    ...(searches === null ? {} : { web_search_requests: searches })
  };
}

/**
 * What the definition of a tool the provider runs itself, such as web search,
 * is counted as. The counting address refuses a request that carries one, so
 * it is counted without it and this is added for each: more than such a
 * definition takes, so the cap shown is never too low on its account.
 */
export const SERVER_TOOL_DEFINITION_TOKENS = 1_000;

/** A tool the provider runs: it has a versioned `type` of its own and no schema of ours. */
const isServerTool = (tool: unknown) => {
  const type = (tool as { type?: unknown } | null)?.type;
  return typeof type === "string" && type !== "custom" && !(tool as { input_schema?: unknown }).input_schema;
};

/**
 * How many input tokens the request is. Counting is not billed. Only what the
 * counting address takes is sent: not the output limit, not the temperature,
 * and not a tool the provider runs itself, which is accounted for by a fixed
 * allowance instead.
 */
export async function countAnthropicInputTokens(request: AnthropicToolRequest, deps: AnthropicDeps = {}) {
  const countable: Partial<AnthropicToolRequest> = { ...request, tools: request.tools.filter((tool) => !isServerTool(tool)) };
  delete countable.max_tokens;
  delete countable.temperature;
  const withheld = request.tools.length - countable.tools!.length;
  const json = await post("/messages/count_tokens", countable, deps);
  const tokens = count(json.input_tokens);
  if (tokens === null) throw new AnthropicCallError("anthropic_response_invalid", "none");
  return tokens + withheld * SERVER_TOOL_DEFINITION_TOKENS;
}

/**
 * Makes the request and returns what the model put in the tool call, with the
 * usage the provider reports. `input` is null when the model did not call the
 * tool or ran out of room: the caller still has the usage to record. `text` is
 * whatever the model wrote outside the tool. When the tool is not forced, the
 * caller names it.
 */
export async function callAnthropicTool(request: AnthropicToolRequest, deps: AnthropicDeps = {}, toolName?: string) {
  const json = await post("/messages", request, deps);
  const usage = usageOf(json);
  if (!usage) throw new AnthropicCallError("anthropic_response_invalid", "unknown");
  const stop_reason = typeof json.stop_reason === "string" ? json.stop_reason : null;
  const blocks = Array.isArray(json.content) ? json.content as Array<Record<string, unknown>> : [];
  const name = toolName ?? (request.tool_choice.type === "tool" ? request.tool_choice.name : null);
  const call = blocks.find((block) => block.type === "tool_use" && block.name === name);
  // A call cut short by the output limit carries half an answer: it is not used.
  const input = call && stop_reason === "tool_use" && call.input && typeof call.input === "object" ? call.input : null;
  const text = blocks.flatMap((block) => (block.type === "text" && typeof block.text === "string" ? [block.text] : [])).join("\n").trim();
  const sources = blocks.flatMap(block => block.type === "web_search_tool_result" && Array.isArray(block.content)
    ? block.content.flatMap(item => item?.type === "web_search_result" && typeof item.url === "string" && typeof item.title === "string"
      ? [{ url: String(item.url), title: String(item.title).slice(0, 240) }] : []) : []).slice(0, 20);
  return { input, usage, stop_reason, text, sources };
}
