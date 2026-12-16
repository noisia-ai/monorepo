import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
import tokens from "../../../../packages/ui-tokens/tokens.json";

const merge = extendTailwindMerge({
  prefix: "tw",
  extend: { classGroups: { "font-size": [{ text: Object.keys(tokens.text).map(key => `ui-${key}`) }] } },
});
export const cn = (...classes: ClassValue[]) => merge(clsx(classes));
