"use client";

import { memo, useCallback, useEffect, useMemo, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, BookOpen, List, Play } from "@phosphor-icons/react/ssr";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { useStoryFeed, type StoryNavigation } from "../../lib/study-stories/feed";
import { UiStoryChart } from "./UiStoryChart";
import type { ResolvedTheme } from "../../lib/study-spec/theme";
import type { ResolvedQuote, ResolvedScene, ResolvedStories } from "../../lib/study-spec/resolved";
import { UiButton, UiLinkButton, UiIconButton } from "./UiButton";
import { UiMetric } from "./UiMetric";
import { UiSheet, UiStack, UiSection } from "./UiSheet";
import { UiPanel } from "./UiIndex";
import { UiQuote } from "./UiQuote";
import { UiStoryScenes, readableScene, sourceText, type StoryMedia } from "./UiStoryScenes";

type Props = {
  conversation?: React.ReactNode;
  resolved: ResolvedStories;
  studyHref: string;
  storiesHref: string;
  initialStory?: number;
  role: "client" | "team";
  shared?: boolean;
  media?: Record<string, StoryMedia>;
  theme?: ResolvedTheme;
  onDrill?: (token: string) => Promise<ResolvedQuote[]> | ResolvedQuote[];
  onStudy?: (index:number, slide?:string)=>void;
  preview?: boolean;
};
type Sheet = "index" | "evidence" | "ask";
type Story = ResolvedStories["stories"][number];
// Inactive text slots have no hooks, animations or interactive content.
function textPoster(text: string) {
  const lines: string[] = [];
  for (const word of text.match(/\S{1,18}/gu) ?? []) {
    const previous = lines.at(-1);
    if (previous && previous.length + word.length < 18) lines[lines.length - 1] += " " + word;
    else lines.push(word);
  }
  const size = Math.min(96, 1480 / Math.max(1, lines.length));
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920">' +
    lines.map((line, i) => '<text x="84" y="' + (845 + (i + .75 - lines.length / 2) * size) + '" fill="' +
      tokens.color.ink + '" font-family="Product Sans,sans-serif" font-weight="700" font-size="' + size * .8 + '">' +
      line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "</text>").join("") + "</svg>";
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const exitMs = parseInt(tokens.motion["story-exit"]);

const Stage = memo(function Stage({ scene, active, reduced, media, theme, drill, shared }: {
  shared: boolean;
  theme?: ResolvedTheme; drill?: (token: string) => void;
  scene: ResolvedScene; active: boolean; reduced: boolean; media?: StoryMedia;
}) {
  const t = useTranslations("StudyStories");
  // Only the sliding window is mounted. Warm its adjacent covers without
  // starting another player or exposing the photograph in the still.
  useEffect(() => {
    if (active || !media?.cover) return;
    const photo = new Image();
    photo.referrerPolicy = "no-referrer";
    photo.src = media.cover;
  }, [active, media?.cover]);
  const last = useRef({scene,media});
  const [leaving, exit] = useState<typeof last.current>();
  useEffect(() => {
    if (last.current.scene!==scene && active && !reduced) exit(last.current);
    last.current={scene,media};
  }, [scene, media, active, reduced]);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => exit(undefined), exitMs);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  function draw(item: ResolvedScene, play: boolean, live = false, images?:StoryMedia) {
    if (item.type === "chart") return <UiStoryChart key={item.from_slide} scene={item} active={live} onDrill={drill} theme={theme} />;
    return <UiStoryScenes scene={item} active={play} media={images} shared={shared} />;
  }
  if (!active && scene.type !== "chart") return <div className="ui-story-stage">
    <img alt="" data-story-still="" style={{ width: "100%", aspectRatio: "9/16" }} src={textPoster(readableScene(scene, t("base"), media))} />
  </div>;
  return <div className="ui-story-stage">
    {draw(scene, active && !reduced, active, media)}
    {leaving && active && !reduced && <div className="ui-story-leaving" aria-hidden>{draw(leaving.scene, false, false, leaving.media)}</div>}
  </div>;
});

