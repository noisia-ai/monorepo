"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";

export function storyIndex(top: number, height: number, count: number) {
  return Math.max(0, Math.min(count - 1, height > 0 ? Math.round(top / height) : 0));
}

export function storyWindow(active: number, count: number) {
  return [active - 1, active, active + 1].filter(i => i >= 0 && i < count);
}

export function keyAction(key: string, control: boolean, sheet: boolean) {
  if (control || sheet) return;
  if (["ArrowDown", "PageDown", "j"].includes(key)) return 1;
  if (["ArrowUp", "PageUp", "k"].includes(key)) return -1;
  if (key === "ArrowRight") return "next";
  if (key === "ArrowLeft") return "previous";
  if (key === " ") return "pause";
}

type Position = { scene: number; progress: number };
const start = { scene: 0, progress: 0 };
export function advance(position: Position, durations: readonly number[], delta: number, paused: boolean) {
  if (paused || position.progress === 1) return position;
  const { scene, progress } = position;
  const next = progress + delta / durations[scene]!;
  if (next >= 1 && scene + 1 < durations.length) return { scene: scene + 1, progress: 0 };
  return { scene, progress: Math.min(1, next) };
}

const controls = "button, a, input, textarea, select, [contenteditable], [role=button], [data-interactive]";
export type StoryNavigation = "step" | "restart" | "index";
type Navigation = StoryNavigation | "restore";
type Options = {
  durations: readonly (readonly number[])[];
  initialStory: number;
  onActiveChange?: (index: number, source: StoryNavigation) => void;
  onProgress?: (value: number) => void;
  sheet: boolean;
  holdMs: number;
  preview?: boolean;
};

/** The caller owns URLs and duration tokens. Every slot stays one viewport tall. */
export function useStoryFeed({ durations, initialStory, onActiveChange, onProgress, sheet, holdMs, preview }: Options) {
  const count = durations.length;
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(() => storyIndex(initialStory, 1, count));
  const current = useRef(active);
  const [completed, setCompleted] = useState(0);
  const position = useRef(start);
  const [hidden, setHidden] = useState(false);
  const [manual, setManual] = useState(false);
  const [held, setHeld] = useState(false);
  const [reduced, setReduced] = useState(true);
  const paused = hidden || manual || held || sheet || reduced;
  const timings = durations[active]!;
  const scene = Math.min(completed, timings.length - 1);
  const callback = useRef(onActiveChange);
  useLayoutEffect(() => { callback.current = onActiveChange; }, [onActiveChange]);

  useEffect(() => {
    if (preview) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    const visibility = () => setHidden(document.hidden);
    const hide = () => setHidden(true);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", visibility);
    update();
    query.addEventListener("change", update);
    return () => {
      query.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", visibility);
    };
  }, [preview]);

  const select = useCallback((index: number, source: Navigation = "step") => {
    if (index === current.current) return;
    current.current = index;
    setActive(index);
    position.current = start;
    setCompleted(0);
    setManual(false);
    setHeld(false);
    if (source !== "restore") callback.current?.(index, source);
  }, []);

  // History and index jumps must not add intervening stories to the back stack.
  const go = useCallback((index: number, mode: Navigation) => {
    const node = scroller.current;
    if (!node) return;
    const target = storyIndex(index, 1, count);
    if (mode !== "step" || reduced) select(target, mode);
    node.scrollTo({ top: node.clientHeight * target, behavior: mode === "step" && !reduced ? "smooth" : "auto" });
  }, [count, reduced, select]);

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || preview) return;
    let height = node.clientHeight;
    node.scrollTop = current.current * height;
    let resizing = 0;
    const scroll = () => {
      if (resizing || node.clientHeight !== height) return;
      select(storyIndex(node.scrollTop, height, count));
    };
    const observer = new ResizeObserver(() => {
      if (height === node.clientHeight) return;
      height = node.clientHeight;
      cancelAnimationFrame(resizing);
      resizing = requestAnimationFrame(() => {
        node.scrollTop = current.current * height;
        resizing = requestAnimationFrame(() => { resizing = 0; });
      });
    });
    observer.observe(node);
    node.addEventListener("scroll", scroll, { passive: true });
    return () => { cancelAnimationFrame(resizing); observer.disconnect(); node.removeEventListener("scroll", scroll); };
  }, [count, preview, select]);

  const moveScene = useCallback((by: number) => {
    const next = position.current.scene + by;
    if (next === timings.length) { go(current.current + 1, "step"); return; }
    if (next < 0 || next >= timings.length) return;
    position.current = { scene: next, progress: 0 };
    setCompleted(next);
  }, [go, timings]);

  useEffect(() => {
    if (preview) return;
    const listen = (event: KeyboardEvent) => {
      if (event.metaKey || event.altKey || event.ctrlKey || event.defaultPrevented) return;
      const control = event.target instanceof Element && !!event.target.closest(controls);
      const action = keyAction(event.key, control, sheet);
      if (!action) return;
      event.preventDefault();
      if (event.repeat) return;
      if (action === "next" || action === "previous") moveScene(action === "next" ? 1 : -1);
      else if (action === "pause") setManual(value => !value);
      else go(current.current + action, "step");
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [go, sheet, preview, moveScene]);

  // Progress is paint-only. Publish a React update just at a scene boundary.
  useLayoutEffect(() => {
    onProgress?.(reduced ? 1 : position.current.progress);
    if (paused || position.current.progress === 1) return;
    let frame: number, last = performance.now();
    function tick(now: number) {
      const delta = Math.min(100, Math.max(0, now - last));
      last = now;
      const next = advance(position.current, timings, delta, document.hidden);
      position.current = next;
      if (next.scene !== scene) { setCompleted(next.scene); return; }
      onProgress?.(next.progress);
      if (next.progress < 1) frame = requestAnimationFrame(tick);
      else setCompleted(timings.length);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [timings, paused, active, scene, reduced, onProgress]);

  const pointer = useRef<{ x: number; y: number; timer: number; held: boolean; id: number } | null>(null);
  function cancel() {
    if (pointer.current) window.clearTimeout(pointer.current.timer);
    pointer.current = null;
    setHeld(false);
  }
  useEffect(() => () => {
    if (pointer.current) window.clearTimeout(pointer.current.timer);
  }, []);
  const gestures = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (sheet || !event.isPrimary || event.button || (event.target as Element).closest(controls)) return;
      const timer = window.setTimeout(() => {
        if (pointer.current) { pointer.current.held = true; setHeld(true); }
      }, holdMs);
      pointer.current = { x: event.clientX, y: event.clientY, timer, held: false, id: event.pointerId };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const p = pointer.current;
      if (p && Math.hypot(p.x - event.clientX, p.y - event.clientY) > 10) cancel();
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const p = pointer.current;
      cancel();
      if (!p || p.id !== event.pointerId || p.held || sheet) return;
      const box = event.currentTarget.getBoundingClientRect();
      moveScene(event.clientX > box.left + box.width / 2 ? 1 : -1);
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
  };
  return { active, window: storyWindow(active, count), scene, completed, get progress() { return position.current.progress; }, paused, reduced, scroller, gestures,
    go, moveScene, toggle: () => setManual(value => !value) };
}
