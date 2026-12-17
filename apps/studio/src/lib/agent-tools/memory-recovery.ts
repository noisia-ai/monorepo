import type Anthropic from "@anthropic-ai/sdk";

// A provider timeout can leave a store created but not bound. Walk every
// page before deciding it is absent. Never guess between duplicate slots.
export async function recoverStore(
  stores: Anthropic["beta"]["memoryStores"],
  slot: string,
  retry: () => Promise<boolean>,
) {
  const name = "brand-" + slot;
  let matched: string | undefined;
  for await (const store of stores.list({ include_archived: true })) {
    if (store.metadata.slot !== slot) continue;
    if (store.archived_at || store.name !== name || matched) throw Error("memory_conflict");
    matched = store.id;
  }
  if (matched) return matched;
  if (!(await retry())) return;
  return (await stores.create({ name, metadata: { slot } })).id;
}
