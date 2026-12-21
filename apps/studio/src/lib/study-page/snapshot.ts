import { assertClientSafe } from "../study-spec/privacy";
import { resolvedPageSchema } from "../study-spec/resolved";
import { sanitizeFree } from "./free";

export function safePage(raw: unknown) {
  const page = resolvedPageSchema.parse(raw);
  // Snapshots may predate sanitization in the resolver.
  for (const slide of page.slides) {
    for (const block of slide.blocks) {
      if (!block.html) continue;
      try {
        block.html = sanitizeFree(block.html);
      } catch (error) {
        if (!(error instanceof Error && error.message === "limite_campo")) throw error;
        block.html = "";
        console.warn("study_snapshot_free_limit", slide.id, block.id);
      }
    }
  }
  assertClientSafe(page);
  return page;
}
