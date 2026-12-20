import { assertClientSafe } from "../study-spec/privacy";
import { resolvedPageSchema } from "../study-spec/resolved";
import { sanitizeFree } from "./free";

export function safePage(raw: unknown) {
  const page = resolvedPageSchema.parse(raw);
  // Snapshots may predate sanitization in the resolver.
  for (const slide of page.slides)
    for (const block of slide.blocks) if (block.html) block.html = sanitizeFree(block.html);
  assertClientSafe(page);
  return page;
}
