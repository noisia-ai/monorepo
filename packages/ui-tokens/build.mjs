#!/usr/bin/env node
// Writes Studio's CSS variables from tokens.json. Run after changing a value:
//   node packages/ui-tokens/build.mjs
// A test in Studio fails when the generated file is not what this script writes.
import { readFileSync, writeFileSync } from "node:fs";

const here = new URL(".", import.meta.url);
const target = new URL("../../apps/studio/src/components/ui/tokens.css", here);

/** The stylesheet for a set of tokens. Exported so the test can compare without writing. */
export function tokensCss(tokens) {
  const lines = [];
  for (const [group, values] of Object.entries(tokens)) {
    if (group.startsWith("$") || group === "touch" || group === "breakpoint" || group === "wide") continue;
    for (const [name, value] of Object.entries(values)) lines.push(`  --ui-${group}-${name}: ${value};`);
  }
  return [
    "/* Generated from packages/ui-tokens/tokens.json by packages/ui-tokens/build.mjs. Do not edit: change the token. */",
    ":root {",
    ...lines,
    // What a finger hits: the phone's size is the base, a wide screen makes it denser.
    `  --ui-touch: ${tokens.touch.phone};`,
    "}",
    "",
    `@media (min-width: ${tokens.breakpoint.wide}) {`,
    "  :root {",
    // What a wide screen changes, each named as the value it overrides.
    ...Object.entries(tokens.wide).filter(([name]) => !name.startsWith("$")).map(([name, value]) => `    --ui-${name}: ${value};`),
    "  }",
    "}",
    ""
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(target, tokensCss(JSON.parse(readFileSync(new URL("tokens.json", here), "utf8"))));
  console.log(`wrote ${target.pathname}`);
}
