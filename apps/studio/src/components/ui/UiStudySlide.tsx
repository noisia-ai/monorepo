import { Component, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiEmpty } from "./UiEmpty";
import { layouts } from "../../lib/study-spec/page";
import { components, type Area } from "../../lib/study-spec/components";
import type { ResolvedSlide } from "../../lib/study-spec/resolved";
import { brandMarks, overBudget, safeAsset, type StudyRender } from "../../lib/study-page/blocks";
import { UiStudyBlocks } from "./UiStudyBlocks";

function EmptyStudyContent() {
  const t = useTranslations("StudyPage");
  return <UiEmpty>{t("empty")}</UiEmpty>;
}

export class StudyBoundary extends Component<{content:object;children:ReactNode}> {
  state = { failed:false };
  static getDerivedStateFromError() { return {failed:true}; }
  componentDidCatch(_error: Error, _info: React.ErrorInfo) {
    // Errors can carry client text. Only report a constant identifier.
    console.error("study_render_failed");
  }
  componentDidUpdate(previous:Readonly<{content:object}>) {
    if (this.state.failed && previous.content !== this.props.content) this.setState({failed:false});
  }
  render() { return this.state.failed ? <EmptyStudyContent/> : this.props.children; }
}

type Props = StudyRender & { slide: ResolvedSlide; index: number; total: number };
export function UiStudySlide({slide,index,total,...render}: Props) {
  const { mode, theme, poster } = render;
  const { palette } = theme;
  const read = mode === "read";
  const sealed = mode === "print" || !!poster;
  const { layout, blocks } = slide;
  const areas: Area[] = layouts[layout];
  const hero = blocks.find(b => ["cover","chapter_divider","closing"].includes(b.component));
  const background = safeAsset(slide.background, sealed);
  const art = safeAsset(slide.image ?? (hero && Object.values(hero.assets)[0]), sealed);
  const cards = blocks.filter(b => b.component === "brand_cards");
  const logos = cards.every(b => brandMarks(b, sealed).every(item => item.mark));
  const rows = layout === "rows";
  const ratios = layout === "main_side" ? [2,1] : areas.map(() => 1);
  const width = read ? (render.width ?? 390) - 40 : 1700;
  const height = 690;
  const dense = blocks.some(b=>Object.values(b.tables).some(table=>table.rows.length>8));
  // Keep the Studio table, quote and metric primitives at presentation size
  // even when the 1920 px stage is fitted into a narrow window.
  const typography = read ? {fontSize:"var(--ui-text-md)"} : {
    fontSize:dense ? 18 : 26, "--ui-text-xs":dense ? "16px" : "20px",
    "--ui-text-sm":"22px", "--ui-leading-body":"30px", "--ui-text-kpi":"44px", "--ui-leading-kpi":"54px", "--ui-space-4":"28px",
    "--ui-space-2":dense ? "5px" : "16px",
  };
  const groups = areas.map(area => blocks.filter(block => block.area === area));
  const weights = groups.map(group => group.reduce((sum, b) => sum + components[b.component].height[b.area],0));
  if (overBudget(layout,blocks).length) {
    if (read && !sealed) return <EmptyStudyContent/>;
    throw Error("study_area_overflow");
  }
  const sum = (values: number[]) => values.reduce((a,b) => a+b,0);
  const count = weights.filter(Boolean).length;
  const gap = 24;
  const page = String(index + 1).padStart(2,"0") + " / " + String(total).padStart(2,"0");
  return <section className="slide" data-slide={slide.id} id={slide.id} aria-label={slide.title}
    style={{ ...typography, position:"relative", boxSizing:"border-box", width:read ? "100%" : 1920, height:read ? "auto" : 1080,
      backgroundColor:palette.background, color:palette.ink, overflowWrap:"anywhere", fontVariantNumeric:"tabular-nums",
      breakAfter:index + 1 < total ? "page" : "auto", lineHeight:1.35 }}>
    {background && <img alt="" src={background} referrerPolicy="no-referrer"
      style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover"}}/>}
    <div className="frame tw:[&_.ui-quote__source_.ui-source-icon_svg]:size-[0.75em]" style={{ display:"flex", flexDirection:"column", boxSizing:"border-box", position:"relative",
      height:read ? "auto" : "100%", padding:read ? "32px 20px" : "68px 110px 60px", gap:read ? 20 : 24 }}>
      <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",minHeight:read ? 0 : 34,fontSize:read ? 16 : 24}}>
        {theme.logo === "noisia" ? <strong>noisia</strong> : safeAsset(theme.logo, sealed) ?
          <img alt={theme.firma} src={theme.logo} height={32} referrerPolicy="no-referrer"/> : null}
        {safeAsset(theme.co_brand ?? undefined, sealed) && <img alt="" src={theme.co_brand!} height={32} referrerPolicy="no-referrer"/>}
      </header>
      {art && <img className="cover-art" alt="" src={art} referrerPolicy="no-referrer" style={read ?
        { width:"100%",maxHeight:320,objectFit:"cover" } :
        {position:"absolute",right:0,top:0,width:"43%",height:"100%",objectFit:"cover"}}/>}
      <div style={{display:"flex",flexDirection:"column", minHeight:0, flex:read ? "auto" : 1, justifyContent:hero ? "center" : "flex-start",
        gap:read ? 20 : 34, position:"relative", width:art && !read ? "53%" : "100%"}}>
        <h2 data-study-title="" style={{fontSize:read ? hero ? 38 : 28 : hero ? 90 : 46, letterSpacing:"-.025em",
          lineHeight:1.08, margin:0, fontWeight:700}}>{slide.title}</h2>
        <div data-study-grid="" style={{display:"grid", gap, minWidth:0, minHeight:0,
          gridTemplateColumns:read || rows ? "minmax(0,1fr)" : ratios.map(v => `minmax(0,${v}fr)`).join(" "),
          gridTemplateRows:!read && rows ? weights.filter(Boolean).map(v => `minmax(0,${v}fr)`).join(" ") : undefined,
          height:read || hero ? "auto" : height}}>
          {groups.map((group,i) => {
            if (!group.length) return null;
            const w = read || rows ? width : (width - gap * (areas.length - 1)) * ratios[i]! / sum(ratios);
            const h = rows ? (height - gap * (count - 1)) * weights[i]! / sum(weights) : height;
            return <div key={areas[i]} data-area={areas[i]} style={{ display:"grid", gap, minWidth:0, minHeight:0,
              gridColumn:!read && !rows ? i + 1 : undefined,
              gridTemplateRows:read || hero ? undefined : group.map(b => `minmax(0,${components[b.component].height[b.area]}fr)`).join(" ") }}>
              {group.map(b => <div key={b.id} data-block={b.id} data-component={b.component} style={{minWidth:0, minHeight:0}}>
                <StudyBoundary content={b}>
                  <UiStudyBlocks {...render} block={b} width={w} logos={logos}
                    height={(h - gap * (group.length-1)) * components[b.component].height[b.area] / weights[i]!}/>
                </StudyBoundary>
              </div>)}
            </div>;
          })}
        </div>
      </div>
      <footer style={{display:"flex",gap:16,justifyContent:"space-between",alignItems:"baseline",fontSize:read ? 13 : 18,
        color:palette.muted,position:"relative"}}>
        <span>{slide.footnote || (hero?.component === "closing" ? "" : theme.firma)}</span><span style={{whiteSpace:"nowrap"}}>{page}</span>
      </footer>
    </div>
  </section>;
}
