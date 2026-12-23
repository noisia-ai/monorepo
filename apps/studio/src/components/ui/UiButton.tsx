"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { item } from "./primitives/surfaces";
import { Button, buttonVariants } from "./primitives/button";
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


/** An action. While it is working it says so and cannot be pressed again. */
export function UiButton({
  children, variant = "secondary", icon, iconAfter, block, busy = false, disabled = false,
  type = "button", expanded, row, ...action
}: Common & Omit<React.ComponentPropsWithRef<"button">, "className" | "style" | "color" | "children"> & {
  /** A menu or list option can wrap and uses the same target as the system picker. */
  row?: boolean;
  expanded?: boolean;
  busy?: boolean;
}) {
  return <Button {...action} row={row} className={row ? item : undefined} variant={variant} block={block} type={type}
    aria-expanded={expanded ?? action["aria-expanded"]} disabled={disabled || busy}
    aria-busy={busy || action["aria-busy"]}>
    {busy ? <span className="ui-spinner" aria-hidden /> : icon ? <UiIcon name={icon} /> : null}{children}{iconAfter ? <UiIcon name={iconAfter} /> : null}
  </Button>;
}

/** The same piece when the action is going somewhere. Never prefetched: a protected page is opened when it is asked for. */
export function UiLinkButton({ children, variant = "secondary", icon, iconAfter, block, href, external, reloadDocument, row }: Common & { row?: boolean; href: string; external?: boolean; reloadDocument?: boolean }) {
  const linkClass = row ? item + " tw:justify-self-start" : buttonVariants({ variant, block });
  if (external || reloadDocument) return <a className={linkClass} href={href}
    target={external ? "_blank" : undefined} rel={external ? "noopener noreferrer" : undefined}>
    {icon ? <UiIcon name={icon} /> : null}{children}{iconAfter ? <UiIcon name={iconAfter} /> : null}
  </a>;
  return <Link className={linkClass} href={href} prefetch={false}>
    {icon ? <UiIcon name={icon} /> : null}{children}{iconAfter ? <UiIcon name={iconAfter} /> : null}
  </Link>;
}

/** An action shown as an icon alone. Its name is said to whoever cannot see the icon. */
export function UiIconButton({ icon, label, disabled = false, onClick, expanded }: { expanded?: boolean; icon: UiIconName; label: string; disabled?: boolean; onClick?: () => void }) {
  return <button data-ui-control="UiButton" className="ui-icon-button" aria-expanded={expanded} type="button" aria-label={label} disabled={disabled} onClick={onClick}><UiIcon name={icon} /></button>;
}
