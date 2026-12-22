// The stored text is editable. Translate only an unchanged, seeded Noisia rule.
const defaults: Record<string, string> = {
  "closing": "Close with recommendations backed by a precedent or marked open territory, a one-sentence answer and a signature.",
  "sources": "Start with search trends, then reviews.",
  "aprobacion": "Continue automatically through the plan, three statements and story list.",
  "photo": "Use candid documentary photographs of everyday adults for covers and chapter dividers. Vary expressions, settings and framing."
};

export function localizedRule(rule: {layer:string;id:string;text:string}, words:Record<string,string>) {
  return rule.layer==="noisia" && defaults[rule.id]===rule.text
    ? words["default_"+rule.id] ?? rule.text : rule.text;
}