function Evidence({ story, scene, base, studyHref, shared, mentions, onSlide }: {
  onSlide?:()=>void;
  mentions?: ResolvedQuote[] | "loading" | "error";
  story: Story; scene: ResolvedScene; base?: Extract<ResolvedScene, { type: "base" }>;
  studyHref: string; shared: boolean;
}) {
  const t = useTranslations("StudyStories");
  const notes = new Set(story.scenes.flatMap(s => "note" in s && s.note && s.type !== "base" ? [s.note] : []));
  return <UiSheet><UiSection><UiStack>
    {mentions && <UiSection title={t("mentions")}>
      {typeof mentions === "string" ? <span role="status">{t(mentions)}</span> : mentions.length ?
        mentions.map((m, i) => <UiQuote key={i} source={sourceText(m.network)} platform={sourceText(m.network)}
          date={m.date} href={shared ? undefined : m.url}>{sourceText(m.text)}</UiQuote>) : t("empty")}
    </UiSection>}
    {story.scenes.map((s, i) => (s.type === "quote" || s.type === "post") &&
      !(Array.isArray(mentions) && mentions.some(m => m.text === s.text && m.network === s.platform)) &&
      <UiQuote key={i} source={sourceText(s.platform)} platform={sourceText(s.platform)} date={s.meta && sourceText(s.meta)}
        href={!shared && s.type === "post" ? s.url : undefined}>{sourceText(s.text)}</UiQuote>)}
    {base && <UiMetric label={t("base")} headline={base.value.text} footer={base.note} />}
    {Array.from(notes, note => <span key={note}>{note}</span>)}
    {onSlide ? <UiButton onClick={onSlide} iconAfter="arrow-right">{t("slide")}</UiButton> :
      <UiLinkButton href={studyHref + "#" + scene.from_slide} iconAfter="arrow-right">{t("slide")}</UiLinkButton>}
  </UiStack></UiSection></UiSheet>;
}

const styles = `
.ui-story-player{position:fixed;inset:0;z-index:1000;background:var(--ui-color-work);height:100dvh;isolation:isolate}
.ui-story-player[data-preview=true]{position:relative;z-index:auto;width:min(100%,var(--ui-layout-sample));height:auto;aspect-ratio:9/16}
.ui-story-scroll{height:100%;overflow-y:auto;overscroll-behavior-y:contain;scroll-snap-type:y mandatory;scrollbar-width:none;overflow-anchor:none}
.ui-story-scroll::-webkit-scrollbar{display:none}
.ui-story-slot{height:100%;display:grid;place-items:center;scroll-snap-align:start;scroll-snap-stop:always;background:var(--ui-color-work);width:min(100%,56.25dvh);margin:auto;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
/* Only the current and adjacent slots are mounted. Keep their backgrounds
   composited during a swipe, separate from the live chart and fixed controls. */
.ui-story-stage{position:relative;min-width:0;min-height:0;width:100%;height:100%;contain:layout paint;will-change:transform}
.ui-story-stage [data-story-canvas]{height:100%;aspect-ratio:auto!important}
.ui-story-stage [data-story-still]{height:100%;object-fit:contain;background:var(--ui-color-work) url("/study-art/v-soft.jpg") center/cover}
.ui-story-leaving{position:absolute;inset:0;pointer-events:none;animation:ui-story-out var(--ui-motion-story-exit) var(--ui-motion-ease) forwards}
@keyframes ui-story-out{to{opacity:0}}
.ui-story-bar,.ui-story-controls{position:absolute;left:50%;transform:translateX(-50%);width:min(100%,56.25dvh);box-sizing:border-box;display:grid;gap:var(--ui-space-2);padding:var(--ui-space-3);pointer-events:none}
.ui-story-bar{top:env(safe-area-inset-top,0px);background:linear-gradient(var(--ui-color-canvas),transparent)}
.ui-story-controls>strong{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.ui-story-controls{background:linear-gradient(transparent,var(--ui-color-canvas));bottom:env(safe-area-inset-bottom,0px);padding-bottom:var(--ui-space-4)}
.ui-story-player :is(button,a){pointer-events:auto}
.ui-story-row{display:flex;align-items:center;justify-content:space-between;gap:var(--ui-space-1)}
.ui-story-meter{height:var(--ui-layout-indicator);flex:1;background:var(--ui-color-fill);border-radius:var(--ui-radius-pill);overflow:hidden}
.ui-story-meter>div{height:100%;background:var(--ui-color-teal);transform-origin:left}
.ui-story-player .ui-panel[open]{position:fixed;inset:auto 0 0;margin:auto;max-width:var(--ui-layout-detail);z-index:1;background:var(--ui-color-canvas)}
.ui-story-player[data-preview=true] .ui-story-scroll{overflow:hidden}
.ui-story-player[data-preview=true] .ui-story-slot{height:auto}
.ui-story-player[data-preview=true] .ui-story-stage{width:100%}
`;

