"use client";

import { Button as BaseButton } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva("ui-button", {
  variants: {
    variant: { secondary: "", primary: "ui-button--primary", danger: "ui-button--danger", quiet: "ui-button--quiet" },
    block: { true: "ui-button--block" }
  }
});

export function Button({ className, variant, block, row, backdrop, ...props }: Omit<BaseButton.Props, "className"> &
  VariantProps<typeof buttonVariants> & { className?: string; row?: boolean; backdrop?: boolean }) {
  return <BaseButton data-ui-control="UiButton" data-slot="button" className={cn(
    !row && !backdrop && buttonVariants({ variant, block }),
    backdrop && "tw:appearance-none tw:cursor-pointer tw:border-0 tw:focus-visible:outline-ring",
    row && "tw:relative tw:w-full tw:data-[highlighted]:bg-secondary tw:aria-selected:bg-secondary tw:aria-pressed:bg-secondary tw:aria-checked:bg-secondary tw:aria-[current=true]:bg-secondary",
    className
  )} {...props} />;
}
