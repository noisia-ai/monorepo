import { freePolicy, sanitizeFree } from "../../lib/study-page/free";
import type { ResolvedBlock } from "../../lib/study-spec/resolved";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { useTranslations } from "next-intl";

export function UiStudyFree({ block, sealed = false }: {block: ResolvedBlock; sealed?: boolean}) {
  const t = useTranslations("StudyPage");
  const html = sanitizeFree(block.html ?? "");
  // The print document is sealed already. Keep text in the frame so the
  // editable presentation capture can measure each line.
  if (sealed) return <div data-free="" style={{fontSize:"1.4em",lineHeight:1.45}} dangerouslySetInnerHTML={{ __html: html }}/>;
  const {color, font, text, space} = tokens;
  const style = `body{margin:0;color:${color.ink};font:${text.lg}/1.45 ${font.family};overflow-wrap:anywhere}
    .study-accent{color:${color["teal-text"]}}.study-muted{color:${color.muted}}.study-lead{font-size:${text.kpi}}
    .study-grid{display:grid;gap:${space[4]}}.study-note{background:${color["teal-soft"]};padding:${space[4]}}`;
  return <iframe title={t("free")} sandbox="" referrerPolicy="no-referrer" className="tw:border-0 tw:w-full tw:h-full"
    srcDoc={`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${freePolicy}"><style>${style}</style>${html}`}/>;
}
