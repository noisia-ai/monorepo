import type { Clip } from "./clip";

export type Narrator = (script: string, language: "es" | "en") => Promise<{ request: string; pcm: Buffer }>;
export type VoiceReceipt = { reserved: number; requests: string[]; status: "dispatched" | "complete" | "unknown" };
const rate = 24000;
export function narration(clip: Clip, price: number, cap: number) {
  const lines = clip.piece.scenes.map((s) => s.vo ?? "");
  const reserved = lines.join("").length * price;
  if (![reserved, price, cap].every((x) => Number.isSafeInteger(x) && x > 0) || reserved > cap)
    throw Error("voice_limit");
  return { lines, reserved };
}

// Separate from Chromium and FFmpeg. The durable reservation precedes every
// external effect. An interrupted or ambiguous dispatch never auto-retries.
export async function recordVoice(
  clip: Clip,
  plan: ReturnType<typeof narration>,
  send: Narrator,
  save: (receipt: VoiceReceipt) => Promise<void>,
) {
  const requests: string[] = [];
  await save({ reserved: plan.reserved, status: "dispatched", requests });
  try {
    const track = Buffer.alloc(30 * rate * 2);
    let pos = 0;
    for (const [i, line] of plan.lines.entries()) {
      const slot = clip.durations[i]! * rate * 2;
      if (line) {
        const { request, pcm } = await send(line, clip.piece.locale);
        if (!request || request.length > 180) throw Error("voice_receipt");
        requests.push(request);
        await save({ reserved: plan.reserved, requests, status: "dispatched" });
        if (!pcm.length || pcm.length % 2 || pcm.length > slot - 12000) throw Error("voice_duration");
        pcm.copy(track, pos + 12000);
      }
      pos += slot;
    }
    await save({ reserved: plan.reserved, status: "complete", requests });
    return track;
  } catch {
    await save({ reserved: plan.reserved, status: "unknown", requests });
    throw Error("voice_incomplete");
  }
}

export function voiceConfig() {
  const key = process.env.ELEVENLABS_API_KEY;
  const id = process.env.NOISIA_CLIP_PROFESSIONAL_VOICE_ID;
  const price = Number(process.env.NOISIA_CLIP_MICRO_USD_PER_CHARACTER);
  const cap = Number(process.env.NOISIA_CLIP_VOICE_CAP_MICRO_USD);
  if (
    !key ||
    !id ||
    !/^[A-Za-z0-9]{10,64}$/u.test(id) ||
    ![price, cap].every((x) => Number.isSafeInteger(x) && x > 0)
  )
    return null;
  const send: Narrator = async (text, language_code) => {
    const res = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + id + "?output_format=pcm_24000", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(25000),
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ text, language_code, model_id: "eleven_multilingual_v2" }),
    });
    if (!res.ok) throw Error("voice_refused");
    return { request: res.headers.get("request-id") ?? "", pcm: Buffer.from(await res.arrayBuffer()) };
  };
  return { price, cap, send };
}
