import { after } from "next/server";
import type { Handler, Scope } from "../study-spec/tools";
import { capaNoisiaBase, resolveLayers, type Rule } from "../study-spec/theme";
import { layerRows, recordRuleHits, styleTransaction } from "@noisia/db/study-book/style-layers";
import { levels, readStyle, snapshot } from "./layers";
import { bindRules, ruleGates as checks } from "./gates";
import { sealedTheme } from "./preview";
import { createStyleTools } from "./tools";

export { gatesFor } from "./gates";
export { assetForStudy, studyMarks, uploadStudyPhoto } from "./tools";

// Standalone document previews have no database or actor authority. Expose no tools there.
// A study always needs a live store, even for reads. Never silently skip its white-label locks.
const store = async () => (await import("../db")).pool;
function scheduleHits(write: () => Promise<void>) {
  try {
    after(write);
  } catch {
    // Workers have no Next request. Flush the same batch without interrupting the gate.
    void write();
  }
}
export function styleRuntime(open: typeof store | undefined, schedule = scheduleHits) {
  // P3 loads the theme and the rules concurrently for the same scope.
  // Keep private render findings off the public, schema-parsed theme.
  const missingLogo = new WeakSet<Scope>();
  async function read(scope: Scope) {
    if (open) {
      const pool = await open();
      const rows = await styleTransaction(pool, scope, (db) => layerRows(db, scope));
      const { theme, rules, settings } = readStyle(rows.map(snapshot));
      const recorded = new Set<string>();
      const hit = (ids: string[]) => {
        const items = rules
          .filter((r) => ids.includes(r.id) && !recorded.has(r.id))
          .map((r) => ({ layer: rows.find((l) => l.scope === levels[r.layer])!.id, rule: r.id }));
        if (!items.length) return;
        items.forEach((item) => recorded.add(item.rule));
        schedule(() => recordRuleHits(pool, scope, items).catch(() => console.warn("study_rule_hits_unavailable")));
      };
      bindRules(rules, rules, hit, () => missingLogo.has(scope));
      return { theme: settings?.contact ? {...theme,contact:settings.contact} : theme, rules, hit, pool };
    }
    if (scope.studyId || scope.workspaceId) throw Error("study_unavailable");
    return { theme: resolveLayers([capaNoisiaBase]), rules: [], hit: undefined };
  }
  const styleTools: Record<string, Handler> = open ? createStyleTools(open) : {};
  return {
    styleTools,
    ruleGates: open ? checks : [],
    async loadStudyTheme(scope: Scope) {
      const { theme, rules, hit, pool } = await read(scope);
      if (!pool) return bindRules(theme, rules, hit);
      const sealed = await sealedTheme(pool, scope, theme);
      if (sealed.logoUnavailable) missingLogo.add(scope);
      else missingLogo.delete(scope);
      return bindRules(sealed.theme, rules, hit, () => sealed.logoUnavailable);
    },
    async studyRules(scope: Scope): Promise<Rule[]> {
      return (await read(scope)).rules;
    },
  };
}
export const { styleTools, ruleGates, loadStudyTheme, studyRules } = styleRuntime(
  process.env.NOISIA_STUDY_AGENT_ENABLED === "true" ? store : undefined,
);
