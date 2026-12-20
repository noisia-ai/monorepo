import { useLocale, useTranslations } from "next-intl";
import { Star, Quotes } from "@phosphor-icons/react/ssr";
import { safeAsset, type BlockProps } from "../../lib/study-page/blocks";
import { UiEmpty } from "./UiEmpty";
import { UiQuote } from "./UiQuote";
import { UiMention } from "./UiMention";
import { UiSheet, UiSection, UiStack } from "./UiSheet";

export function UiStudyEvidence({ block, mode, theme, poster }: BlockProps) {
  const locale = useLocale();
  const t = useTranslations("StudyPage");
  const quotes = Object.values(block.quotes).flat();
  const photos = Object.values(block.assets).map(src => safeAsset(src, !!poster));
  const size = Math.max(photos.length, quotes.length);
  if (!size) return <UiEmpty>{t("empty")}</UiEmpty>;
  const feature = block.component === "quote_bubble" && size === 1;
  const columns = mode === "read" ? 1 : Math.min(size, size > 4 ? 3 : 4);
  return <div data-evidence={block.component} style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gap: "var(--ui-space-4)", alignContent: "center", height: "100%" }}>
    {Array.from({length: size}, (_, i) => {
      const quote = quotes[i], photo = photos[i];
      const date = quote && Number.isFinite(Date.parse(quote.date)) ?
        new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(quote.date)) : quote?.date;
      const link = !poster && quote?.url?.startsWith("https://") ? quote.url : undefined;
      const caption = block.text["caption_" + (i + 1)] ?? block.text.caption;
      const reactions = block.values["interactions_" + (i + 1)]?.value;
      return <UiSheet key={i}><UiSection><UiStack>
        {photo && <img src={photo} alt={caption ?? ""} referrerPolicy="no-referrer"
          style={{ width: "100%", maxHeight: mode === "read" ? 250 : 340, objectFit: "contain" }}/>}
        {block.component === "review_card" && <Star size={20} color={theme.palette.up}/>}
        {feature && <Quotes weight="fill" color={theme.palette.up} size={mode === "read" ? 32 : 64}/>}
        {quote && (block.component === "in_real_life" && reactions != null && !poster ?
          <UiMention platform={quote.network} date={date ?? ""} text={quote.text} href={link ?? null} interactions={reactions}/> :
          <div style={{ fontSize: feature && mode !== "read" ? 44 : undefined, lineHeight: 1.32 }}>
            <UiQuote platform={quote.network} date={date} href={link} source={t("source")}>{quote.text}</UiQuote>
          </div>)}
        {quote?.translation && <p className="ui-secondary">{quote.translation}</p>}
        {caption && <span className="ui-section__description">{caption}</span>}
      </UiStack></UiSection></UiSheet>;
    })}
  </div>;
}
