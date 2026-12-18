import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

// The browser must retain the exact original limit across reloads and same-key retries.
// Never authorize from this reference. The service checks permissions, freshness, current
// policy, request identity and its own reservation just as it does for an internal call.
type Scope = { actor: string; workspace: string; action: string; basis: unknown };
const binding = (scope: Scope) =>
  Buffer.from(JSON.stringify([scope.actor, scope.workspace, scope.action, scope.basis]));
function key() {
  const secret = process.env.KINDE_CLIENT_SECRET;
  if (!secret) throw new Error("operation_quote_unavailable");
  return createHmac("sha256", secret).update("studio/operation-quote/v1").digest();
}

export function sealLimit(scope: Scope, limit: number | null): string {
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0)) throw new Error("operation_quote_invalid");
  return sealUnits(scope, limit === null ? null : String(limit));
}

// PostgreSQL bigint amounts must never round through Number.
export function sealUnits(scope: Scope, units: string | null): string {
  if (units !== null && (!/^(0|[1-9]\d{0,18})$/u.test(units) || BigInt(units) > 9223372036854775807n))
    throw new Error("operation_quote_invalid");
  const nonce = randomBytes(12),
    payload = Buffer.alloc(8);
  payload.writeBigInt64BE(BigInt(units ?? -1));
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(binding(scope));
  return (
    "oq1." +
    Buffer.concat([nonce, cipher.update(payload), cipher.final(), cipher.getAuthTag()]).toString("base64url")
  );
}

export function openLimit(scope: Scope, reference: unknown): number | null {
  const value = openUnits(scope, reference);
  if (value === null) return null;
  if (!Number.isSafeInteger(Number(value))) throw new Error("operation_quote_invalid");
  return Number(value);
}

export function openUnits(scope: Scope, reference: unknown): string | null {
  try {
    if (typeof reference === "string" && /^oq1\.[\w-]{48}$/u.test(reference)) {
      const data = Buffer.from(reference.slice(4), "base64url");
      const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
      decipher.setAAD(binding(scope));
      decipher.setAuthTag(data.subarray(20));
      const amount = Buffer.concat([decipher.update(data.subarray(12, 20)), decipher.final()]).readBigInt64BE();
      if (amount === -1n) return null;
      if (amount >= 0n) return String(amount);
    }
  } catch {
    /* indistinguishable from an invalid or expired reference */
  }
  throw new Error("operation_quote_invalid");
}
