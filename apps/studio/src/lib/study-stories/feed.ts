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
type Options = {
  durations: readonly (readonly number[])[];
  initialStory: number;
  onActiveChange?: (index: number) => void;
  sheet: boolean;
  holdMs: number;
  preview?: boolean;
};

/** The caller owns URLs and duration tokens. Every slot stays one viewport tall. */
export function useStoryFeed({ durations, initialStory, onActiveChange, sheet, holdMs, preview }: Options) {
  const count = durations.length;
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(() => storyIndex(initialStory, 1, count));
  const current = useRef(active);
  const [position, setPosition] = useState(start);
  const [manual, setManual] = useState(false);
  const [held, setHeld] = useState(false);
  const [reduced, setReduced] = useState(true);
  const paused = manual || held || sheet || reduced;
  const timings = durations[active]!;
  const callback = useRef(onActiveChange);
  useLayoutEffect(() => { callback.current = onActiveChange; }, [onActiveChange]);

  useEffect(() => {
    if (preview) return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [preview]);

  const select = useCallback((index: number, silent = false) => {
    if (index === current.current) return;
    current.current = index;
    setActive(index);
    setPosition(start);
    setManual(false);
    setHeld(false);
    if (!silent) callback.current?.(index);
  }, []);

  // History and index jumps must not add intervening stories to the back stack.
  const go = useCallback((index: number, mode: "step" | "jump" | "restore" = "jump") => {
    const node = scroller.current;
    if (!node) return;
    const target = storyIndex(index, 1, count);
    if (mode !== "step") select(target, mode === "restore");
    node.scrollTo({ top: node.clientHeight * target, behavior: mode === "step" && !reduced ? "smooth" : "auto" });
  }, [count, reduced, select]);

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || preview) return;
    let height = node.clientHeight;
    node.scrollTop = current.current * height;
    const scroll = () => select(storyIndex(node.scrollTop, node.clientHeight, count));
    // The observer delivers an initial notification even without a resize. Writing
    // scrollTop then cancels a first smooth step on WebKit.
    const observer = new ResizeObserver(() => {
      if (height === node.clientHeight) return;
      height = node.clientHeight;
      node.scrollTop = current.current * height;
    });
    observer.observe(node);
    node.addEventListener("scroll", scroll, { passive: true });
    return () => { observer.disconnect(); node.removeEventListener("scroll", scroll); };
  }, [count, preview, select]);

  useEffect(() => {
    if (preview) return;
    const listen = (event: KeyboardEvent) => {
      if (event.metaKey || event.altKey || event.ctrlKey || event.defaultPrevented) return;
      const control = event.target instanceof Element && !!event.target.closest(controls);
      const action = keyAction(event.key, control, sheet);
      if (!action) return;
      event.preventDefault();
      if (action === "pause") setManual(value => !value);
      else go(current.current + action, "step");
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [go, sheet, preview]);

  const finished = position.progress === 1;
  useEffect(() => {
    if (paused || finished) return;
    let frame: number, last = performance.now();
    const tick = (now: number) => {
      const delta = Math.max(0, now - last);
      last = now;
      setPosition(prev => advance(prev, timings, delta, false));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [timings, paused, finished, active]);

  const pointer = useRef<{ x: number; y: number; timer: number; held: boolean; id: number } | null>(null);
  function cancel() {
    if (pointer.current) window.clearTimeout(pointer.current.timer);
    pointer.current = null;
    setHeld(false);
  }
  useEffect(() => () => {
    if (pointer.current) window.clearTimeout(pointer.current.timer);
  }, []);
  function moveScene(by: number) {
    setPosition(prev => {
      const scene = prev.scene + by;
      return scene >= 0 && scene < timings.length ? { scene, progress: 0 } : prev;
    });
  }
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
  return { active, window: storyWindow(active, count), ...position, paused, reduced, scroller, gestures,
    go, moveScene, toggle: () => setManual(value => !value) };
}
