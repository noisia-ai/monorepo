/**
 * What of the new-brand form came from a paid research, and which brand that
 * research was asked for. A research is about one brand: when the form turns
 * to another brand, what was accepted from it must not travel along.
 */
export type ResearchAcceptance = {
  aliases: string[];
  brand: string;
  competitors: string[];
  description: string | null;
  notes: string | null;
};

export type ResearchedFields = { aliases: string[]; competitors: string[]; description: string; notes: string };

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/gu, " ").trim();

/** The same brand written with other capitals, accents or spacing is still the same brand. */
export const sameBrandName = (left: string, right: string) => fold(left) === fold(right);

export const emptyResearchAcceptance = (brand: string): ResearchAcceptance => ({ aliases: [], brand: brand.trim(), competitors: [], description: null, notes: null });

/** The list with the suggestions added, and which of them were not there before: only those came from the research. */
export function acceptResearchedList(current: readonly string[], suggestions: readonly string[], limit = 80) {
  const values = Array.from(new Set([...current, ...suggestions])).slice(0, limit);
  return { values, added: values.filter((value) => !current.includes(value)) };
}

/**
 * The fields without what was accepted from the research of another brand.
 * What the person typed themselves stays, and so does an accepted text they
 * have since rewritten: it is theirs now.
 */
export function withdrawResearchAcceptance(fields: ResearchedFields, accepted: ResearchAcceptance): ResearchedFields & { withdrawn: number } {
  const aliases = fields.aliases.filter((value) => !accepted.aliases.includes(value));
  const competitors = fields.competitors.filter((value) => !accepted.competitors.includes(value));
  const description = accepted.description !== null && fields.description === accepted.description ? "" : fields.description;
  const notes = accepted.notes !== null && fields.notes === accepted.notes ? "" : fields.notes;
  const withdrawn = (fields.aliases.length - aliases.length) + (fields.competitors.length - competitors.length)
    + (description === fields.description ? 0 : 1) + (notes === fields.notes ? 0 : 1);
  return { aliases, competitors, description, notes, withdrawn };
}
