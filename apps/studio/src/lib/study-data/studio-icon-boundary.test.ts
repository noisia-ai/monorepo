import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

test("server-rendered notices never load Phosphor's React context on the server", () => {
  const ui = new URL("../../components/ui/", import.meta.url);
  const source = (name:string) => readFileSync(new URL(name,ui),"utf8");
  const client = /^\s*["']use client["']/;
  const icon = source("UiIcon.tsx");
  if (client.test(icon) || !icon.includes('from "@phosphor-icons/react"')) return;
  for (const name of readdirSync(ui).filter(name => name.endsWith(".tsx"))) {
    const text=source(name);
    if (/import\s*\{[^}]*\bUiIcon\b[^}]*\}\s*from\s*["'].\/UiIcon["']/.test(text))
      assert.ok(client.test(text), name+" must render context-dependent icons at a client boundary");
  }
});
