"use client";

import {UiScrollArea} from "./UiScrollArea";
import { UiTrail } from "./UiTrail";
import { wideIndex } from "./useUiIndexSelection";
import { useLayoutEffect, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiButton, UiIconButton } from "./UiButton";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { UiChipRow } from "./UiTag";

export function UiIndex({ header, filters, children, panel, busy }: {
  header: ReactNode; filters?: ReactNode; children: ReactNode; panel?: ReactNode; busy?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const saved = useRef<{ node: HTMLElement; y: number }[]>([]);
  const opener = useRef<HTMLElement | null>(null);
  const fromKeyboard = useRef(false);
  const remember = (event: React.MouseEvent) => {
    if (panel || window.matchMedia(wideIndex).matches) return;
    saved.current = [];
    fromKeyboard.current = event.detail === 0 && event.target instanceof Element &&
      event.target.closest(".ui-index__list") !== null;
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    for (let node: HTMLElement | null = root.current; node; node = node.parentElement)
      if (node.scrollTop) saved.current.push({ node, y: node.scrollTop });
  };
  const showing = Boolean(panel);
  useLayoutEffect(() => {
    // Only transfer focus when a keyboard action just hid the list. Deep links and taps leave it alone.
    if (showing && fromKeyboard.current) {
      fromKeyboard.current = false;
      root.current?.querySelector<HTMLElement>(".ui-panel--detail > header h3")?.focus({ preventScroll: true });
    }
    if (!showing && (opener.current || saved.current.length)) {
      const positions = saved.current;
      const restore = () => { for (const { node, y } of positions) node.scrollTop = y; };
      opener.current?.focus({ preventScroll: true });
      opener.current = null;
      saved.current = [];
      restore();
      const frame = window.requestAnimationFrame(restore);
      return () => window.cancelAnimationFrame(frame);
    }
  }, [showing]);
  return <div ref={root} className="ui-index ui-scope" aria-busy={busy} onClickCapture={remember}>
    {header}{filters}
    <div className="ui-index__body"><div className="ui-index__list">{children}</div>{panel}</div>
  </div>;
}

type Panel = { parentTitle?:string; title: string; children: ReactNode; actions?: ReactNode };

export function UiPanel(props: Panel & ({ onBack: () => void } | { onClose: () => void; dirty?: boolean })) {
  return "onBack" in props ? <Detail {...props} /> : <Overlay {...props} />;
}

function Detail({ title, children, actions, onBack, parentTitle }: Panel & { onBack: () => void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const t = useTranslations("UiSystem.panel");
  useLayoutEffect(() => {
    if (window.matchMedia(wideIndex).matches) return;
    heading.current?.closest(".ui-panel")?.scrollIntoView?.({ block: "start", behavior: "instant" });
  }, []);
  return <section className="ui-panel ui-panel--detail" aria-labelledby={id}>
    <header>{parentTitle?<UiTrail parents={[{title:parentTitle,open:onBack}]} current={title}/>:
      <UiButton variant="quiet" icon="arrow-right" onClick={onBack}>{t("back")}</UiButton>}
      <div><h3 className="ui-card-title" tabIndex={-1} ref={heading} id={id}>{title}</h3></div></header>
    <UiScrollArea className="ui-panel__body">{children}</UiScrollArea>
    {actions ? <footer>{actions}</footer> : null}
  </section>;
}

/** A temporary dialog for filters and dismissible forms. */
function Overlay({ title, children, actions, onClose, dirty = false }: {
  title: string; children: ReactNode; actions?: ReactNode; onClose: () => void; dirty?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const t = useTranslations("UiSystem.panel");
  const [discard, setDiscard] = useState(false);
  const close = () => dirty ? setDiscard(true) : onClose();
  useEffect(() => {
    const node = dialog.current!;
    const trigger = document.activeElement;
    const wide = window.matchMedia(`(min-width: ${tokens.breakpoint.wide})`);
    const display = () => {
      if (node.open) node.close();
      if (wide.matches) node.show(); else node.showModal();
      node.focus({ preventScroll: true });
    };
    display();
    wide.addEventListener("change", display);
    return () => {
      wide.removeEventListener("change", display);
      node.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  return <dialog className="ui-panel" aria-labelledby={id} ref={dialog}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const choosing = (event.target as Element).closest(".ui-choice")?.querySelector("[role=listbox]");
      event.preventDefault();
      if (choosing) return;
      if (discard) setDiscard(false); else close();
    }}>
    <header><div><h3 className="ui-card-title" id={id}>{title}</h3></div><UiIconButton icon="close" label={t("close")} onClick={close} /></header>
    <UiScrollArea className="ui-panel__body">{children}</UiScrollArea>
    {discard ? <footer role="alert">
      {t("unsaved")}
      <UiChipRow>
        <UiButton onClick={() => setDiscard(false)}>{t("keep")}</UiButton>
        <UiButton variant="danger" onClick={onClose}>{t("discard")}</UiButton>
      </UiChipRow>
    </footer> : actions ? <footer>{actions}</footer> : null}
  </dialog>;
}
