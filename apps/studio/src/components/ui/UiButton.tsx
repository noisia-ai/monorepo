import type { ReactNode } from "react";
import Link from "next/link";

import { UiIcon, type UiIconName } from "./UiIcon";

type Common = {
  children: ReactNode;
  /** `primary`: the one main action of a view. `secondary`: any other. `quiet`: an action inside a row. `danger`: it removes or stops something. */
  variant?: "primary" | "secondary" | "quiet" | "danger";
  icon?: UiIconName;
  iconAfter?: UiIconName;
  /** Spans its container on a phone: the action that sends a card. On a wide screen it takes its own width. */
  block?: boolean;
};

const classes = (variant: Common["variant"], block?: boolean) => `ui-button${variant && variant !== "secondary" ? ` ui-button--${variant}` : ""}${block ? " ui-button--block" : ""}`;

/** An action. While it is working it says so and cannot be pressed again. */
export function UiButton({ children, variant = "secondary", icon, iconAfter, block, busy = false, disabled = false, type = "button", expanded, title, onClick }: Common & {
  expanded?: boolean; title?: string; busy?: boolean; disabled?: boolean; type?: "button" | "submit"; onClick?: () => void;
}) {
  return <button className={classes(variant, block)} type={type} title={title} aria-expanded={expanded} disabled={disabled || busy} aria-busy={busy || undefined} onClick={onClick}>
    {busy ? <span className="ui-spinner" aria-hidden /> : icon ? <UiIcon name={icon} /> : null}{children}{iconAfter ? <UiIcon name={iconAfter} /> : null}
  </button>;
}

/** The same piece when the action is going somewhere. Never prefetched: a protected page is opened when it is asked for. */
export function UiLinkButton({ children, variant = "secondary", icon, iconAfter, block, href }: Common & { href: string }) {
  return <Link className={classes(variant, block)} href={href} prefetch={false}>
    {icon ? <UiIcon name={icon} /> : null}{children}{iconAfter ? <UiIcon name={iconAfter} /> : null}
  </Link>;
}

/** An action shown as an icon alone. Its name is said to whoever cannot see the icon. */
export function UiIconButton({ icon, label, disabled = false, onClick, expanded }: { expanded?: boolean; icon: UiIconName; label: string; disabled?: boolean; onClick?: () => void }) {
  return <button className="ui-icon-button" aria-expanded={expanded} type="button" aria-label={label} disabled={disabled} onClick={onClick}><UiIcon name={icon} /></button>;
}
