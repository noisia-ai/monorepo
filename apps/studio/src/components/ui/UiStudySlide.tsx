import { Component, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiEmpty } from "./UiEmpty";
import { layouts } from "../../lib/study-spec/page";
import { components, type Area } from "../../lib/study-spec/components";
import type { ResolvedSlide } from "../../lib/study-spec/resolved";
import { artwork, deck, brandMarks, overBudget, safeAsset, type StudyRender } from "../../lib/study-page/blocks";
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
  const { mode, theme, poster, art:source=artwork, slides=[] } = render;
  const t=useTranslations("StudyPage");
  const { palette } = theme;
  const read = mode === "read";
  const sealed = mode === "print" || !!poster;
  const { layout, blocks } = slide;
  const areas: Area[] = layouts[layout];
  const hero = blocks.find(b => ["cover","chapter_divider","closing"].includes(b.component));
  const cover=hero?.component==="cover", divider=hero?.component==="chapter_divider";
  const closing=hero?.component==="closing";
  const photo=!theme.image.no_photos && safeAsset(slide.image ?? (hero && Object.entries(hero.assets).find(([k])=>!k.startsWith("logo"))?.[1]),sealed);
  const box=photo && slide.photoBox || undefined;
  const fit=box && !read ? Math.min((box[2]-box[0])/deck.width,(box[3]-box[1])/deck.height) : 0;
  const placement=box && fit ? {
    position:"absolute" as const, left:box[0], top:box[1]+(box[3]-box[1]-deck.height*fit)/2,
    width:deck.width,height:deck.height,transformOrigin:"top left",transform:"scale("+fit+")"
  } : {};
  const backdrop=safeAsset(slide.background,sealed);
  const background=photo || backdrop || (cover || divider ? source("v-soft.jpg") : undefined);
  const dark=parseInt(palette.background.slice(3,5),16)<128;
  const logo=theme.logo==="noisia" ? source(dark?"noisia-white.svg":"logo_norm.svg") : safeAsset(theme.logo,sealed);
  const coverLogo=cover && safeAsset(hero?.assets.logo,sealed);
  const chapter=slides.slice(0,index+1).filter(s=>s.blocks.some(b=>b.component==="chapter_divider")).length || 1;
  const base=(slide.footnote.trim().toLowerCase()!=="noisia" && slide.footnote) || blocks.map(b=>b.chart?.table.base || Object.values(b.tables)[0]?.base).find(Boolean);
  const evidence=blocks.some(b=>Object.keys(b.quotes).length || Object.keys(b.values).length || ["answers","before_after","three_readings","layers_frame","brand_cards"].includes(b.component));
  const note=base || (evidence ? slides.find(s=>s.blocks.some(b=>b.component==="conversation_total"))?.footnote || t("total") :
    theme.firma==="Noisia" && theme.logo==="noisia" ? "Social intelligence architects" : theme.firma);
  const solo=hero && blocks.length===1;
  const heroSize=slide.title.length>75 ? deck.title : slide.title.length>49 ? deck.logo : deck.display;
  const logos = blocks.every(b => brandMarks(b, sealed).every(item => item.mark));
  const rows = layout === "rows";
  const ratios = layout === "main_side" ? [2,1] : areas.map(() => 1);
  const width = read ? (render.width ?? 390) - 40 : deck.stage;
  const height = hero && blocks.length>1 ? deck.body-deck.logo : deck.body;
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
  const gap = deck.gutter;
  const page = String(index + 1).padStart(2,"0") + " / " + String(total).padStart(2,"0");
  return <section className="slide" data-slide={render.thumbnail?undefined:slide.id} id={render.thumbnail?undefined:slide.id} aria-label={slide.title}
    style={{ ...typography, position:"relative", boxSizing:"border-box", width:read ? "100%" : deck.width, height:read ? "auto" : deck.height,
      backgroundColor:palette.background, color:palette.ink, overflowWrap:"anywhere", fontVariantNumeric:"tabular-nums",
      breakAfter:index + 1 < total ? "page" : "auto", lineHeight:1.35 }}>
    {background && <img alt="" data-study-background={photo?"photo":"theme"} src={background} referrerPolicy="no-referrer"
      style={box && read ? {display:"block",width:"100%",height:"auto"} : {position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",objectPosition:"right center"}}/>}
    {cover && !photo && !backdrop && !read && !theme.image.no_photos && theme.logo==="noisia" &&
      <img src={source("cover-illustration.png")} alt="" style={{position:"absolute",right:0,top:0,width:"62%",height:"100%",objectFit:"contain"}}/>}
    {background && !box && <div style={{position:"absolute",inset:0,backgroundColor:palette.background,
      maskImage:hero && !read ? deck.fade : undefined, opacity:hero && !read ? 1 : .92}}/>}
    <div className="frame tw:[&_.ui-quote__source_.ui-source-icon_svg]:size-[0.75em]" style={{ display:"flex", flexDirection:"column", boxSizing:"border-box", position:"relative",
      height:read ? "auto" : "100%", padding:read ? "32px 20px" : deck.frame, gap:read ? 20 : deck.gutter, ...placement }}>
      {(cover || closing) && <header style={{display:"flex",alignItems:"center",gap:deck.gutter}}>
        {logo && <img data-study-logo="" alt={theme.firma} src={logo} height={read?36:deck.logo}
          style={{maxWidth:"42%",objectFit:"contain"}} referrerPolicy="no-referrer"/>}
        {coverLogo && !theme.co_brand && <img alt={hero?.text.brand ?? ""} height={read?32:deck.icon} src={coverLogo}/>}
        {safeAsset(theme.co_brand ?? undefined, sealed) && <img alt="" src={theme.co_brand!} height={read?32:deck.icon}
          style={{maxWidth:"42%",objectFit:"contain"}} referrerPolicy="no-referrer"/>}
      </header>}
      <div style={{display:"flex",flexDirection:"column", minHeight:0, flex:read ? "auto" : 1, justifyContent:solo ? "center" : "flex-start",
        gap:read ? 20 : deck.section, position:"relative", width:solo && !read && !box ? closing?"72%":"51%" : "100%"}}>
        {cover && <strong style={{color:"var(--ui-color-teal-text)",background:"var(--ui-color-teal-soft)",
          padding:"var(--ui-space-2) var(--ui-space-4)",borderRadius:"var(--ui-radius-control)",alignSelf:"start"}}>{t("report")}</strong>}
        {divider && <span style={{fontSize:read?deck.title:deck.display,lineHeight:1,fontWeight:700,
          color:palette.up}}>{String(chapter).padStart(2,"0")}</span>}
        <h2 data-study-title="" style={{fontSize:read ? hero ? 38 : 28 : solo ? heroSize : deck.title, letterSpacing:"-.025em",
          lineHeight:1.08, margin:0, fontWeight:700}}>{slide.title}</h2>
        <div data-study-grid="" style={{display:"grid", gap, minWidth:0, minHeight:0,
          gridTemplateColumns:read || rows ? "minmax(0,1fr)" : ratios.map(v => `minmax(0,${v}fr)`).join(" "),
          gridTemplateRows:!read && rows ? weights.filter(Boolean).map(v => `minmax(0,${v}fr)`).join(" ") : undefined,
          height:read || solo ? "auto" : height}}>
          {groups.map((group,i) => {
            if (!group.length) return null;
            const w = read || rows ? width : (width - gap * (areas.length - 1)) * ratios[i]! / sum(ratios);
            const h = rows ? (height - gap * (count - 1)) * weights[i]! / sum(weights) : height;
            return <div key={areas[i]} data-area={areas[i]} style={{ display:"grid", gap, minWidth:0, minHeight:0,
              gridColumn:!read && !rows ? i + 1 : undefined,
              gridTemplateRows:read || solo ? undefined : group.map(b => `minmax(0,${components[b.component].height[b.area]}fr)`).join(" ") }}>
              {group.map(b => <div key={b.id} data-block={b.id} data-component={b.component} style={{minWidth:0, minHeight:0}}>
                <StudyBoundary content={b}>
                  <UiStudyBlocks {...render} scope={slide.editionLabel} block={b} width={w} logos={logos}
                    height={(h - gap * (group.length-1)) * components[b.component].height[b.area] / weights[i]!}/>
                </StudyBoundary>
              </div>)}
            </div>;
          })}
        </div>
      </div>
      <footer style={{display:"flex",gap:16,justifyContent:"space-between",alignItems:"baseline",fontSize:read ? 13 : deck.note,
        color:palette.muted,position:"relative",backgroundColor:photo && !box?palette.background:undefined,borderRadius:deck.radius,padding:photo?"var(--ui-space-2)":"0"}}>
        <span>{note}</span><span style={{whiteSpace:"nowrap"}}>{page}</span>
      </footer>
    </div>
  </section>;
}
