import { z } from "zod";
import { visibleProse, sealedTerms } from "../agent-tools/conversation-prose";
import { socialSchema } from "./social-schema";
import type { Reader } from "./publication";

const themeSchema = z.object({
  accent: z.enum(["teal", "ink"]),
  logo: z.enum(["noisia", "faro"]),
  icons: z.enum(["delivery", "research"]),
});
const date = /^\d{4}-\d{2}/u;
// Read the sealed XL pages. In particular, never re-query the mutable cut,
// substitute the survey or infer an absolute count from rounded percentages.
export function compileClip(reader: Reader, manifest: Record<string, unknown>) {
  const { language, theme, recipe } = z
    .object({
      version: z.literal(2),
      language: z.enum(["en-US", "es-MX"]),
      theme: themeSchema,
      recipe: z.array(z.string()),
    })
    .parse(manifest);
  const es = language === "es-MX";
  const t = (en: string, mx: string) => (es ? mx : en);
  const { pages } = reader;
  const terms=sealedTerms(pages,recipe);
  const safe=(text:string|undefined,max:number)=>
    text && text.length<=max && visibleProse(text,terms)?text:undefined;
  const volume = pages[0]?.text.find((x) => /^\d+ (collected mentions|menciones recolectadas)$/u.test(x));
  const mentions = Number(volume?.split(" ")[0]);
  const pair = pages[recipe.indexOf("brand-cards")]?.text;
  const links = pages.flatMap((p) => p.links ?? []);
  const channels = [...new Set(links.map((q) => q.network))]
    .filter((x) => /^[\p{L} ._-]{1,30}$/u.test(x) && visibleProse(x))
    .slice(0, 4);
  const months = pages
    .flatMap((p, i) => (recipe[i] === "journey" ? p.text.flatMap((line) => date.exec(line)?.[0] ?? []) : []))
    .sort();
  const period =
    reader.period ??
    (months.length ? t("Chart ", "Gráfica ") + [...new Set([months[0], months.at(-1)])].join(" – ") : "");
  if (!period || !Number.isSafeInteger(mentions) || !pair || pair.length !== 6) throw Error("incomplete_clip");
  const items = [0, 3].map((offset) => {
    const match = /^(\d{1,3})% (.+)$/u.exec(pair[offset + 2]!);
    const label = safe(pair[offset], 55);
    if (!label || !match || Number(match[1]) > 100 || !visibleProse(match[2]!,terms)) throw Error("invalid_clip_metric");
    return { value: Number(match[1]), label, base: match[2]! };
  });
  if (
    items[0]!.base !== items[1]!.base ||
    !/^(of directional conversation about |de la conversación con dirección sobre )/u.test(items[0]!.base)
  )
    throw Error("clip_base");
  const quote = links.find(
    (q) =>
      channels.includes(q.network) &&
      date.test(q.date) &&
      q.text.length <= 110 &&
      // Literal evidence was verified at publication. Keep its vocabulary intact.
      !/@|https?:|(?:\d[\s.()-]*){7,}/iu.test(q.text),
  );
  const hook = safe(pages[0]?.title, 80) ?? t("What shapes the decision?", "¿Qué influye en la decisión?");
  const takeaway =
    safe(pages[recipe.indexOf("closing-light")]?.title, 112) ?? safe(pair[1], 112) ?? safe(pair[4], 112);
  if (!takeaway) throw Error("missing_clip_takeaway");
  const close = t("Explore the full study", "Abre el estudio completo");
  const piece = socialSchema.parse({
    format: "social",
    locale: es ? "es" : "en",
    background: { kind: "bloom", name: "v-bottom" },
    base: { mentions, period, channels: channels.map((platform) => ({ platform })) },
    scenes: [
      { type: "hook", text: hook, vo: hook },
      {
        type: "base",
        vo: mentions.toLocaleString(language) + " " + t("collected mentions", "menciones recolectadas"),
      },
      {
        type: "compare",
        items,
        unit: "%",
        note: {
          period,
          channels,
          source: t("Collected conversation", "Conversación recolectada"),
          what: t("Share of directional conversation", "Peso en la conversación con dirección"),
        },
        vo: items.map((i) => i.label + ", " + i.value + "%").join(". "),
      },
      ...(quote
        ? [{ type: "quote", text: quote.text, platform: quote.network, meta: quote.date.slice(0, 7) }]
        : []),
      { type: "takeaway", text: takeaway, vo: takeaway },
      { type: "takeaway", text: close, vo: close },
    ],
  });
  return { piece, theme, durations: quote ? [5, 5, 6, 5, 6, 3] : [5, 6, 9, 7, 3] };
}
export type Clip = ReturnType<typeof compileClip>;
