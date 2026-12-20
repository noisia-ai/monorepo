import type { Handler, Scope } from "../study-spec/tools";
import type { Gate } from "../study-spec/gates";
import { capaNoisiaBase, resolveLayers, type Rule } from "../study-spec/theme";

export const styleTools: Record<string, Handler> = {};
export const ruleGates: Gate[] = [];
export async function loadStudyTheme(scope: Scope) { void scope; return resolveLayers([capaNoisiaBase]); }
export async function studyRules(scope: Scope): Promise<Rule[]> { void scope; return []; }
