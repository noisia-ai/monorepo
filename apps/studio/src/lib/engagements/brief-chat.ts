import { BrandEngagementError } from "@noisia/db";
import type { BriefScope } from "@noisia/db/brief-access";
import type { Pool } from "pg";
import { z } from "zod";
import { briefEnabled } from "../agent-tools/brief-session";
import { digest } from "../agent-tools/contract";
import { visibleProse } from "../agent-tools/conversation-prose";
import { managedTurn } from "../agent-tools/managed-turn";
import {
  managedClient,
  managedSettings,
  managedTransport,
  sessionSpec,
} from "../agent-tools/managed-transport";
import { featureEnabled } from "../business-features";
import { briefTemplateFor } from "./brief";
import { publicBrief } from "./collection";
import { briefWorker } from "./brief-tools";

const input = z
  .object({
    message: z.string().trim().min(1).max(4000),
    key: z.string().uuid(),
    locale: z.enum(["en-US", "es-MX"]),
    resume: z.boolean().optional(),
  })
  .strict();
export async function runBriefChat(pool: Pool, scope: Required<BriefScope>, raw: unknown) {
  const parsed = input.safeParse(raw);
  if (!parsed.success) throw new BrandEngagementError("invalid_message", 422);
  const { message, key, locale, resume } = parsed.data;
  const { store, execute, load } = briefWorker(pool, scope, locale);
  const initial = await store.read();
  const fingerprint=(record:typeof initial)=>digest([record.actor.id,record.actor.primaryRole,record.actor.organization,
    record.actor.userType,scope.brand_id,scope.engagement_id]);
  const identity=fingerprint(initial);
  async function authorize() {
    const next = await store.read();
    if (fingerprint(next) !== identity)
      throw new BrandEngagementError("not_found", 404);
    if (!briefEnabled() || !(await featureEnabled("onboarding", next.actor.organization)))
      throw new BrandEngagementError("disabled", 403);
  }
  const sent = initial.messages.find((m) => m.key === key && m.author === "person");
  if (sent && sent.text !== message) throw new BrandEngagementError("engagement_revision_conflict");
  if (initial.messages.some((m) => m.key === key && m.author === "agent"))
    return { messages: initial.messages };
  await authorize();
  const config = managedSettings("brief");
  const journal = initial.data as { paused?: boolean; pausedAt?: string } | undefined;
  if (Boolean(resume) !== Boolean(journal?.paused) && !sent) throw new BrandEngagementError("pause_changed");
  const { engagement } = await load();
  if (engagement.approved_revision === engagement.revision)
    throw new BrandEngagementError("engagement_revision_conflict");
  const template = publicBrief(briefTemplateFor(initial.kind, 2)!);
  if (!sent) await store.append({ key, text: message, author: "person" });
  const prior = (await store.read()).messages;
  const result = await managedTurn({
    storage: store,
    authorize,
    key,
    profile: digest([identity, config]),
    meter: config,
    limitCents: config.cents,
    api: managedTransport(managedClient(), sessionSpec(config)),
    personMessage: message,
    continueStep: resume && journal?.pausedAt ? "step-" + journal.pausedAt : undefined,
    execute,
    text: JSON.stringify({
      skill: "brief",
      locale,
      brief: "Brief",
      base: engagement.revision,
      template: initial.kind,
      fields: template.sections.map((s) => [s.key, s.fields.map((f) => [f.key, f.kind, f.options])]),
      material: prior.flatMap((m, i) => (m.author === "person" ? ["Mensaje " + (i + 1)] : [])),
      data: { brand: initial.actor.name, title: initial.title },
      message,
    }),
  });
  const paused = result.estado === "pausa";
  const text =
    result.estado !== "pausa" && result.mensaje && visibleProse(result.mensaje) ? result.mensaje : "";
  await store.append({ key, author: "agent", text, paused });
  return { messages: (await store.read()).messages };
}
