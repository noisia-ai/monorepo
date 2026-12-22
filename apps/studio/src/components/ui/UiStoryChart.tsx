"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { ResolvedScene } from "../../lib/study-spec/resolved";
import type { ResolvedTheme } from "../../lib/study-spec/theme";
import { UiStudyChart } from "./UiStudyChart";
import { StoryCanvas, type StoryArt } from "./UiStoryScenes";
import { UiSkeleton } from "./UiEmpty";

type ChartScene = Extract<ResolvedScene, { type: "chart" }>;
const layer: CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%" };

// Only display the server's SVG as an image. Never insert its markup into the document.
export function posterSource(svg?: string) {
  if (!svg || !/^\s*<svg\b/i.test(svg) || !/<\/svg>\s*$/i.test(svg) ||
    /<(?:script|foreignObject|image|a)\b|\son\w+\s*=|(?:href|src)\s*=\s*["'](?!#)|url\(\s*[^#]/iu.test(svg)) return;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

export function UiStoryChart({ scene, active, onDrill, theme, art }: {
  art?:StoryArt;
  scene: ChartScene; active: boolean; onDrill?: (token: string) => void; theme?: ResolvedTheme;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [aligned, setAligned] = useState(false);
  // Selection changes halfway through a snap. Keep the poster until the selected
  // slot arrives so initializing the engine does not block the rest of the scroll.
  useEffect(() => {
    if (!active) { setAligned(false); return; }
    const slot = host.current?.closest("article[data-slot]");
    const scroller = slot?.parentElement;
    if (!slot || !scroller) { setAligned(true); return; }
    const arrived = () => {
      if (Math.abs(slot.getBoundingClientRect().top - scroller.getBoundingClientRect().top) > 1) return;
      scroller.removeEventListener("scroll", arrived);
      setAligned(true);
    };
    scroller.addEventListener("scroll", arrived, { passive: true });
    arrived();
    return () => scroller.removeEventListener("scroll", arrived);
  }, [active]);
  const live = active && aligned;
  const explicit = useRef(false);
  const [painted, setPainted] = useState<ChartScene>();
  const drill = useCallback((token: string) => {
    // UiChart also announces point clicks. The first tap reads the value. Only the
    // tooltip action requests mentions, including when activated from a keyboard.
    if (explicit.current) onDrill?.(token);
  }, [onDrill]);
  const ready = live && painted === scene;
  const src = !ready && posterSource(scene.poster);
  useEffect(() => {
    const node = host.current;
    if (!live || !node) { setPainted(undefined); return; }
    // The chart engine is lazy. A shell (or an empty SVG) is not a painted chart.
    const observer = new MutationObserver(check);
    function check() {
      if (["table", "kpi"].includes(scene.spec.type) ||
        node!.querySelector('[data-plot-ready="true"], [data-plot] svg path[d], [data-plot] svg text')) {
        observer.disconnect();
        setPainted(scene);
      }
    }
    observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ["d", "data-plot-ready"] });
    check();
    return () => observer.disconnect();
  }, [scene, live]);

  return <StoryCanvas art={art} type="chart" active={false} label={[scene.focus, scene.spec.title, scene.note].join(" ")}>
    <strong style={{ fontSize: scene.focus.length > 60 ? "5cqw" : "6.1cqw", lineHeight: 1.12 }}>{scene.focus}</strong>
    <div ref={host} data-interactive="" data-story-plot="" style={{ position: "relative", height: "79cqw", flex: "none" }}>
      {!ready && (src ? <img style={layer} src={src} alt="" /> :
        <div style={layer}><UiSkeleton lines={7} /></div>)}
      {live && <div style={layer} onClickCapture={event => {
        explicit.current = !!(event.target as Element).closest("button, tr");
      }} onClick={() => { explicit.current = false; }}>
        <UiStudyChart chart={scene.spec} surface="story" active={active} onDrill={onDrill ? drill : undefined} theme={theme} />
      </div>}
    </div>
    <span style={{ color: "var(--ui-color-muted)", fontSize: "3.25cqw", lineHeight: 1.12 }}>{scene.note}</span>
  </StoryCanvas>;
}
