import { useTranslations } from "next-intl";
import { ArrowRight, CheckCircle, Stack, BookOpen, Compass, Path, ChatCircleText, MagnifyingGlass, ChartLineUp, Target, Flag, UsersThree, Clock } from "@phosphor-icons/react/ssr";
import { components } from "../../lib/study-spec/components";
import { artwork, deck, evidenceBySuffix, records, safeAsset, tableRows, type BlockProps } from "../../lib/study-page/blocks";
import { UiStudyCompare } from "./UiStudyCompare";
import { UiStudyFree } from "./UiStudyFree";
import { UiStudyEvidence } from "./UiStudyEvidence";
import { UiSheet, UiSection, UiStack } from "./UiSheet";
import { UiMetric, UiMetrics } from "./UiMetric";
import { UiQuote } from "./UiQuote";
import { UiTable } from "./UiTable";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { UiEmpty } from "./UiEmpty";

export function UiStudyBlocks(props: BlockProps) {
  const t = useTranslations("StudyPage");
  const { block, mode, theme, poster } = props;
  const { component: id, text, values } = block;
  const read = mode === "read";
  const { palette } = theme;
  const table = Object.values(block.tables)[0];
  const rows = table ? tableRows(table) : [];
  const groups = records(block);
  const amounts = Object.values(values);
  const evidence = evidenceBySuffix(block);
  const body = read ? 16 : deck.gutter;
  const art=props.art ?? artwork;
  const sealed=mode==="print" || !!poster;
  const narrow=read || (props.width ?? deck.stage)<900;
  const gap=read ? 16 : deck.gutter;
  const small=read ? 16 : deck.note;
  const inset=read ? 16 : deck.panel;
  const card={borderRadius:deck.radius,border:"1px solid var(--ui-color-line-strong)",padding:inset,
    background:"var(--ui-color-canvas)",color:"var(--ui-color-ink)",minWidth:0};
  const accent="var(--ui-color-teal-text)";
  const icons=[MagnifyingGlass,ChartLineUp,Target,Flag,UsersThree,Clock,ChatCircleText,CheckCircle];
  const grid=(columns:number)=>({display:"grid",minWidth:0,gap,gridTemplateColumns:"repeat("+(read?1:columns)+",minmax(0,1fr))"});
  if (id === "free") return <UiStudyFree block={block} sealed={!!poster}/>;
  if (id === "brand_cards" || id === "chart" || components[id].preset)
    return id === "brand_cards" || table || block.chart ? <UiStudyCompare {...props}/> : <UiEmpty>{t("empty")}</UiEmpty>;
  if (["in_real_life","quote_bubble","quote_capture","review_card","ad_card"].includes(id))
    return <UiStudyEvidence {...props}/>;
  if (id === "cover" || id === "chapter_divider" || id === "closing") {
    const branded=theme.logo==="noisia" && theme.firma==="Noisia";
    const signature=branded && (!text.signature || text.signature.toLowerCase()==="noisia") ? t("founders") : text.signature || theme.firma;
    return <div style={{display:"grid",gap,alignContent:"center"}}>
      {(text.subtitle || text.answer) && <p style={{fontSize:read ? 22 : deck.section, lineHeight:1.3, margin:0}}>{text.subtitle ?? text.answer}</p>}
      {text.brand && <strong style={{fontSize:body,color:palette.muted}}>{[text.brand,props.scope].filter(Boolean).join(" · ")}</strong>}
      {id==="chapter_divider" && <div style={grid(2)}>
        {groups.slice(0,2).map(({suffix,fields})=><div key={suffix}>
          <strong style={{fontSize:read?deck.section:deck.logo,color:palette.up}}>{fields.figure ?? values["value_"+suffix]?.text}</strong>
          <div>{fields.label}</div>
        </div>)}
      </div>}
      {id==="closing" && <div style={{display:"grid",gap:"var(--ui-space-2)",fontSize:body}}>
        <strong>{signature}</strong>
        <span style={{color:palette.muted}}>{theme.contact ?? (branded?"hola@noisia.ai · noisia.ai":"")}</span>
      </div>}
    </div>;
  }
  if (id === "conversation_total") {
    const compact=read || (props.height ?? deck.body)<280;
    return <div style={{display:"flex",gap,alignItems:"center",height:"100%",justifyContent:"center"}}>
      <span style={{display:"grid",placeItems:"center",padding:compact?12:deck.panel,borderRadius:deck.radius,
        background:"var(--ui-color-teal-soft)"}}><ChatCircleText size={compact?deck.section:deck.display} color={accent}/></span>
      <div>
        <strong aria-label={t("total")} style={{fontSize:compact?deck.title:narrow?deck.stat:deck.total,display:"block",lineHeight:1.28,letterSpacing:"-.04em"}}>
          {values.total?.text ?? amounts[0]?.text}</strong>
        <div style={{fontSize:body,color:palette.muted}}>{text.label ?? t("total")}</div>
      </div>
    </div>;
  }
  if (table && ["geo_table","sources_list","topic_map"].includes(id)) {
    return <UiTable label={text.caption ?? table.base} caption={text.note}
      columns={table.columns.map(c => ({label:c.label, numeric:c.role === "measure"}))}
      rows={rows.map((row,i) => ({key:String(i), cells:row.map((value,j) =>
        ["red","network"].includes(table.columns[j]!.name) ? <span key={j}><SignalSourceIcon platform={value} size={12}/> {value}</span> : value)}))}/>;
  }
  if (id === "chapter_dashboard") {
    // estudio.motivos carries direction counts and cuota alongside volume.
    // The resolved, suppressed rows are safe to use. A volume bar needs
    // only motivo and mentions, never an unplotted percentage or its base.
    const tables=Object.values(block.tables).map(table=>{
      if(!table.columns.some(c=>c.name==="motivo") || !table.columns.some(c=>c.name==="mentions") ||
        table.columns.some(c=>c.type==="month" || c.type==="date"))return table;
      return {...table,columns:table.columns.filter(c=>c.name==="motivo" || c.name==="mentions"),
        rows:table.rows.map(({motivo,mentions})=>({motivo:motivo??null,mentions:mentions??null}))};
    });
    return <div style={{display:"grid",gap,height:"100%",gridTemplateRows:read ? undefined : "auto minmax(0,1fr) auto"}}>
      <UiMetrics>{Object.entries(values).map(([k,v]) => <UiMetric key={k} headline={v.text} footer={null}
        label={text[k] ?? table?.columns.find(c => c.name === k)?.label ?? text.label ?? (k==="total"?t("total"):k.replaceAll("_"," "))}/>)}</UiMetrics>
      <div style={{...grid(Math.max(1,tables.length)),minHeight:0}}>
        {tables.map((data,i)=><UiStudyCompare key={i} {...props} width={((props.width ?? deck.stage)-gap*(tables.length-1))/tables.length}
          height={Math.max(160,(props.height ?? deck.body)-200)}
          block={{...block,tables:{data},component:data.columns.some(c=>c.type==="month" || c.type==="date")?"monthly_compare":"brand_share"}}/>)}
      </div>
      {text.caption && <strong style={{fontSize:body,color:palette.muted}}>{text.caption}</strong>}
    </div>;
  }
  const items = Array.from({length:id==="method" && groups.length?groups.length:Math.max(groups.length, rows.length)}, (_,i) => {
    const fields = groups[i]?.fields ?? {};
    const suffix = groups[i]?.suffix ?? String(i+1);
    const extra = Object.entries(fields).filter(([k]) => !["label","body","caption"].includes(k)).map(([,v]) => v);
    return { suffix, title: fields.label ?? rows[i]?.[0], body: fields.body ?? rows[i]?.slice(1).join(" · "), extra };
  });
  if (!items.length) return <UiEmpty>{t("empty")}</UiEmpty>;
  if (id==="contents") {
    const slides=props.slides ?? [];
    const chapters=slides.filter(s=>s.blocks.some(b=>b.component==="chapter_divider"));
    const tall=items.length<=4;
    return <div style={{...grid(narrow?2:tall?items.length:Math.ceil(items.length/2)),alignContent:"center",height:"100%"}}>
      {items.map(({suffix,title,body:copy},i)=>{
        const slide=chapters[i] ?? slides.find(s=>s.chapter==="c"+suffix);
        const target=slide?slides.indexOf(slide):-1;
        const src=safeAsset(evidence.get(suffix)?.photos[0] ?? slide?.image ??
          Object.values(slide?.blocks.find(b=>b.component==="chapter_divider")?.assets ?? {})[0],sealed);
        const Tag=props.jump && target>=0?"button":"div";
        return <Tag key={suffix} type={Tag==="button"?"button":undefined} onClick={Tag==="button"?()=>props.jump?.(target):undefined}
          style={{...card,display:"grid",alignContent:"start",textAlign:"start",gap:"var(--ui-space-2)",
            padding:read?16:deck.note,cursor:Tag==="button"?"pointer":undefined}}>
          {block.variant!=="text" && <img alt="" src={src || art((["conversation.svg","gift.svg","calendar.svg"] as const)[i%3]!)}
            style={{width:"100%",height:read?120:tall?200:92,borderRadius:"var(--ui-radius-control)",objectFit:src?"cover":"contain",
              background:src?undefined:theme.palette.series[i%theme.palette.series.length],objectPosition:src?"right":"center"}}/>}
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",color:accent}}>
            <strong style={{fontSize:read?22:deck.section}}>{suffix.padStart(2,"0")}</strong>
            {target>=0 && <span style={{fontSize:small}}>p. {target+1}</span>}
          </div>
          <strong style={{fontSize:read?20:deck.copy}}>{title}</strong>
          <span style={{fontSize:read?16:20}}>{copy}</span>
        </Tag>;
      })}
    </div>;
  }
  if (id==="answers" && block.chart?.type==="bar") {
    const chart=block.chart;
    const counts=chart.table.rows.map(r=>r.mentions && "value" in r.mentions ? r.mentions : null);
    const peak=Math.max(1,...counts.map(v=>v?.value ?? 0));
    return <div style={{display:"grid",height:"100%",alignContent:"center",gap:items.length>4?small:narrow?gap:64}}>
      <strong style={{fontSize:body,color:palette.muted}}>{chart.title}</strong>
      {items.map(({suffix,title,body:copy},i)=><div key={suffix} style={{display:"grid",alignItems:"center",gap:narrow?small:deck.panel,
        gridTemplateColumns:narrow?"1fr":"minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1.5fr)"}}>
        <strong style={{fontSize:read?20:deck.gutter}}>{title}</strong>
        <div style={{display:"grid",alignItems:"center",gap:small,gridTemplateColumns:"1fr 4em"}}>
          <div aria-hidden style={{borderRadius:deck.radius,background:"var(--ui-color-teal-soft)"}}>
            <div style={{height:read?20:items.length>4?deck.gutter:deck.section,borderRadius:deck.radius,background:palette.up,width:((counts[i]?.value ?? 0)/peak*100)+"%"}}/>
          </div>
          <strong style={{fontSize:read?20:deck.section,textAlign:"right"}}>{counts[i]?.text}</strong>
        </div>
        <span style={{fontSize:read?16:deck.copy}}>{copy}</span>
      </div>)}
    </div>;
  }
  if (id==="layers_frame" || id==="method" || id==="recommendations" || id==="answers") {
    const answers=id==="answers", layers=id==="layers_frame", campaign=id==="recommendations";
    const campaignArt=campaign && !theme.image.no_photos && safeAsset(block.assets.image_1,sealed);
    const wide=!narrow && !answers && !layers && !campaign;
    const many=items.length>4;
    const columns=campaign && !narrow ? items.length : !narrow && answers ? Math.min(4,many?Math.ceil(items.length/2):items.length) : wide?2:1;
    return <div style={{display:"grid",gap,height:"100%",alignContent:"center",
      gridTemplateColumns:narrow || answers || wide ? "minmax(0,1fr)" : layers?"4fr 6fr":"1fr 3fr"}}>
      {id==="method" && props.scope && <strong style={{fontSize:body,color:palette.muted}}>{props.scope}</strong>}
      {id==="method" && table && !!groups.length && <div style={grid(Math.max(1,rows.length))}>
        {rows.map(([name,...amount],i)=><div key={i} style={{...card,display:"flex",alignItems:"center",gap:small}}>
          <span style={{display:"grid"}}><SignalSourceIcon platform={name ?? null} size={body}/></span>
          <strong>{name}</strong><span>{amount.join(" · ")}</span>
        </div>)}
      </div>}
      {layers && <img src={art("tb-map.png")} alt="" style={{width:"100%",height:read?220:540,objectFit:"contain",alignSelf:"center"}}/>}
      {campaign && <div style={{background:palette.up,borderRadius:deck.radius,display:"grid",placeItems:"center",padding:gap}}>
        <img alt="" src={campaignArt || art("conversation.svg")} referrerPolicy="no-referrer"
          style={{width:"100%",maxHeight:read?120:narrow?100:300,objectFit:"contain"}}/>
      </div>}
      <div style={{...grid(columns),alignContent:"center"}}>
        {items.map(({suffix,title,body:copy,extra},i)=>{
          const Icon=icons[i] ?? Compass;
          const row=layers || narrow && !read;
          return <div key={suffix} style={{...card,display:"grid",alignContent:"start",
            padding:row||many?small:inset,gap:row||many?small:gap,gridTemplateColumns:row?"auto 1fr":"1fr"}}>
            <div style={{display:"flex",alignItems:"center",gap}}>
              <span style={{display:"grid",padding:"var(--ui-space-2)",background:"var(--ui-color-teal-soft)",borderRadius:deck.radius}}>
                <Icon color={accent} size={read?22:deck.section}/>
              </span>
              {extra.length>0 && <strong style={{fontSize:read?deck.section:many||row?deck.title:deck.logo,
                lineHeight:1.26,letterSpacing:"-.03em"}}>{extra.join(" · ")}</strong>}
            </div>
            <div style={{display:"grid",gap:"var(--ui-space-2)"}}>
              <strong style={{fontSize:read?20:row||many?deck.gutter:deck.section,lineHeight:1.26}}>{title}</strong>
              {copy && <span style={{fontSize:row||many?small:body}}>{copy}</span>}
              {evidence.get(suffix)?.quotes.map((q,j)=><UiQuote key={j} platform={q.network} date={q.date}
                source={t("source")} href={poster?undefined:q.url}>{q.text}</UiQuote>)}
            </div>
          </div>;
        })}
      </div>
    </div>;
  }
  const list = ["where_to_act","next_phase","offers_list"].includes(id);
  if (list) return <UiTable label={t(id as "answers" | "where_to_act" | "next_phase" | "offers_list")}
    columns={[{label:t("subject")},{flexible:true,label:t(id as "answers" | "where_to_act" | "next_phase" | "offers_list")}, ...(amounts.length ? [{label:t("figure"),numeric:true}] : [])]}
    rows={items.map(({suffix,title,body,extra}) => ({ key:suffix,cells:[title,body,...(amounts.length ? [extra.join(" · ")] : [])]}))}/>;
  const Icon = id==="three_readings"?Stack:id==="glossary"?BookOpen:id==="journey"?Path:
    id==="before_after"?ArrowRight:CheckCircle;
  const count = id==="glossary"?2:id==="journey"?items.length:Math.min(4,items.length);
  return <div style={{display:"grid", gap:"var(--ui-space-4)", gridTemplateColumns:read ? "1fr" : `repeat(${count},minmax(0,1fr))`, alignContent:"center",height:"100%"}}>
    {items.map(({suffix,title,body:copy,extra}) => {
      const entry = evidence.get(suffix);
      const src = safeAsset(entry?.photos[0], mode === "print" || !!poster);
      return <UiSheet key={suffix}><UiSection><UiStack gap={4}>
        {src && <img src={src} alt={title ?? ""} referrerPolicy="no-referrer" style={{width:"100%",height:read ? 160 : 148,objectFit:"cover"}}/>}
        {extra.length > 0 && <strong style={{fontSize:read ? 32 : deck.logo, lineHeight:1.3,color:palette.up}}>{extra.join(" · ")}</strong>}
        {title && <div style={{display:"flex", alignItems:"baseline",gap:"var(--ui-space-2)",fontSize:read ? 18 : 30,lineHeight:1.25}}>
          <Icon size={read ? 14 : 22} color={palette.up}/><strong>{title}</strong></div>}
        {copy && <p style={{fontSize:body,lineHeight:1.4,margin:0}}>{copy}</p>}
        {entry?.quotes.map((q,j) => <UiQuote key={j} platform={q.network} date={q.date} source={t("source")} href={poster ? undefined : q.url}>{q.text}</UiQuote>)}
      </UiStack></UiSection></UiSheet>;
    })}
  </div>;
}
