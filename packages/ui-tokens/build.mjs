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
  const colors = {
    background: "canvas", foreground: "ink", card: "canvas", "card-foreground": "ink",
    popover: "canvas", "popover-foreground": "ink", primary: "ink", "primary-foreground": "inverse",
    secondary: "work", "secondary-foreground": "text", muted: "work", "muted-foreground": "muted",
    accent: "teal-soft", "accent-foreground": "teal-text", destructive: "danger", border: "line",
    input: "line-strong", ring: "teal", selected: "fill", positive: "positive", soft: "soft"
  };
  const aliases = Object.fromEntries(Object.entries(colors).map(([key, name]) => [key, "color-" + name]));
  for (const key of Object.keys(tokens.chart)) aliases["chart-" + key] = "chart-" + key;
  return [
    "/* Generated from packages/ui-tokens/tokens.json by packages/ui-tokens/build.mjs. Do not edit: change the token. */",
    '@import "tailwindcss/theme.css" layer(theme) prefix(tw);',
    '@import "tailwindcss/utilities.css" prefix(tw) source(none);',
    '@source "./";',
    "@theme inline {",
    ...Object.keys(aliases).map(name => `  --color-${name}: var(--${name});`),
    "  --font-sans: var(--ui-font-family);",
    `  --breakpoint-wide: ${tokens.breakpoint.wide};`,
    "  --radius-control: var(--radius);",
    "  --radius-surface: var(--ui-radius-surface);",
    "  --shadow-float: var(--ui-shadow-float);",
    "  --shadow-rest: var(--ui-shadow-rest);",
    "  --spacing-touch: var(--ui-touch);",
    ...Object.keys(tokens.text).map(key => `  --text-ui-${key}: var(--ui-text-${key});`),
    "}",
    ":root {",
    "  --radius: var(--ui-radius-control);",
    ...Object.entries(aliases).map(([name, alias]) => `  --${name}: var(--ui-${alias});`),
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

// CSS custom properties cannot be used in media conditions. Keep the generated
// width next to its rule so standalone CSS consumers see the same breakpoint.
export function detailMedia(css, tokens) {
  return css.replace(/(\/\* @detail \*\/ @media \((?:(?:min-width:|width <)\s*)?)\d+px/g,
    (_, prefix) => prefix + tokens.breakpoint.detail);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tokens = JSON.parse(readFileSync(new URL("tokens.json", here), "utf8"));
  const ui = new URL("ui.css", target);
  writeFileSync(target, tokensCss(tokens));
  writeFileSync(ui, detailMedia(readFileSync(ui, "utf8"), tokens));
  console.log(`wrote ${target.pathname}`);
}
