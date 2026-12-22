export type SignalTopicLocalization = {
  original_language: string;
  original: { name: string; definition: string };
  en: { name: string; definition: string };
  es: { name: string; definition: string };
};

/** Translation changes presentation while retaining the corpus text for reference. */
export function localizedSignalTopic<T extends { label: string; definition: string; localization?: SignalTopicLocalization }>(
  term: T, locale: string,
): T {
  const version = term.localization?.[locale.toLowerCase().startsWith("es") ? "es" : "en"];
  return version ? { ...term, label: version.name, definition: version.definition } : term;
}

export function matchesSignalTopic(topic: Parameters<typeof localizedSignalTopic>[0], locale: string, query: string) {
  const normalize = (value:string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const needle = normalize(query);
  if (!needle) return true;
  const shown = localizedSignalTopic(topic,locale);
  const source = topic.localization?.original;
  return [topic.label,topic.definition,shown.label,shown.definition,source?.name,source?.definition]
    .some(value => value && normalize(value).includes(needle));
}
