import Anthropic from "@anthropic-ai/sdk";
import { Webhooks } from "@anthropic-ai/sdk/resources/beta/webhooks";
import { recordAgentEvent } from "@noisia/db/agent-platform";

const maxBytes = 64 * 1024;

// Verify exactly what was delivered. Never buffer an unbounded or malformed stream.
async function payload(request: Request) {
  const length = request.headers.get("content-length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw Error();
  const reader = request.body?.getReader();
  if (!reader) throw Error();
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      if (size + part.value.length > maxBytes) throw Error();
      bytes.set(part.value, size);
      size += part.value.length;
    }
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, size));
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value);
}

export async function POST(request: Request) {
  const response = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (process.env.NOISIA_AGENT_ENABLED !== "true" || process.env.NOISIA_AGENT_WEBHOOK_ENABLED !== "true")
    return response(204);
  const key = process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY?.trim();
  if (!key) return response(503);
  const delivery = request.headers.get("webhook-id");
  if (
    !identifier(delivery) ||
    !request.headers.has("webhook-timestamp") ||
    !request.headers.has("webhook-signature")
  )
    return response(401);

  let event;
  try {
    // Local verification only. No provider access token or model call is needed.
    const client = new Anthropic({ apiKey: null, authToken: null, webhookKey: key, logLevel: "off" });
    event = new Webhooks(client).unwrap(await payload(request), {
      key,
      headers: Object.fromEntries(request.headers),
    });
    if (
      event.type !== "event" ||
      event.id !== delivery ||
      !event.data ||
      typeof event.data.type !== "string" ||
      typeof event.created_at !== "string" ||
      !Number.isFinite(Date.parse(event.created_at))
    )
      return response(401);
  } catch {
    return response(401);
  }

  const data = event.data;
  if (data.type !== "session.status_idled" && data.type !== "session.status_terminated") return response(204);
  const remote = data.session_id ?? data.id;
  if (!identifier(remote) || (data.id !== undefined && data.id !== remote)) return response(401);
  try {
    // Only known sessions and the four receipt fields reach Postgres. The primary
    // key on event_id + ON CONFLICT makes simultaneous redelivery harmless.
    const { pool } = await import("@/lib/db");
    await recordAgentEvent(pool, { id: event.id, remote, kind: data.type, time: event.created_at });
  } catch {
    return response(503);
  }
  return response(204);
}
