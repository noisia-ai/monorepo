import { useLocale, useTranslations } from "next-intl";
import { Star, Quotes } from "@phosphor-icons/react/ssr";
import { deck, evidenceBySuffix, safeAsset, type BlockProps } from "../../lib/study-page/blocks";
import { UiEmpty } from "./UiEmpty";
import { UiQuote } from "./UiQuote";
import { UiMention } from "./UiMention";
import { UiSheet, UiSection, UiStack } from "./UiSheet";

export function UiStudyEvidence({ block, mode, theme, poster, width=deck.stage, height=deck.body }: BlockProps) {
  const locale = useLocale();
  const t = useTranslations("StudyPage");
  const entries = [...evidenceBySuffix(block)].sort(([a],[b]) => Number(a)-Number(b))
    .flatMap(([suffix,{photos,quotes}]) => Array.from({length:Math.max(photos.length,quotes.length)},(_,i) => ({
      suffix, quote:quotes[i], photo:safeAsset(photos[i], mode === "print" || !!poster),
    })));
  const size = entries.length;
  if (!size) return <UiEmpty>{t("empty")}</UiEmpty>;
  const read=mode==="read";
  const feature=block.component==="quote_bubble" && size===1;
  const capture=block.component==="quote_capture" && !!entries[0]?.photo;
  const compact=width<900 || height<500 || size>4;
  const columns = read ? 1 : Math.min(size, width<650 ? 1 : size>4 ? 3 : 4);
  return <div data-evidence={block.component} style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
    gap: "var(--ui-space-4)", alignContent: "center", height: "100%" }}>
    {entries.map(({suffix,quote,photo},i) => {
      const date = quote && Number.isFinite(Date.parse(quote.date)) ?
        new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(quote.date)) : quote?.date;
      const link = !poster && quote?.url?.startsWith("https://") ? quote.url : undefined;
      const caption = block.text["caption_" + suffix] ?? block.text.caption;
      const reactions = block.values["interactions_" + suffix]?.value;
      const rating=(block.values["stars_"+(suffix||i+1)] ?? block.values["estrellas_"+(suffix||i+1)] ??
        (size===1?block.values.stars ?? block.values.estrellas:undefined))?.value;
      return <div key={i} style={{display:"grid",gridTemplateColumns:capture&&!read?"1fr 1fr":"1fr",
        alignItems:"center",gap:deck.gutter,padding:read||compact?0:deck.panel,
        background:feature?"var(--ui-color-teal-soft)":undefined,borderRadius:deck.panel}}>
        {photo && <img src={photo} alt={caption ?? ""} referrerPolicy="no-referrer"
          style={{ width: "100%", maxHeight:read?250:capture?height-deck.logo:height/2, objectFit: "contain" }}/>}
        <UiSheet><UiSection><UiStack>
        {block.component==="review_card" && rating!=null && Number.isInteger(rating) && rating>=1 && rating<=5 &&
          <div data-review-stars={rating} aria-label={rating+" / 5"} style={{display:"flex",gap:"var(--ui-space-1)"}}>
            {[1,2,3,4,5].map(n=><Star key={n} size={read?20:deck.section} weight={n<=rating?"fill":"regular"} color={theme.palette.up}/>)}
          </div>}
        {feature && <div><Quotes weight="fill" color={theme.palette.up} size={read||compact?deck.section:deck.logo}/></div>}
        {quote && (block.component === "in_real_life" && reactions != null && !poster ?
          <UiMention platform={quote.network} date={date ?? ""} text={quote.text} href={link ?? null} interactions={reactions}/> :
          <div style={{ fontSize: read?16:feature && !compact ? deck.title:compact?deck.note:deck.copy, lineHeight: 1.32 }}>
            <UiQuote platform={quote.network} date={date} href={link} source={t("source")}>{quote.text}</UiQuote>
          </div>)}
        {quote?.translation && <p className="ui-secondary">{quote.translation}</p>}
        {caption && <span className="ui-section__description">{caption}</span>}
      </UiStack></UiSection></UiSheet></div>;
    })}
  </div>;
}
