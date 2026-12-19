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
  if (!brief && !sheet) return es
    ? "Leí tu mensaje, pero esta vez no pude guardar nada de él. Llena la tarjeta o envíalo de nuevo."
    : "I read your message, but I could not save anything from it this time. Fill in the card, or send it again.";
  const parts: string[] = [];
  if (brief) parts.push(es
    ? "Guardé " + count(brief, "respuesta", "respuestas") + " del brief a partir de tu mensaje. Aparecerán como propuestas mías en el primer brief que abras para esta marca."
    : "I saved " + count(brief, "answer", "answers") + " for the brief from your message. They will appear as my proposals in the first brief you open for this brand.");
  parts.push(sheet
    ? (es ? "Propuse " + count(sheet, "dato", "datos") + " para la ficha de la marca. Revísalos junto a esta conversación."
      : "I proposed " + count(sheet, "value", "values") + " for the brand sheet. Check them beside this chat.")
    : (es ? "No propuse datos para la ficha de la marca: llena la tarjeta o pídeme que los proponga desde tus notas."
      : "I did not propose values for the brand sheet: fill in the card, or ask me to propose them from your notes."));
  return parts.join(" ");
}

/** Said after the agent's own closing when the conversation itself passed values from the brief to the brand card. */
export function copiedToSheet(locale: string, n: number) {
  return locale === "es-MX"
    ? "También pasé a la ficha de la marca " + (n === 1 ? "1 dato" : n + " datos") + " que ya venían en tus notas. Confírmalos o cámbialos en la tarjeta."
    : "I also passed " + (n === 1 ? "1 value" : n + " values") + " from your notes to the brand sheet. Confirm or change them on the card.";
}
