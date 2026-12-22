import type { briefCollection } from "@noisia/db/brief-collection";
import { planCapture, sourceQueries } from "../agent-tools/source-plan";

type Collection = ReturnType<typeof briefCollection> | null;
type Identity = Parameters<typeof sourceQueries>[0];
type Slots = Parameters<typeof sourceQueries>[1];

export function briefQueries(identity: Identity, slots: Slots, collection: Collection) {
  if (!collection) return sourceQueries(identity, slots);
  // Keep the full selection for the operator. Only bounded, literal phrases
  // go through the existing provider grammar, never raw model syntax.
  const aliases = Array.isArray(identity.aliases) ? identity.aliases : [];
  return sourceQueries({ ...identity, aliases: [...collection.keywords, ...aliases] }, slots).map(
    (file) => ({ ...file, collection }),
  );
}

export async function planBriefCapture(
  identity: Identity,
  slots: Slots,
  collection: Collection,
  mayStart: boolean,
  start: Parameters<typeof planCapture>[2],
) {
  const files = briefQueries(identity, slots, collection);
  // The incremental legacy connector has no network, post-only or comment
  // limits. A scoped request stays in the prepared file queue for that plan.
  return collection ? files : planCapture(files, mayStart, start);
}