/** The server passes the published projection only. No study, actor or mention lookup happens here. */
export function UiStoryPlayer({ conversation, resolved, initialStory = 0, studyHref, storiesHref, shared = false, preview, media:assets = {}, theme, onDrill, onStudy }: Props) {
  const { stories } = resolved;
  const t = useTranslations("StudyStories");
  const [sheet, open] = useState<Sheet>();
  const [mentions, setMentions] = useState<ResolvedQuote[] | "loading" | "error">();
  const request = useRef(0);
  const close = useCallback(() => {
    request.current++;
    setMentions(undefined);
    open(undefined);
  }, []);
  const drill = useCallback(async (token: string) => {
    if (!onDrill) return;
    const id = ++request.current;
    open("evidence");
    setMentions("loading");
    try {
      const result = await onDrill(token);
      if (id === request.current) setMentions(result);
    } catch {
      if (id === request.current) setMentions("error");
    }
  }, [onDrill]);
  const durations = useMemo(() => stories.map(story => story.scenes.map(s => parseInt(tokens.scene[s.type]))), [stories]);
  const onActiveChange = useCallback((i: number, source: StoryNavigation) => {
    if (preview) return;
    const url = storiesHref + "/" + (i + 1) + location.search + (shared ? location.hash : "");
    if (!onStudy && source === "index") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, [storiesHref, preview, shared, onStudy]);
  const meter = useRef<HTMLDivElement>(null);
  const paint = useCallback((progress: number) => {
    if (meter.current) meter.current.style.transform = "scaleX(" + progress + ")";
  }, []);
  const feed = useStoryFeed({ durations, initialStory, onActiveChange, onProgress: paint, sheet: !!sheet,
    holdMs: parseInt(tokens.motion["story-hold"]), preview });
  const { active, scene, paused, reduced, go } = feed;
  const story = stories[active]!;
  const current = story.scenes[scene]!;
  const last = active === stories.length - 1 && scene === story.scenes.length - 1;
  const base = stories[0]!.scenes.find(s => s.type === "base");
  useEffect(() => {
    if (preview) return;
    const restore = () => {
      if (!location.pathname.startsWith(storiesHref + "/") && location.pathname !== storiesHref) return;
      close();
      go(Number(location.pathname.slice(storiesHref.length + 1) || 1) - 1, "restore");
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [go, storiesHref, preview, close]);

  const overlay = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (preview || !overlay.current) return;
    const root = overlay.current;
    const trigger = document.activeElement;
    root.focus({ preventScroll: true });
    const trap = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const scope = root.querySelector("dialog[open]") ?? root;
      const targets = Array.from(scope.querySelectorAll<HTMLElement>("button:enabled,textarea:enabled,input:enabled,a[href],[tabindex='0']"))
        .filter(el => el.getClientRects().length && !el.closest("[inert],[aria-hidden=true]"));
      const first = targets[0], last = targets.at(-1);
      if (!first || !last) return;
      if (document.activeElement === (event.shiftKey ? first : last) || !targets.includes(document.activeElement as HTMLElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [preview]);

  return <div ref={overlay} tabIndex={preview ? undefined : -1} role={preview ? undefined : "dialog"}
    aria-modal={!preview || undefined} aria-label={preview ? undefined : t("index")} className="ui-story-player ui-scope" data-preview={!!preview} data-active={active} data-scene={scene}
    data-paused={paused} data-reduced={reduced}>
    <style>{styles}</style>
    <div className="ui-story-scroll" role="feed" aria-label={t("index")} ref={feed.scroller}
      inert={!!sheet || preview} {...(preview ? {} : feed.gestures)}>
      {stories.map((item, index) => {
        const which = index === active ? current : item.scenes[0]!;
        if (preview && index !== active) return null;
        return <article key={item.id} className="ui-story-slot" data-slot={index}
          aria-hidden={index !== active} aria-label={item.title} aria-posinset={index + 1} aria-setsize={stories.length}>
          {feed.window.includes(index) && <Stage shared={shared} scene={which} active={index === active} reduced={reduced}
            media={assets[item.id+"/"+(index===active?scene:0)] ?? assets[which.from_slide]} theme={theme} drill={onDrill ? drill : undefined} />}
        </article>;
      })}
    </div>
    {!preview && <>
      <div className="ui-story-bar" inert={!!sheet}>
        <div className="ui-story-row" role="progressbar" aria-label={story.title} aria-valuemin={0}
          aria-valuemax={story.scenes.length} aria-valuenow={feed.completed}>
          {story.scenes.map((_, i) => <div className="ui-story-meter" key={i}>
            <div ref={i === scene ? meter : undefined} style={{ transform: i < scene || (reduced && i === scene) ? "scaleX(1)" : "scaleX(0)" }} />
          </div>)}
        </div>
        <div className="ui-story-row">
          {onStudy ? <UiButton variant="quiet" onClick={()=>onStudy(active)}><ArrowLeft />{t("full")}</UiButton> :
            <UiLinkButton variant="quiet" href={studyHref}><ArrowLeft />{t("back")}</UiLinkButton>}
          {conversation && <UiButton variant="quiet" onClick={() => open("ask")}>{t("ask")}</UiButton>}
          <UiButton variant="quiet" onClick={() => open("index")}><List />{t("position", { n: active + 1, total: stories.length })}</UiButton>
        </div>
      </div>
      <div className="ui-story-controls" inert={!!sheet}>
        <strong>{story.title}</strong>
        <div className="ui-story-row">
          <span style={{ transform: "rotate(180deg)" }}><UiIconButton icon="arrow-right" label={t("previous")}
            disabled={!scene} onClick={() => feed.moveScene(-1)} /></span>
          {paused && !reduced ? <UiButton variant="quiet" onClick={feed.toggle}><Play />{t("play")}</UiButton>
            : !reduced && <UiIconButton icon="paused" label={t("pause")} onClick={feed.toggle} />}
          <UiButton onClick={() => open("evidence")}><BookOpen />{t("evidence")}</UiButton>
          <UiIconButton icon="arrow-right" label={t("next")} disabled={last} onClick={() => feed.moveScene(1)} />
        </div>
        {last && <div className="ui-story-row">
          {!onStudy && <UiLinkButton variant="primary" href={studyHref}>{t("full")}</UiLinkButton>}
          <UiButton onClick={() => go(0, "restart")}>{t("restart")}</UiButton>
        </div>}
      </div>
      {sheet && <UiPanel title={t(sheet)} onClose={close}>
        {sheet === "ask" ? conversation : sheet === "index" ? <UiSheet>{stories.map((s, i) =>
          <UiSection key={s.id}><UiButton variant={active === i ? "primary" : "quiet"} block
            onClick={() => { close(); go(i, "index"); }}>{i + 1}. {s.title}{i === active && " · " + t("here")}</UiButton></UiSection>)}</UiSheet>
          : <Evidence {...{ story, scene: current, base, studyHref, shared, mentions }} onSlide={onStudy?()=>onStudy(active,current.from_slide):undefined} />}
      </UiPanel>}
    </>}
  </div>;
}

// The gallery has no network client. Its opaque tokens address only the supplied synthetic rows.
export function StoryExample({ groups, ...props }: Omit<Props, "onDrill"> & { groups: Record<string, ResolvedQuote[]> }) {
  return <UiStoryPlayer {...props} onDrill={token => groups[token] ?? []} />;
}
