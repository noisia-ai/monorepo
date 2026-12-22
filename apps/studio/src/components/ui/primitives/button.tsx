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

export function Button({ className, variant, block, ...props }: Omit<BaseButton.Props, "className"> &
  VariantProps<typeof buttonVariants> & { className?: string }) {
  return <BaseButton data-ui-control="UiButton" data-slot="button" className={cn(buttonVariants({ variant, block }), className)} {...props} />;
}
