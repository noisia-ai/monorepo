import { openUnits, sealUnits } from "../api/operation-quote";

type Preview = {
  generation_key: string | null;
  preflight_digest: string;
  readiness: string;
  estimated_max_cost_micro_usd: string;
  recommended_hard_cap_micro_usd: string | null;
  platform_hard_cap_micro_usd: string | null;
};

export function semanticReference(actor: string, workspace: string, preview: Preview) {
  const estimate = preview.estimated_max_cost_micro_usd;
  const cap = preview.recommended_hard_cap_micro_usd ?? estimate;
  const platform = preview.platform_hard_cap_micro_usd ?? cap;
  if (preview.readiness !== "ready" || !preview.generation_key || !preview.preflight_digest ||
      ![estimate, cap, platform].every(value => /^[1-9][0-9]{0,17}$/u.test(value)) ||
      BigInt(estimate) > BigInt(cap) || BigInt(cap) > BigInt(platform)) return null;
  return sealUnits({actor, workspace, action: "semantic", basis: [preview.generation_key, preview.preflight_digest]}, cap);
}

export function semanticCommand(actor: string, workspace: string, body: Record<string, unknown>) {
  const {limit_reference, ...command} = body;
  if ("hard_cap_micro_usd" in command) throw Error("invalid_command");
  return {...command, hard_cap_micro_usd: openUnits({
    actor, workspace, action: "semantic", basis: [body.generation_key, body.preflight_digest]
  }, limit_reference)};
}
