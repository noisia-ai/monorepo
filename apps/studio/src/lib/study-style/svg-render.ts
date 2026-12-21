import { join } from "node:path";
import { existsSync } from "node:fs";
import type { ReactElement } from "react";

// The asset is a standalone SVG file. Use Node's renderer, independently of
// the React Server Component runtime responsible for the settings page.
export function renderIcon(element: ReactElement) {
  const root = process.cwd();
  const studio = join(root, "apps", "studio", "package.json");
  const load = process.getBuiltinModule("module").createRequire(existsSync(studio) ? studio : join(root, "package.json"));
  const renderer = load("react-dom/server.node") as { renderToStaticMarkup(el: ReactElement): string };
  return renderer.renderToStaticMarkup(element);
}
