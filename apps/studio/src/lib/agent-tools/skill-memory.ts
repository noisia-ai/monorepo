import { z } from "zod";
import { check, digest, name, revision, type Actor, type Draft, type Grant } from "./contract";
import { authorize, toolsEnabled } from "./index";
import { memoryBrief } from "./reviews";

// This is a server-side view, not another store. The caller must resolve the
// session and current grant again when another skill opens a conversation.
const verified = z.object({
  key: name, term: name, author: name, revision, source: z.enum(["person", "approved"]),
  withdrawn: z.boolean().optional()
}).strict();

type Scope = { organization: string; brand: string; workspace: string; thread: string };
type Snapshot = {
  grant: Grant;
  draft: Draft;
  scope: Scope;
  // Signed-off sheet entries are attributed to the person who saved them.
  authors: Record<string, string>;
  vocabulary: z.input<typeof verified>[];
};
type Fact = {
  origin: "sheet" | "vocabulary" | "shared_brief";
  field: string; author: string; revision: number; value: string | string[];
};
const fields = ["name", "industry", "countries", "brand_seed_handles", "competitors", "strategic_description"] as const;

export async function readSkillMemory(scope: Scope, server: {
  actor(): Promise<Actor | null>;
  read(actor: Actor, scope: Scope): Promise<Snapshot | null>;
}): Promise<Fact[]> {
  check(toolsEnabled() && process.env.NOISIA_AGENT_ENABLED === "true", "sin_acceso");
  const actor = await server.actor();
  check(actor, "sin_acceso");
  const snapshot = await server.read(actor, scope);
  check(snapshot && digest(snapshot.scope) === digest(scope), "sin_acceso");
  const { grant, draft } = snapshot;
  authorize(actor, grant, draft, "brief.leer");
  check(scope.thread === draft.thread && scope.organization === draft.organizationId &&
    scope.brand === grant.review?.brand && grant.directory.some(row =>
      row.id === scope.workspace && row.subject.type === "brand" && row.subject.id === scope.brand &&
      row.status === "active" && row.organizationId === scope.organization && row.hasBrandAccess), "sin_acceso");

  const facts: Fact[] = [];
  const brief = memoryBrief(actor, grant, draft);
  if (brief) {
    for (const [key, entry] of Object.entries(brief.sheet)) {
      if (entry.source === "person" && (typeof entry.value === "string" || Array.isArray(entry.value)))
        facts.push({origin:"shared_brief", field:key, revision:brief.revision, author:brief.sharedBy,
          value:structuredClone(entry.value)});
    }
  }
  // A shared link grants only the selected copy. Nothing else follows the link.
  if (actor.userType === "client") return facts;
  for (const field of fields) {
    const entry = draft.sheet[field];
    const author = snapshot.authors[field];
    if (entry?.source !== "person" || !author || !(typeof entry.value === "string" || Array.isArray(entry.value))) continue;
    facts.push({origin:"sheet", field, author, revision:entry.seq, value:structuredClone(entry.value)});
  }
  const latest = new Map<string, z.output<typeof verified>>();
  for (const term of z.array(verified).parse(snapshot.vocabulary)) {
    const prior = latest.get(term.key);
    if (prior && prior.source === "person" && term.source !== "person") continue;
    if (prior && prior.source === term.source && prior.revision === term.revision) {
      check(digest(prior) === digest(term), "revision_cambio");
    }
    if (!prior || prior.source !== term.source || prior.revision < term.revision) latest.set(term.key, term);
  }
  for (const v of latest.values()) if (!v.withdrawn)
    facts.push({origin:"vocabulary", field:v.key, revision:v.revision, author:v.author, value:v.term});
  return facts;
}

// Origin metadata, internal references and author ids stay server-side.
export function skillContext(facts: Fact[]) {
  return { type: "untrusted_data", facts: facts.map(({field, origin, value}) =>
    ({field:origin === "vocabulary" ? "term" : field, origin, value:structuredClone(value)})) };
}
