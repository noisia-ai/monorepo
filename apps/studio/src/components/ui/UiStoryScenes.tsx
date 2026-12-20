"use client";

import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowUpRight, Quotes, Sparkle } from "@phosphor-icons/react/ssr";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import type { ResolvedScene, ResolvedValue } from "../../lib/study-spec/resolved";
import { SignalSourceIcon } from "./SignalSourceIcon";
import { UiQuote } from "./UiQuote";

export type StoryMedia = { logo?: string; cover?: string; capture?: string; public?: boolean };
type TextScene = Exclude<ResolvedScene, { type: "chart" }>;
const unit = (pixels: number) => pixels / 10.8 + "cqw";
const enter = parseInt(tokens.motion["story-enter"]);
const teal = "var(--ui-color-teal-text)";
const muted = "var(--ui-color-muted)";
const safe = { top: 150, right: 84, bottom: 380, left: 84 };
const typography = (size: number, color?: string): CSSProperties => ({ fontSize: unit(size), color, lineHeight: 1.12 });
const stack: CSSProperties = { display: "grid", gap: unit(30), minWidth: 0 };
const row: CSSProperties = { display: "flex", gap: unit(26), alignItems: "center", flexWrap: "wrap" };
const bubble: CSSProperties = { background: "var(--ui-color-work)", padding: unit(34), borderRadius: unit(46) };
export const sourceText = (s: string) => s
  .replace(/(?:[\p{L}\p{N}.!#$%&'*+\/=?^_`{|}~-]+)?@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*/gu, "")
  .replace(/\s+([.,!?])/g, "$1").trim();

export function readableScene(s: ResolvedScene, base: string): string {
  switch (s.type) {
    case "cover": return [s.title, s.subtitle].join(" ");
    case "hook": case "takeaway": return s.text;
    case "quote": case "post": return sourceText([s.text, s.translation, s.platform, s.meta].join(" "));
    case "stat": return [s.value.text + s.suffix, s.label, s.context, s.note].join(" ");
    case "base": return [base, s.value.text, ...s.networks, s.note].join(" ");
    case "split": return [s.left.label, s.left.value.text + s.left.suffix, s.right.label, s.right.value.text + s.right.suffix, s.caption, s.note].join(" ");
    case "answers": return [...s.items.map(i => i.label + " " + i.value.text + i.suffix), s.note].join(" ");
    case "tension": return [s.want, s.but, s.value?.text, s.note].join(" ");
    case "empty": return [s.value.text, ...s.bubbles, s.note].join(" ");
    case "bet": return [s.text, s.value.text, s.note].join(" ");
    case "closing": return [s.answer, s.signature, s.contact].join(" ");
    case "chart": return [s.focus, s.spec.title, s.note].join(" ");
  }
}

// The same measured container is used for the phone and the offline document.
export function StoryCanvas({ label, active, children, type, scene }: {
  label: string; active: boolean; children: ReactNode; type: ResolvedScene["type"]; scene?: ResolvedScene;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active || !body.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const elements = body.current.querySelectorAll<HTMLElement>(":scope > *, [data-rise]");
    const animations = Array.from(elements, (element, index) => element.animate([
      { opacity: 0, transform: "translateY(" + tokens.motion["story-shift"] + ")" },
      { opacity: 1, transform: "translateY(0)" },
    ], { duration: enter, delay: (element.hasAttribute("data-bubble") ? enter : 0) + index * enter / 9,
      easing: tokens.motion.ease, fill: "backwards" }));
    return () => animations.forEach(a => a.cancel());
  }, [active, type, scene]);
  return <div data-story-canvas={type} role="img" aria-label={label}
    style={{ width: "100%", aspectRatio: "9/16", containerType: "inline-size", position: "relative",
      background: "var(--ui-color-canvas)", color: "var(--ui-color-ink)", overflow: "hidden" }}>
    <style>{`[data-story-canvas] .ui-source-icon{display:inline-flex;flex:none;width:4.3cqw!important;height:4.3cqw!important}
      [data-story-canvas] .ui-source-icon svg{width:100%;height:100%}`}</style>
    <div data-story-safe="" ref={body} style={{ position: "absolute", top: unit(safe.top), right: unit(safe.right),
      left: unit(safe.left), bottom: unit(safe.bottom), display: "flex", flexDirection: "column",
      justifyContent: "center", gap: unit(44), overflowWrap: "anywhere", lineHeight: 1.12 }}>
      {children}
    </div>
  </div>;
}

function Figure({ value, active, suffix = "", size = 252, down = false }: {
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
  return <strong data-figure="" style={{ ...typography(Math.min(size, (size < 160 ? 620 : 1300) / width), teal),
    fontVariantNumeric: "tabular-nums", lineHeight: 1, display: "block" }}>
    <span ref={ref}>{value.text}</span>{suffix && <small style={{ fontSize: "0.55em" }}>{suffix}</small>}
  </strong>;
}

function content(s: TextScene, active: boolean, base: string, media?: StoryMedia) {
  const figure = (value: ResolvedValue, size?: number, suffix?: string) => <Figure {...{ value, size, suffix, active }} />;
  switch (s.type) {
    case "cover": return <>
      {media?.cover && <img alt="" src={media.cover} style={{ width: "100%", height: unit(450), objectFit: "cover", borderRadius: unit(48) }} />}
      <strong style={typography(s.title.length > 48 ? 80 : 118)}>{s.title}</strong>
      {s.subtitle && <span style={typography(48, muted)}>{s.subtitle}</span>}
    </>;
    case "hook": return <strong style={typography(s.text.length > 48 ? 96 : 124)}>{s.text}</strong>;
    case "stat": return <>{figure(s.value, 278, s.suffix)}
      <strong style={typography(68)}>{s.label}</strong>
      {s.context && <span style={typography(46, muted)}>{s.context}</span>}</>;
    case "split": return <>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: unit(38) }}>
        {[s.left, s.right].map((side, i) => <div key={i} data-rise="" style={{ ...stack, alignContent: "start" }}>
          {figure(side.value, 152, side.suffix)}<span style={typography(48)}>{side.label}</span>
        </div>)}
      </div>{s.caption && <span style={typography(54)}>{s.caption}</span>}</>;
    case "tension": return <>
      <span style={{ ...typography(76, muted), textDecoration: "line-through", textDecorationColor: "var(--ui-color-coral)" }}>{s.want}</span>
      <strong style={typography(76)}>{s.but}</strong>{s.value && figure(s.value, 132)}</>;
    case "quote": case "post": {
      const length = s.text.length + (s.translation?.length ?? 0);
      const size = length > 390 ? 35 : length > 240 ? 44 : length > 150 ? 56 : 70;
      return <>
        {media?.capture && s.type === "post" ? <img src={media.capture} alt="" style={{ height: unit(200),
          objectFit: "cover", filter: media.public ? "blur(12px)" : undefined }} /> : <Quotes size={unit(98)} color={teal} weight="fill" />}
        <div style={{ ...typography(size), ...stack }}>
          <style>{`[data-story-canvas] .ui-quote{display:grid;gap:3cqw;margin:0;padding:4cqw;border:none;border-radius:5cqw 5cqw 5cqw 1cqw;background:var(--ui-color-work);white-space:normal}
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
      <div style={{ ...row, ...typography(40) }}>{s.networks.map((name, i) =>
        <span key={i} data-rise="" style={{ ...row, flexWrap: "nowrap", maxWidth: "100%" }}>
          <SignalSourceIcon platform={name} size={46} /><span>{name}</span>
        </span>)}</div></>;
    case "answers": return s.items.map((item, i) => <div key={i} style={{ ...stack, gap: unit(12) }}>
      {figure(item.value, 128, item.suffix)}<span style={typography(46)}>{item.label}</span></div>);
    case "empty": return <><Figure value={s.value} active={active} down size={198} />
      {s.bubbles.map((text, i) => <div key={i} data-bubble="" style={{ ...bubble, ...typography(43),
        alignSelf: i % 2 ? "end" : "start", maxWidth: "90%" }}>{text}</div>)}</>;
    case "bet": return <><ArrowUpRight size={unit(100)} color={teal} />
      <strong style={typography(76)}>{s.text}</strong>{figure(s.value, 190)}</>;
    case "closing": return <>
      <strong style={typography(74)}>{s.answer}</strong>
      {media?.logo && <img src={media.logo} alt="" style={{ width: unit(280), height: unit(120), objectFit: "contain" }} />}
      <div style={{ ...stack, ...typography(48) }}>{s.signature}
        {s.contact && <span style={typography(38, muted)}>{s.contact}</span>}</div></>;
  }
}

export const UiStoryScenes = memo(function UiStoryScenes({ scene, active, media }: {
  scene: TextScene; active: boolean; media?: StoryMedia;
}) {
  const base = useTranslations("StudyStories")("base");
  return <StoryCanvas scene={scene} active={active} type={scene.type} label={readableScene(scene, base)}>
    {content(scene, active, base, media)}
    {"note" in scene && scene.note && <span style={typography(35, muted)}>{scene.note}</span>}
  </StoryCanvas>;
});
