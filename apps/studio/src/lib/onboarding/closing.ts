type Sheet = Record<string, { value?: unknown; source?: string; seq?: number } | undefined>;

/**
 * What the conversation says when the agent's turn ended well but left no words to show: its closing can be dropped
 * whole by the prose guard (too long, a link). The turn is never mute. This text is written here, from what the turn
 * left on the sheet, and none of it comes from the model.
 */
export function closingWithoutWords(locale: string, before: Sheet, after: Sheet) {
  const kept = Object.keys(after).filter(key => {
    const now = after[key], was = before[key];
    // Whatever is not the person's own entry and changed during the turn is something the agent left.
    return !!now && now.source !== "person" && (was?.seq !== now.seq || was?.source !== now.source);
  });
  const brief = kept.filter(key => key.startsWith("brief.")).length;
  const sheet = kept.filter(key => !key.includes(".")).length;
  const es = locale === "es-MX";
  const count = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
  // Every sentence agrees with its count: a note about one value that says "them" reads as a machine's.
  const say = (n: number, one: string, many: string) => n === 1 ? one : many;
  if (!brief && !sheet) return es
    ? "Leí tu mensaje, pero esta vez no pude guardar nada de él. Llena la tarjeta o envíalo de nuevo."
    : "I read your message, but I could not save anything from it this time. Fill in the card, or send it again.";
  const parts: string[] = [];
  if (brief) parts.push(es
    ? "Guardé " + count(brief, "respuesta", "respuestas") + " del brief a partir de tu mensaje. " + say(brief, "Aparecerá como propuesta mía", "Aparecerán como propuestas mías") + " en el primer brief que abras para esta marca."
    : "I saved " + count(brief, "answer", "answers") + " for the brief from your message. " + say(brief, "It will appear as my proposal", "They will appear as my proposals") + " in the first brief you open for this brand.");
  parts.push(sheet
    ? (es ? "Propuse " + count(sheet, "dato", "datos") + " para la ficha de la marca. " + say(sheet, "Revísalo", "Revísalos") + " junto a esta conversación."
      : "I proposed " + count(sheet, "value", "values") + " for the brand sheet. Check " + say(sheet, "it", "them") + " beside this chat.")
    : (es ? "No propuse datos para la ficha de la marca: llena la tarjeta o pídeme que los proponga desde tus notas."
      : "I did not propose values for the brand sheet: fill in the card, or ask me to propose them from your notes."));
  return parts.join(" ");
}

const FIELDS: Record<string, { es: string; en: string }> = {
  countries: { es: "países", en: "countries" },
  industry: { es: "industria", en: "industry" },
  competitors: { es: "competidores", en: "competitors" },
};

/**
 * Said after the agent's own closing when the conversation itself passed values from the brief to the brand card.
 * It names the fields: the agent's closing was written first and may say it proposed none of them, so a bare count
 * beside it would read as a contradiction. A field with no name here is still counted.
 */
export function copiedToSheet(locale: string, keys: string[]) {
  const es = locale === "es-MX";
  const names = keys.flatMap(key => FIELDS[key] ? [es ? FIELDS[key].es : FIELDS[key].en] : []);
  if (names.length === keys.length && names.length) {
    const list = new Intl.ListFormat(es ? "es-MX" : "en-US", { style: "long", type: "conjunction" }).format(names);
    return es
      ? "También pasé de tus notas a la ficha de la marca: " + list + ". Confirma o cambia en la tarjeta lo que haga falta."
      : "I also passed from your notes to the brand sheet: " + list + ". Confirm or change anything on the card.";
  }
  const one = keys.length === 1;
  return es
    ? "También pasé a la ficha de la marca " + (one ? "1 dato que ya venía" : keys.length + " datos que ya venían") + " en tus notas. " + (one ? "Confírmalo o cámbialo" : "Confírmalos o cámbialos") + " en la tarjeta."
    : "I also passed " + (one ? "1 value" : keys.length + " values") + " from your notes to the brand sheet. Confirm or change " + (one ? "it" : "them") + " on the card.";
}

const SPANISH = /[ñ¿¡áéíóú]|\b(?:el|la|los|las|de|del|que|con|para|una|por|es|en|y|se|su|sus|al|lo)\b/giu;
const ENGLISH = /\b(?:the|and|of|to|in|is|for|with|that|this|it|are|on|as|at|be|or|from|by)\b/giu;
/**
 * The language a person is writing in, for what the conversation itself says after the agent. The agent answers in
 * the language of the last message, so a note in the screen's language beside it would read as two voices.
 */
export function messageLanguage(text: string | undefined, screen: string): "es-MX" | "en-US" {
  const spanish = text?.match(SPANISH)?.length ?? 0, english = text?.match(ENGLISH)?.length ?? 0;
  return spanish === english ? (screen === "es-MX" ? "es-MX" : "en-US") : spanish > english ? "es-MX" : "en-US";
}
