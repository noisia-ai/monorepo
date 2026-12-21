import type { QuoteCard } from "@noisia/db/study-book/data-capture";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { withStudyPage } from "../study-page/chromium";
import { studyHead } from "../study-page/policy";
import type { Locale } from "../study-spec/format";
import { safePacket } from "./project";

const escape = (v:string) => v.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

// A sealed quotation card (ADR 036 §7). No navigation to a post or remote image.
export function cardDocument({text,network,date}:QuoteCard,locale:Locale) {
  try { safePacket({text,network,date}); }
  catch { throw Error("cita_no_capturable"); }
  if (!text || text.length>4000 || !/^[\p{L}\p{N} ._-]{1,80}$/u.test(network) || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw Error("cita_no_capturable");
  const {ink,canvas,muted}=tokens.color;
  const day=new Intl.DateTimeFormat(locale,{dateStyle:"long",timeZone:"UTC"}).format(new Date(date));
  return studyHead(locale)+`<style>
    body{margin:0;background:${canvas};color:${ink};font-family:Arial,sans-serif}
    article{padding:64px;overflow-wrap:anywhere}
    header{display:flex;align-items:baseline;justify-content:space-between;gap:32px;font-size:30px}
    time{color:${muted};flex:none}
    blockquote{margin:42px 0 0;font-size:${text.length>500?32:46}px;line-height:1.25;white-space:pre-wrap}
  </style></head><body><article><header><b>${escape(network)}</b><time>${escape(day)}</time></header>
  <blockquote>${escape(text)}</blockquote></article></body></html>`;
}

export function paintQuote(card:QuoteCard,locale:Locale) {
  return withStudyPage(cardDocument(card,locale),async page=>{
    const post=page.locator("article");
    const box=await post.boundingBox();
    if (!box || box.height>4800) throw Error("instantanea_demasiado_grande");
    return post.screenshot({type:"png",timeout:15000});
  },{width:1080,height:1080});
}
