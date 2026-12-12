import { SignalSourceIcon } from "../signal-v2/SignalSourceIcon";

/** Collected text and its source stay together even when the original has no public link. */
export function UiQuote({ children, platform, date, href, source }: {
  children: string; platform?: string | null; date?: string | null; href?: string | null; source: string;
}) {
  const label = [platform, date].filter(Boolean).join(" · ") || source;
  const credit = <>{platform ? <SignalSourceIcon platform={platform} /> : null}{label}</>;
  return <blockquote className="ui-quote">
    {children}
    {href && /^https?:\/\//iu.test(href)
      ? <a className="ui-quote__source" href={href} target="_blank" rel="noreferrer noopener">{credit}</a>
      : <span className="ui-quote__source">{credit}</span>}
  </blockquote>;
}
