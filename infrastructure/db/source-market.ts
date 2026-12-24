// The brief accepts a region code, a locale, or a market written in words.
// Use the runtime's region names and likely language, never the brand name.
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const regions = new Map<string, string>();
function regionFor(name: string) {
  if (!regions.size) {
    const names = ["es", "en"].map(locale => new Intl.DisplayNames(locale, { type: "region", fallback: "none" }));
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (const first of letters) for (const last of letters) {
      const code = first + last;
      for (const dictionary of names) {
        const label = dictionary.of(code);
        if (label) {
          regions.set(plain(label), code);
          regions.set(plain(code), code);
        }
      }
    }
  }
  return regions.get(plain(name));
}

export function samplingLanguage(markets: unknown, fallback: string) {
  const languages = new Set<string>();
  if (typeof markets === "string") {
    for (const value of markets.split(/[,;/\n]/u)) {
      const locale = /^([a-z]{2})[-_]([a-z]{2})$/i.exec(value.trim());
      const region = regionFor(locale?.[2] ?? value);
      if (!region) continue;
      const language = locale?.[1]?.toLowerCase() ?? new Intl.Locale("und-" + region).maximize().language;
      if (language && language !== "und") languages.add(language);
    }
  }
  return languages.size === 1 ? [...languages][0]! : fallback.toLowerCase().split("-")[0]!;
}
