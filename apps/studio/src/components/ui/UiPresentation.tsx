"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { UiButton } from "./UiButton";
import { UiChipRow } from "./UiTag";
import { UiNotice } from "./UiFeedback";

/** Only a page index and navigation actions cross the opaque frame. */
export function UiPresentation({
  src,
  srcDoc,
  title,
  count,
  index,
  onPage,
  words,
  share,
  personal,
}: {
  src?: string;
  srcDoc?: string;
  title: string;
  count: number;
  index: number;
  onPage: (index: number) => void;
  words: { previous: string; next: string; position: string; error: string };
  share?: () => void;
  personal?: boolean;
}) {
  const t = useTranslations("StudyExample");
  const shell = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const position = useRef({ page: index, grid: false });
  const [state, set] = useState<"waiting" | "ready" | "failed">("waiting");
  const [grid, toggle] = useState(false);
  const [full, expand] = useState(false);
  const [notice, say] = useState<"copied" | "error" | null>(null);

  function go(page: number, thumbnails = false) {
    if (!shell.current) return;
    position.current = { page, grid: thumbnails };
    const css = getComputedStyle(shell.current);
    const gap = parseFloat(css.rowGap);
    frame.current?.contentWindow?.postMessage(
      { page, grid: thumbnails, gap, surface: css.backgroundColor, focus: css.color },
      "*",
    );
    toggle(thumbnails);
  }
  async function leave() {
    if (document.fullscreenElement === shell.current) await document.exitFullscreen().catch(() => {});
    expand(false);
  }
  async function fullscreen() {
    if (full) return leave();
    expand(true);
    // Keep the viewport-sized reader on devices without element fullscreen.
    await shell.current?.requestFullscreen?.().catch(() => {});
  }
  async function send() {
    if (full) await leave();
    if (share) {
      requestAnimationFrame(() => share());
      return;
    }
    try {
      const { origin, pathname, hash } = window.location;
      if (!/^#[\w-]{43}$/u.test(hash)) throw Error("missing_grant");
      await navigator.clipboard.writeText(origin + pathname + hash);
      say("copied");
    } catch {
      say("error");
    }
  }
  useEffect(() => {
    const timer = setTimeout(() => set("failed"), 15000);
    function receive(event: MessageEvent) {
      const page = event.data?.page;
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== "null" ||
        !Number.isInteger(page) ||
        page < 0 ||
        page >= count
      )
        return;
      clearTimeout(timer);
      set("ready");
      onPage(page);
      position.current.page = page;
      if (event.data.selected === true) {
        position.current.grid = false;
        toggle(false);
      }
      if (event.data.escape === true) void leave();
    }
    function changed() {
      if (!document.fullscreenElement) expand(false);
    }
    document.addEventListener("fullscreenchange", changed);
    window.addEventListener("message", receive);
    go(position.current.page, position.current.grid);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      document.removeEventListener("fullscreenchange", changed);
    };
  }, [count, onPage]);
  return (
    <div
      ref={shell}
      className="ui-presentation"
      data-full={full}
      role="region"
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key === "Escape") void leave();
        if (!["ArrowRight", "ArrowLeft", "Home", "End", "PageDown", "PageUp"].includes(event.key)) return;
        event.preventDefault();
        go(
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? count - 1
              : Math.max(
                  0,
                  Math.min(count - 1, index + (["ArrowRight", "PageDown"].includes(event.key) ? 1 : -1)),
                ),
        );
      }}
    >
      <div className="ui-presentation__bar">
        <UiChipRow>
          <UiButton disabled={state !== "ready" || index === 0} onClick={() => go(index - 1)}>
            {words.previous}
          </UiButton>
          <span aria-live="polite">{words.position}</span>
          <UiButton disabled={state !== "ready" || index === count - 1} onClick={() => go(index + 1)}>
            {words.next}
          </UiButton>
        </UiChipRow>
        <UiChipRow>
          <UiButton
            variant="quiet"
            disabled={state !== "ready"}
            expanded={grid}
            onClick={() => go(index, !grid)}
          >
            {t(grid ? "slides" : "thumbs")}
          </UiButton>
          <UiButton variant="quiet" onClick={() => void fullscreen()}>
            {t(full ? "exitFull" : "fullscreen")}
          </UiButton>
          {(share || personal) && (
            <UiButton variant="primary" onClick={() => void send()}>
              {t("shareView")}
            </UiButton>
          )}
        </UiChipRow>
      </div>
      {notice && (
        <UiNotice tone={notice === "copied" ? "success" : "error"}>
          {notice === "copied" ? t("copied") + " " + t("personalLink") : words.error}
        </UiNotice>
      )}
      {state === "failed" ? <UiNotice tone="error">{words.error}</UiNotice> : null}
      <iframe
        ref={frame}
        title={title}
        src={src}
        srcDoc={srcDoc}
        sandbox={srcDoc ? "allow-scripts allow-popups allow-popups-to-escape-sandbox" : "allow-scripts"}
        referrerPolicy="no-referrer"
        // The frame can acknowledge navigation before its load event arrives.
        onLoad={() => go(position.current.page, position.current.grid)}
      />
    </div>
  );
}

// Native controls keep AirPlay, touch scrubbing and keyboard navigation.
// Captions are composed into the vertical master.
export function UiStudyVideo({src,label}:{src:string;label:string}){
  const media=useRef<HTMLVideoElement>(null);
  useEffect(()=>{
    const el=media.current;
    if(el)el.src=src;
    return ()=>{el?.pause();el?.removeAttribute("src");el?.load();};
  },[src]);
  return <video ref={media} width="320" height="569" aria-label={label} controls playsInline preload="metadata"/>;
}
