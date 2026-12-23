import type { BriefPanel } from "./brief-session";

// Resolve only enumerated options. Free text always comes from the frozen revision.
export function briefValue(
  panel: BriefPanel,
  key: string,
  value: string | string[],
  translate: (key: string) => string,
) {
  const field = panel.fields.find((item) => item.key === key);
  return (Array.isArray(value) ? value : [value])
    .map((item) => (field?.options?.includes(item) ? translate(`options.${key}.${item}`) : item))
    .join(", ");
}
