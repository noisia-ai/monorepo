"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import { Menu } from "@base-ui/react/menu";
import { Popover } from "@base-ui/react/popover";
import { Tooltip } from "@base-ui/react/tooltip";
import { ScrollArea } from "@base-ui/react/scroll-area";
import { Separator } from "@base-ui/react/separator";
import { CaretDown, DotsThree, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export const surface =
  "ui-scope tw:font-sans tw:text-ui-sm tw:bg-card tw:text-card-foreground tw:rounded-surface tw:shadow-rest tw:min-w-0";
export const popup = cn(
  surface,
  "tw:shadow-float tw:max-w-[calc(100vw-1.5rem)] tw:border tw:border-solid tw:border-border tw:outline-none",
);
export const item =
  "tw:appearance-none tw:text-inherit tw:cursor-pointer tw:rounded-control tw:min-h-touch tw:gap-2 tw:flex tw:items-center tw:px-3 tw:py-1 tw:text-left tw:border-0 tw:bg-transparent tw:hover:bg-secondary tw:data-highlighted:bg-secondary tw:data-highlighted:outline-none tw:focus-visible:outline-ring tw:active:scale-[.98] tw:active:brightness-95 tw:disabled:opacity-50";
export const pill = cn(
  item,
  "tw:rounded-full tw:bg-selected tw:font-medium tw:whitespace-nowrap tw:hover:bg-border tw:data-popup-open:bg-primary tw:data-popup-open:text-primary-foreground",
);
export const layer = "tw:z-[2000] tw:isolate";
const shade = "tw:fixed tw:inset-0 tw:z-[1999] tw:bg-primary/35";
const heading = "tw:m-0 tw:text-ui-md tw:font-semibold tw:truncate";
const header = "tw:flex tw:items-center tw:justify-between tw:gap-2 tw:mb-3";
export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn(surface, "tw:p-4", className)}>
      {(title || action) && (
        <header className={header}>
          <h3 className="tw:m-0 tw:text-ui-sm tw:font-semibold">{title}</h3>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
export function Scroll({ children, height }: { children: ReactNode; height: string }) {
  return (
    <ScrollArea.Root className="tw:min-w-0 tw:overflow-hidden" style={{ height }}>
      <ScrollArea.Viewport className="tw:h-full tw:overscroll-contain">
        <ScrollArea.Content>{children}</ScrollArea.Content>
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar className="tw:w-1 tw:rounded-full">
        <ScrollArea.Thumb className="tw:rounded-full tw:bg-muted-foreground/40" />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  );
}
export function Divider() {
  return <Separator className="tw:my-2 tw:h-px tw:bg-border" />;
}

type Panel = {
  title: string;
  open: boolean;
  onOpenChange: (value: boolean) => void;
  children: ReactNode;
  footer?: ReactNode;
};
function PanelBody({ children, footer }: Pick<Panel, "children" | "footer">) {
  return (
    <>
      <div className="tw:min-h-0 tw:overflow-y-auto tw:overscroll-contain">{children}</div>
      {footer && <footer className="tw:mt-3 tw:flex tw:justify-end tw:gap-2">{footer}</footer>}
    </>
  );
}
export function Overlay({
  kind,
  title,
  open,
  onOpenChange,
  children,
  footer,
}: Panel & { kind: "drawer" | "sheet" | "dialog" }) {
  const t = useTranslations("Controls");
  const close = (
    <Button variant="quiet" aria-label={t("close")} onClick={() => onOpenChange(false)}>
      <X size={18} />
    </Button>
  );
  if (kind === "drawer")
    return (
      <Drawer.Root swipeDirection="down" open={open} onOpenChange={onOpenChange}>
        <Drawer.Portal>
          <Drawer.Backdrop className={shade} />
          <Drawer.Viewport className={cn(layer, "tw:fixed tw:inset-0 tw:flex tw:items-end")}>
            <Drawer.Popup
              aria-describedby={undefined}
              className={cn(
                surface,
                "ui-drawer tw:[transform:translateY(var(--drawer-swipe-movement-y,0px))] tw:flex tw:w-full tw:max-h-(--ui-layout-drawer) tw:flex-col tw:rounded-b-none tw:px-3 tw:pb-[max(1rem,env(safe-area-inset-bottom))] tw:outline-none",
              )}
            >
              <div className="tw:mx-auto tw:mt-2 tw:h-1 tw:w-10 tw:shrink-0 tw:rounded-full tw:bg-input" />
              <header className={header}>
                <Drawer.Title className={heading}>{title}</Drawer.Title>
                {close}
              </header>
              <PanelBody footer={footer}>{children}</PanelBody>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    );
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className={shade} />
        <Dialog.Popup
          aria-describedby={undefined}
          className={cn(
            surface,
            layer,
            "tw:fixed tw:flex tw:w-full tw:flex-col tw:p-4 tw:max-w-(--ui-layout-rail) tw:outline-none",
            kind === "sheet"
              ? "tw:inset-y-0 tw:right-0 tw:rounded-r-none"
              : "tw:top-1/2 tw:left-1/2 tw:-translate-1/2 tw:max-h-[90dvh] tw:w-[calc(100%-2rem)]",
          )}
        >
          <header className={header}>
            <Dialog.Title className={heading}>{title}</Dialog.Title>
            {close}
          </header>
          <PanelBody footer={footer}>{children}</PanelBody>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function FilterPill({
  label,
  value,
  icon,
  children,
  ...state
}: Omit<Panel, "title"> & { label: string; value?: string; icon?: ReactNode }) {
  return (
    <Popover.Root {...state}>
      <Popover.Trigger className={pill} aria-label={value ? label + " · " + value : label}>
        {icon}
        {value || label}
        <CaretDown size={13} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={6} className={layer}>
          <Popover.Popup
            className={cn(popup, "tw:max-h-(--available-height) tw:overflow-y-auto")}
            aria-label={label}
          >
            {children}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger className={cn(item, "tw:min-h-0 tw:px-0 tw:text-ui-xs")}>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner className={layer} sideOffset={4}>
          <Tooltip.Popup
            className={cn(surface, "tw:bg-primary tw:text-primary-foreground tw:px-3 tw:py-2 tw:text-ui-xs")}
          >
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export type Action = { label: string; run: () => void; danger?: boolean };
export function Actions({ items }: { items: Action[] }) {
  const t = useTranslations("Controls");
  if (items.length < 2)
    return items[0] ? (
      <Button variant={items[0].danger ? "danger" : "secondary"} onClick={items[0].run}>
        {items[0].label}
      </Button>
    ) : null;
  return (
    <Menu.Root>
      <Menu.Trigger className={pill} aria-label={t("more")}>
        <DotsThree size={20} weight="bold" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={6} className={layer}>
          <Menu.Popup className={cn(popup, "tw:min-w-44 tw:p-1")}>
            {items.map((action) => (
              <div key={action.label}>
                {action.danger && <Menu.Separator className="tw:my-1 tw:h-px tw:bg-border" />}
                <Menu.Item className={cn(item, action.danger && "tw:text-destructive")} onClick={action.run}>
                  {action.label}
                </Menu.Item>
              </div>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
