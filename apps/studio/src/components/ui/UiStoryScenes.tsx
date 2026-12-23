"use client";

import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, Quotes, Sparkle } from "@phosphor-icons/react/ssr";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import type { ResolvedScene, ResolvedValue } from "../../lib/study-spec/resolved";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { UiChart } from "./UiChart";
import type { StoryMedia } from "../../lib/study-stories/media";
import { UiQuote } from "./UiQuote";

export type { StoryMedia };
export type StoryArt = (name:"v-soft.jpg"|"v-bottom.jpg"|"logo_norm.svg") => string;
const artwork: StoryArt = name => "/study-art/"+name;
type TextScene = Exclude<ResolvedScene, { type: "chart" }>;
const unit = (pixels: number) => pixels / 10.8 + "cqw";
const enter = parseInt(tokens.motion["story-enter"]);
const teal = "var(--ui-color-teal-text)";
const muted = "var(--ui-color-muted)";
const safe = { top: 150, right: 84, bottom: 380, left: 84 };
const typography = (size: number, color?: string): CSSProperties => ({ fontSize: unit(size), color, lineHeight: 1.12 });
const stack: CSSProperties = { display: "grid", gap: unit(30), minWidth: 0 };
const row: CSSProperties = { display: "flex", gap: unit(26), alignItems: "center", flexWrap: "wrap" };
const bubble: CSSProperties = { background: "var(--ui-color-work)", padding: unit(34), borderRadius: "var(--ui-radius-surface)" };
export const sourceText = (s: string) => s
  .replace(/(?:[\p{L}\p{N}.!#$%&'*+\/=?^_`{|}~-]+)?@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*/gu, "")
  .replace(/\s+([.,!?])/g, "$1").trim();

export function readableScene(s: ResolvedScene, base: string, media?: StoryMedia): string {
  switch (s.type) {
    case "cover": return [s.title, s.subtitle].join(" ");
    case "hook": case "takeaway": return s.text;
    case "quote": case "post": return sourceText([s.text, s.translation, s.platform, s.meta].join(" "));
    case "stat": return [s.value.text + s.suffix, s.label, s.context, s.note].join(" ");
    case "base": return [base, s.value.text, ...(media?.networks ?? []).map(row => row.name + " " + row.text), s.note].join(" ");
    case "split": return [s.left.label, s.left.value.text + s.left.suffix, s.right.label, s.right.value.text + s.right.suffix, s.caption, s.note].join(" ");
    case "answers": return [...s.items.map(i => i.label + " " + i.value.text + i.suffix), s.note].join(" ");
    case "tension": return [s.want, s.but, s.value?.text, s.note].join(" ");
    case "empty": return [s.value.text, ...s.bubbles, s.note].join(" ");
    case "bet": return [s.text, s.value.text, s.precedent, s.note].join(" ");
    case "closing": return [s.answer, s.signature, s.contact].join(" ");
    case "chart": return [s.focus, s.spec.title, s.note].join(" ");
  }
}

// The same measured container is used for the phone and the offline document.
export function StoryCanvas({ label, active, children, type, scene, art=artwork, photo }: {
  art?: StoryArt; photo?: string;
  label: string; active: boolean; children: ReactNode; type: ResolvedScene["type"]; scene?: ResolvedScene;
}) {
  const [broken, setBroken] = useState<string>();
  if (photo === broken) photo = undefined;
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active || !body.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const elements = body.current.querySelectorAll<HTMLElement>(":scope > *, [data-rise]");
    const animations = Array.from(elements, (element, index) => element.animate([
      { opacity: 0, transform: "translateY(" + tokens.motion["story-shift"] + ")" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: enter, delay: element.hasAttribute("data-network-index") ? Number(element.dataset.networkIndex)*parseInt(tokens.motion["chart-stagger"]) :
      (element.hasAttribute("data-bubble") ? enter : 0) + index * enter / 9,
      easing: tokens.motion.ease, fill: "backwards" }));
    return () => animations.forEach(a => a.cancel());
  }, [active, type, scene]);
  return <div data-story-canvas={type} role="img" aria-label={label}
    style={{ width: "100%", aspectRatio: "9/16", containerType: "inline-size", position: "relative",
      background: "var(--ui-color-work)", color: "var(--ui-color-ink)", overflow: "hidden" }}>
    <div data-story-background={photo?"photo":"theme"} style={{position:"absolute",inset:0,
      backgroundColor:"var(--ui-color-canvas)",
      backgroundImage:photo && type==="cover"?undefined:"url("+art(type==="cover" || type==="closing" ? "v-bottom.jpg":"v-soft.jpg")+")",
      backgroundSize:"cover",backgroundPosition:"center"}}/>
    {photo && <>
      <img alt="" referrerPolicy="no-referrer" src={photo} onError={() => setBroken(photo)} style={{position:"absolute",top:type==="cover"?0:undefined,bottom:type==="cover"?undefined:0,left:0,width:"100%",
        height:type==="cover"?"52%":"61%",objectFit:"cover",objectPosition:type==="cover"?"right center":"center 35%",
        maskImage:type==="cover"?undefined:tokens.study.fade.replace("90deg", "0deg")}}/>
      {type!=="cover" && <div style={{position:"absolute",inset:0,background:type==="hook" ? "linear-gradient(transparent 70%,var(--ui-color-canvas) 98%)"
        : "linear-gradient(transparent 35%,var(--ui-color-canvas) 72%,transparent 98%)",opacity:.84}}/>}
    </>}
    <style>{`[data-story-canvas] .ui-source-icon{display:inline-flex;flex:none;width:4.3cqw!important;height:4.3cqw!important}
      [data-story-canvas] .ui-source-icon svg{width:100%;height:100%}
      [data-story-canvas] [data-network-bars] svg{display:block}`}</style>
    <div data-story-safe="" ref={body} style={{ position: "absolute", top: unit(safe.top), right: unit(safe.right),
      left: unit(safe.left), bottom: unit(safe.bottom), paddingBlock:unit(18), display: "flex", flexDirection: "column",
      justifyContent: type==="cover" ? "flex-end" : photo && type==="hook" ? "flex-start" : "center", gap: unit(44), overflowWrap: "anywhere", lineHeight: 1.12 }}>
      {children}
    </div>
  </div>;
}

function Figure({ value, active, suffix = "", size = 252, down = false, tone=teal }: {
  tone?:string;
  value: ResolvedValue; active: boolean; suffix?: string; size?: number; down?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const locale = useLocale();
  useEffect(() => {
    const node = ref.current;
    const target = value.value;
    if (!node || !active || target === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Animate the formatted magnitude (percentages and compact notation included).
    const match = value.text.match(/[\d,]+(?:\.\d+)?/);
    if (!match) return;
    const magnitude = Number(match[0].replaceAll(",", ""));
    const decimals = match[0].split(".")[1]?.length ?? 0;
    const fmt = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    const from = down ? magnitude + Math.max(10, magnitude) : 0;
    let frame: number;
    const start = performance.now();
    function tick(now: number) {
      const left = Math.max(0, 1 - (now - start) / enter);
      node!.textContent = left ? value.text.replace(match![0], fmt.format(magnitude + (from - magnitude) * left ** 3)) : value.text;
      if (left) frame = requestAnimationFrame(tick);
    }
    tick(start);
    return () => { cancelAnimationFrame(frame); node.textContent = value.text; };
  }, [value, active, locale, down]);
  const width = value.text.length + suffix.length * 0.6;
  return <strong data-figure="" style={{ ...typography(Math.min(size, (size < 160 ? 620 : 1300) / width), tone),
    fontVariantNumeric: "tabular-nums", lineHeight: 1, display: "block" }}>
    <span ref={ref}>{value.text}</span>{suffix && <small style={{ fontSize: "0.55em" }}>{suffix}</small>}
  </strong>;
}

function NetworkBars({scene,media,active,sealed}:{scene: Extract<TextScene,{type:"base"}>;media?:StoryMedia;active:boolean;sealed:boolean}) {
  const data=media?.networks;
  const step=parseInt(tokens.motion["chart-stagger"]);
  if (!data?.length) return null;
  const maximum=Math.max(...data.map(d=>d.value));
  const height=scene.networks.length*112;
  return <div data-story-networks="" style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 38% 17%",
    alignItems:"stretch",gap:unit(18),height:unit(height)}}>
    <div style={{display:"grid",gridAutoRows:"1fr"}}>
      {data.map(({name},i)=><div key={i} data-rise="" data-network-index={i} style={{...row,gap:unit(16),flexWrap:"nowrap",...typography(name.length>18?30:40)}}>
        <SignalSourceIcon platform={name} size={46}/><span>{name}</span>
      </div>)}
    </div>
      <div data-network-bars="" style={{minWidth:0,minHeight:0,height:"100%"}}>
        {sealed ? <div style={{height:"100%",display:"grid",alignItems:"center",gridAutoRows:"1fr"}}>
          {data.map(d=><div key={d.name} style={{width:d.value/maximum*100+"%",height:unit(34),borderRadius:tokens.plot["bar-radius"],background:teal}}/>)}
        </div> : <UiChart renderer="svg" fill active={active} label={scene.note} plot={{kind:"configured",option:{
          animationDuration:enter,animationDelay:(i:number)=>i*step,
          grid:{left:0,right:0,top:0,bottom:0},xAxis:{type:"value",min:0,max:maximum,show:false},
          yAxis:{type:"category",inverse:true,data:scene.networks,show:false},
          series:[{type:"bar",barWidth:"30%",silent:true,itemStyle:{color:tokens.color.teal,borderRadius:tokens.plot["bar-radius"]},
            data:data.map(d=>d.value)}]}}}/>}
      </div>
      <div style={{display:"grid",gridAutoRows:"1fr",alignItems:"center",textAlign:"right",...typography(38,teal)}}>
        {data.map(d=><strong key={d.name} data-rise="">{d.text}</strong>)}
      </div>
  </div>;
}

function content(s: TextScene, active: boolean, base: string, media: StoryMedia|undefined, art: StoryArt|undefined,
  labels:{precedent:string;openField:string}, shared: boolean) {
  const figure = (value: ResolvedValue, size?: number, suffix?: string) => <Figure {...{ value, size, suffix, active }} />;
  switch (s.type) {
    case "cover": return <div data-story-cover-title="" style={{...stack,color:"var(--ui-color-ink)",background:"var(--ui-color-canvas)",padding:unit(36)}}>
      <strong style={typography(s.title.length > 48 ? 70 : 92)}>{s.title}</strong>
      {s.subtitle && <span style={typography(46)}>{s.subtitle}</span>}
    </div>;
    case "hook": return <strong style={typography(s.text.length > 48 ? 96 : 124)}>{s.text}</strong>;
    case "stat": return <>{figure(s.value, 278, s.suffix)}
      <strong style={typography(68)}>{s.label}</strong>
      {s.context && <span style={typography(46, muted)}>{s.context}</span>}</>;
    case "split": return <>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: unit(38) }}>
        {[s.left, s.right].map((side, i) => <div key={i} data-rise="" style={{ ...stack, alignContent: "start" }}>
          <Figure value={side.value} suffix={side.suffix} size={172} active={active} tone={i?"var(--ui-color-coral-text)":teal}/><span style={typography(48)}>{side.label}</span>
        </div>)}
      </div>{s.caption && <span style={typography(54)}>{s.caption}</span>}</>;
    case "tension": return <>
      <span style={{ ...typography(76, muted), textDecoration: "line-through", textDecorationColor: "var(--ui-color-coral)" }}>{s.want}</span>
      <strong style={typography(76,"var(--ui-color-coral-text)")}>{s.but}</strong>{s.value && figure(s.value, 132)}</>;
    case "quote": case "post": {
      const length = s.text.length + (s.translation?.length ?? 0);
      const size = length > 390 ? 35 : length > 240 ? 44 : length > 150 ? 56 : 70;
      if (media?.capture && s.type==="post") return <div data-story-post="" style={{...stack,...bubble,
        background:"var(--ui-color-canvas)",boxShadow:"var(--ui-shadow-float)"}}>
        <strong style={{...row,...typography(46)}}><SignalSourceIcon platform={s.platform} size={46}/>{sourceText(s.platform)}</strong>
        <img alt={sourceText(s.text)} src={media.capture} referrerPolicy="no-referrer"
          style={{width:"100%",filter:shared?"blur(var(--ui-radius-control))":undefined,maxHeight:unit(s.translation?620:1020),objectFit:"contain"}}/>
        {s.translation && <span style={typography(36,muted)}>{sourceText(s.translation)}</span>}
      </div>;
      return <>
        <Quotes size={unit(98)} color={teal} weight="fill" />
        <div style={{ ...typography(size), ...stack }}>
          <style>{`[data-story-canvas] .ui-quote{display:grid;gap:3cqw;margin:0;padding:4cqw;border:none;border-radius:var(--ui-radius-surface) var(--ui-radius-surface) var(--ui-radius-surface) var(--ui-radius-control);background:var(--ui-color-work);white-space:normal}
          [data-story-canvas] .ui-quote__source{display:flex;align-items:center;gap:1cqw;font-size:3.4cqw;color:var(--ui-color-muted)}
          `}</style>
          <UiQuote source={sourceText(s.platform)} platform={sourceText(s.platform)} date={s.meta && sourceText(s.meta)}>{sourceText(s.text)}</UiQuote>
          {s.translation && <span style={typography(Math.min(size, 44), muted)}>{sourceText(s.translation)}</span>}
        </div>
      </>;
    }
    case "takeaway": return <div style={{ ...stack, ...bubble, background: "var(--ui-color-teal-soft)", padding: unit(58) }}>
      <Sparkle size={unit(86)} weight="fill" color={teal} />
      <strong data-rise="" style={typography(s.text.length > 95 ? 76 : 88)}>{s.text}</strong></div>;
    case "base": return <>
      <span style={typography(62)}>{base}</span>{figure(s.value)}
      <NetworkBars scene={s} media={media} active={active} sealed={!!art}/></>;
    case "answers": return s.items.map((item, i) => <div key={i} style={{ ...stack, gap: unit(12) }}>
      {figure(item.value, 128, item.suffix)}<span style={typography(46)}>{item.label}</span></div>);
    case "empty": return <><Figure value={s.value} active={active} down size={198} />
      {s.bubbles.map((text, i) => <div key={i} data-bubble="" style={{ ...bubble, ...typography(43),
        alignSelf: i % 2 ? "end" : "start", maxWidth: "90%" }}>{text}</div>)}</>;
    case "bet": return <><ArrowUpRight size={unit(90)} color={teal} />
      <strong style={typography(s.text.length>90?56:76)}>{s.text}</strong>{figure(s.value, 182)}
      {(s.precedent || s.open_field) && <div data-story-basis="" style={{...stack,...bubble,...typography(42)}}>
        <strong style={{color:teal}}>{s.open_field ? labels.openField : labels.precedent}</strong>
        {s.precedent && <span>{s.precedent}</span>}
      </div>}</>;
    case "closing": {
      const branded = media?.logo === "noisia";
      const src=branded ? (art ?? artwork)("logo_norm.svg") : media?.logo;
      return <>
        <strong style={typography(s.answer.length>95?65:82)}>{s.answer}</strong>
        <div style={{ ...stack, ...typography(44) }}>{s.signature}
          {s.contact && <span style={typography(38, muted)}>{s.contact}</span>}</div>
        {src && src!=="ninguno" && <img data-story-logo="" src={src} alt={branded?"Noisia":s.signature}
          style={{width:unit(300),height:unit(108),objectFit:"contain"}}/>}
      </>;
    }
  }
}

export const UiStoryScenes = memo(function UiStoryScenes({ scene, active, media, art, shared = false }: {
  shared?: boolean;
  art?: StoryArt;
  scene: TextScene; active: boolean; media?: StoryMedia;
}) {
  const t=useTranslations("StudyStories");
  const base = t("base");
  if (scene.type === "closing") {
    const logo = media?.logo ?? (scene.signature.trim().toLowerCase() === "noisia" ? "noisia" : undefined);
    if (logo === "noisia") {
      scene = { ...scene, signature: t("founders") };
      media = { ...media, logo };
    }
  }
  return <StoryCanvas art={art} photo={media?.cover} scene={scene} active={active} type={scene.type} label={readableScene(scene, base, media)}>
    {content(scene,active,base,media,art,{precedent:t("precedent"),openField:t("openField")},shared)}
    {"note" in scene && scene.note && <span style={{...typography(35, muted),
      ...(media?.cover?{background:"var(--ui-color-canvas)",borderRadius:"var(--ui-radius-control)",padding:unit(16)}:{})}}>{scene.note}</span>}
  </StoryCanvas>;
});
