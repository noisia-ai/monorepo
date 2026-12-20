import type { Handler, Scope } from "../study-spec/tools";
import { capaNoisiaBase, resolveLayers, type Rule } from "../study-spec/theme";
import { layerRows, recordRuleHits, styleTransaction } from "@noisia/db/study-book/style-layers";
import { levels, resolveStyle, snapshot } from "./layers";
import { bindRules, ruleGates as checks } from "./gates";
import { createStyleTools } from "./tools";

export { gatesFor } from "./gates";
export { assetForStudy, uploadStudyPhoto } from "./tools";

// Standalone document previews have no database or actor authority. Expose no tools there.
// A study always needs a live store, even for reads. Never silently skip its white-label locks.
const store = async () => (await import("../db")).pool;
export function styleRuntime(open: typeof store | undefined) {
  async function read(scope: Scope) {
    if (open) {
      const pool = await open();
      const rows = await styleTransaction(pool, scope, (db) => layerRows(db, scope));
      const { theme, rules } = resolveStyle(rows.map(snapshot));
      const { after } = await import("next/server");
      const hit = (ids: string[]) => {
        const items = rules
          .filter((r) => ids.includes(r.id))
          .map((r) => ({ layer: rows.find((l) => l.scope === levels[r.layer])!.id, rule: r.id }));
        after(() => recordRuleHits(pool, scope, items));
      };
      return { theme, rules, hit };
    }
    if (scope.studyId || scope.workspaceId) throw Error("study_unavailable");
    return { theme: resolveLayers([capaNoisiaBase]), rules: [], hit: undefined };
  }
  const styleTools: Record<string, Handler> = open ? createStyleTools(open) : {};
  return {
    styleTools,
    ruleGates: open ? checks : [],
    async loadStudyTheme(scope: Scope) {
      const { theme, rules, hit } = await read(scope);
      return bindRules(theme, rules, hit);
    },
    async studyRules(scope: Scope): Promise<Rule[]> {
      return (await read(scope)).rules;
    },
  };
}
export const { styleTools, ruleGates, loadStudyTheme, studyRules } = styleRuntime(
  process.env.NOISIA_STUDY_AGENT_ENABLED === "true" ? store : undefined,
);
