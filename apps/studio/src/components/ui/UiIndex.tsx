"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { UiButton, UiIconButton } from "./UiButton";
import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { UiChipRow } from "./UiTag";

export function UiPageHeader({ title, context, action }: { title: string; context?: string; action?: ReactNode }) {
  return <header className="ui-page">
    <div><h2>{title}</h2>{context ? <p className="ui-section__description">{context}</p> : null}</div>
    {action}
  </header>;
}

export function UiIndex({ header, filters, children, panel, busy }: {
  header: ReactNode; filters?: ReactNode; children: ReactNode; panel?: ReactNode; busy?: boolean;
}) {
  return <div className="ui-index ui-scope" aria-busy={busy}>
    {header}{filters}
    <div className="ui-index__body"><div className="ui-index__list">{children}</div>{panel}</div>
  </div>;
}

/** The same live form is a modal bottom sheet on a phone and a nonmodal column on wide screens. */
export function UiPanel({ title, children, actions, onClose, dirty = false }: {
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
      node.querySelector("button")?.focus({ preventScroll: true });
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
    <header><h3 id={id}>{title}</h3><UiIconButton icon="close" label={t("close")} onClick={close} /></header>
    <div className="ui-panel__body">{children}</div>
    {discard ? <footer role="alert">
      {t("unsaved")}
      <UiChipRow>
        <UiButton onClick={() => setDiscard(false)}>{t("keep")}</UiButton>
        <UiButton variant="danger" onClick={onClose}>{t("discard")}</UiButton>
      </UiChipRow>
    </footer> : actions ? <footer>{actions}</footer> : null}
  </dialog>;
}
