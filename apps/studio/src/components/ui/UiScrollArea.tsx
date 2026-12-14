"use client";
import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

/** Measure the viewport and its contents. A scroll hint must disappear at either end. */
export function UiScrollArea({
  axis = "y",
  bounded = false,
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"div"> & { bounded?: boolean; axis?: "x" | "y" | "both" | "none" }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const x = axis === "x" || axis === "both",
        y = axis === "y" || axis === "both";
      el.toggleAttribute("data-left", x && el.scrollLeft > 1);
      el.toggleAttribute("data-right", x && el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
      el.toggleAttribute("data-top", y && el.scrollTop > 1);
      el.toggleAttribute("data-bottom", y && el.scrollHeight - el.clientHeight - el.scrollTop > 1);
    };
    const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    const observe = () => {
      resize?.disconnect();
      resize?.observe(el);
      for (const child of el.children) resize?.observe(child);
      measure();
    };
    const mutations = new window.MutationObserver(observe);
    mutations.observe(el, { childList: true });
    observe();
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      resize?.disconnect();
      mutations.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [axis]);
  return (
    <div {...props} ref={ref} data-ui-scroll={axis} className={cn("ui-scroll", bounded && "tw:max-h-(--ui-layout-sample)", className)}>
      {children}
    </div>
  );
}
