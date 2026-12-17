import { Webhooks } from "@anthropic-ai/sdk/resources/beta/webhooks";
import { recordAgentEvent } from "@noisia/db/agent-platform";
import { managedClient } from "@/lib/agent-tools/managed-transport";
import { pool } from "@/lib/db";

export async function POST(request: Request) {
  const key = process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY;
  const denied = () => new Response(null, { status: 401 });
  if (!key?.trim() || process.env.NOISIA_AGENT_ENABLED !== "true") return new Response(null, { status: 204 });
  if (!request.headers.has("webhook-signature"))
    return denied();
  if (Number(request.headers.get("content-length")) > 65536) return denied();
  let event;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 65536) return denied();
    event = new Webhooks(managedClient()).unwrap(raw, { headers: Object.fromEntries(request.headers), key });
    if (
      !event.id ||
      event.type !== "event" ||
      event.id !== request.headers.get("webhook-id") ||
      !event.data ||
      !Number.isFinite(Date.parse(event.created_at))
    )
      return denied();
  } catch {
    return denied();
  }
  const data = event.data;
  if (data.type === "session.status_idled" || data.type === "session.status_terminated") {
    const remote = data.session_id ?? data.id;
    if (!remote || (data.id && remote !== data.id)) return denied();
    await recordAgentEvent(pool, { id: event.id, remote, kind: data.type, time: event.created_at });
  }
  return new Response(null, { status: 204 });
}
