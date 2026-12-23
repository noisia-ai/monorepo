import { ArrowRight, CaretDown, Check, CheckCircle, Paperclip, PauseCircle, PencilSimple, Plus, WarningCircle, X } from "@phosphor-icons/react/ssr";

/** Use semantic names for the shared Phosphor glyphs. */
const ICONS = { add: Plus, "arrow-right": ArrowRight, attach: Paperclip, check: Check, "chevron-down": CaretDown, close: X, done: CheckCircle, edit: PencilSimple, paused: PauseCircle, warning: WarningCircle } as const;
export type UiIconName = keyof typeof ICONS;
export const UI_ICON_NAMES = Object.keys(ICONS) as UiIconName[];

/** Decorative by default: the text beside it says what it means. An icon alone is named by the button that holds it. */
export function UiIcon({ name, size = 16, filled = false }: { name: UiIconName; size?: number; filled?: boolean }) {
  const Drawn = ICONS[name];
  return <Drawn aria-hidden size={size} weight={filled ? "fill" : "regular"} />;
}
