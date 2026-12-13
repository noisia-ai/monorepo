import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { SignalSourceIcon } from "../signal-v2/SignalSourceIcon";

/** Collected text and its source stay together even when the original has no public link. */
export function UiQuote({ children, platform, date, href, source, actions }: {
  children: string; platform?: string | null; date?: string | null; href?: string | null; source: string; actions?: ReactNode;
}) {
  const t = useTranslations("UiSystem.panel");
  const label = [platform, date].filter(Boolean).join(" · ") || source;
  const credit = <>{platform ? <SignalSourceIcon platform={platform} /> : null}{label}</>;
  return <blockquote className="ui-quote">
    {children}
    {href && /^https?:\/\//iu.test(href)
      ? <a className="ui-quote__source" href={href} target="_blank" rel="noreferrer noopener">{credit} · {t("view")}</a>
      : <span className="ui-quote__source">{credit}</span>}
    {actions ? <div className="ui-quote__actions">{actions}</div> : null}
  </blockquote>;
}
