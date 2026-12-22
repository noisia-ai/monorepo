"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft, CaretRight } from "@phosphor-icons/react";
import { Card, item } from "./primitives/surfaces";

export function UiStackScreen({
  screen,
  backward,
  back,
  children,
}: {
  screen: string;
  backward: boolean;
  back?: () => void;
  children: ReactNode;
}) {
  const edge = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      className="ui-stack"
      data-stack-back={back ? "" : undefined}
      onTouchStart={(e) => {
        const p = e.touches[0];
        edge.current = p && e.touches.length === 1 && p.clientX < 28 ? { x: p.clientX, y: p.clientY } : null;
      }}
      onTouchCancel={() => {
        edge.current = null;
      }}
      onTouchEnd={(e) => {
        const start = edge.current,
          p = e.changedTouches[0];
        edge.current = null;
        if (start && p && p.clientX - start.x > 70 && Math.abs(start.y - p.clientY) < 45) back?.();
      }}
    >
      <div key={screen} data-backward={backward} className="ui-stack__screen">
        {children}
      </div>
    </div>
  );
}
export function UiPeriodChange({ period, children }: { period: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Keep calendar focus across month boundaries, including arrow-key navigation.
    for (const animation of ref.current?.getAnimations?.() ?? []) {
      animation.cancel();
      animation.play();
    }
  }, [period]);
  return (
    <div ref={ref} className="ui-period-change">
      {children}
    </div>
  );
}

export function MotionGallery() {
  const [next, setNext] = useState(false);
  const t = useTranslations("Controls");
  return (
    <Card>
      <div data-motion="">
        <UiStackScreen screen={String(next)} backward={!next} back={next ? () => setNext(false) : undefined}>
          <button data-ui-control="UiMotion" type="button" className={item} onClick={() => setNext(!next)}>
            {next ? (
              <>
                <CaretLeft />
                {t("home")}
              </>
            ) : (
              <>
                {t("components")}
                <CaretRight />
              </>
            )}
          </button>
        </UiStackScreen>
      </div>
    </Card>
  );
}
