import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const merge = extendTailwindMerge({ prefix: "tw" });
export const cn = (...classes: ClassValue[]) => merge(clsx(classes));
