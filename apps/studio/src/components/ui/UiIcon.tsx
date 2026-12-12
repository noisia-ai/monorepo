import { ArrowRight, CaretDown, Check, CheckCircle, Paperclip, PauseCircle, PencilSimple, Plus, WarningCircle, X } from "@phosphor-icons/react";

/**
 * The one icon component of the interface system. A piece asks for an icon by what it means, never by the set it is
 * drawn from, so the set is changed here and nowhere else. Today it draws Phosphor's; the website and the studies use
 * Iconoir, and moving the product to it is a change of this file (docs/product/81_NOISIA_UI_SYSTEM.md).
 */
const ICONS = { add: Plus, "arrow-right": ArrowRight, attach: Paperclip, check: Check, "chevron-down": CaretDown, close: X, done: CheckCircle, edit: PencilSimple, paused: PauseCircle, warning: WarningCircle } as const;
export type UiIconName = keyof typeof ICONS;
export const UI_ICON_NAMES = Object.keys(ICONS) as UiIconName[];

/** Decorative by default: the text beside it says what it means. An icon alone is named by the button that holds it. */
export function UiIcon({ name, size = 16, filled = false }: { name: UiIconName; size?: number; filled?: boolean }) {
  const Drawn = ICONS[name];
  return <Drawn aria-hidden size={size} weight={filled ? "fill" : "regular"} />;
}
