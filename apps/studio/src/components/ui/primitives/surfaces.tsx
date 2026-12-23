"use client";

import { UiPageCrumbs, UiPageTitle } from "@/components/ui/UiPageTitle";
import { Dialog } from "@base-ui/react/dialog";
import { Drawer } from "@base-ui/react/drawer";
import { Menu } from "@base-ui/react/menu";
import { Popover } from "@base-ui/react/popover";
import { Tooltip } from "@base-ui/react/tooltip";
import { Separator } from "@base-ui/react/separator";
import { Info, CaretDown, DotsThree, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { UiScrollArea } from "../UiScrollArea";
import { Button } from "./button";

export const surface =
  "ui-scope tw:font-sans tw:text-ui-sm tw:bg-card tw:text-card-foreground tw:rounded-surface tw:shadow-rest tw:min-w-0";
export const popup = cn(
  surface,
  "tw:shadow-float tw:max-w-[calc(100vw-1.5rem)] tw:border tw:border-solid tw:border-border tw:outline-none",
);
export const item =
  "tw:appearance-none tw:text-inherit tw:cursor-pointer tw:rounded-control tw:min-h-touch tw:min-w-touch tw:gap-2 tw:flex tw:items-center tw:px-3 tw:py-1 tw:text-left tw:border-0 tw:bg-transparent tw:hover:bg-secondary tw:data-highlighted:bg-secondary tw:data-highlighted:outline-none tw:focus-visible:outline-ring tw:active:scale-[.98] tw:active:brightness-95 tw:disabled:opacity-50";
export const pill = cn(
  item,
  "tw:max-w-full tw:rounded-full tw:bg-selected tw:font-normal tw:whitespace-nowrap tw:hover:bg-border tw:data-popup-open:bg-primary tw:data-popup-open:text-primary-foreground",
);
export const layer = "tw:z-[2000] tw:isolate";
const shade = "tw:fixed tw:inset-0 tw:z-[1999] tw:bg-primary/35";
const heading = "tw:m-0 tw:text-ui-md tw:font-bold tw:truncate";
const header = "tw:flex tw:items-center tw:justify-between tw:gap-2 tw:mb-3";
export type MetricHelpContent = { title: string; body: string; reading?: string; formula?: string };
export function translatedHelp(t: (key: string) => string, prefix: string): MetricHelpContent {
  return { title: t(prefix + ".title"), body: t(prefix + ".body"), reading: t(prefix + ".reading") };
}
export function UiHelp({ content }: { content: MetricHelpContent }) {
  const [phone, setPhone] = useState(false),
    [open, toggle] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 980px)");
    const sync = () => {
      setPhone(!media.matches);
      toggle(false);
    };
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const body = (
    <div className="tw:grid tw:gap-2 tw:text-ui-sm">
      <span>{content.body}</span>
      {content.formula && <strong>{content.formula}</strong>}
      {content.reading && <span className="tw:text-muted-foreground">{content.reading}</span>}
    </div>
  );
  const icon = <Info size={16} aria-hidden />;
  const label = useTranslations("Controls")("metricHelp", { title: content.title });
  if (phone)
    return (
      <>
        <button
          type="button"
          data-ui-control="UiHelp" data-help=""
          aria-label={label}
          className="ui-help tw:min-h-touch tw:min-w-touch tw:[.ui-card-head_&]:-ms-2 tw:[.ui-card-head_&]:-my-2"
          onClick={() => toggle(true)}
        >
          {icon}
        </button>
        <Overlay kind="drawer" open={open} onOpenChange={toggle} title={content.title}>
          {body}
        </Overlay>
      </>
    );
  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Popover.Trigger data-ui-control="UiHelp" data-help="" className="ui-help tw:min-h-touch tw:min-w-touch" aria-label={label} openOnHover delay={120}>
        {icon}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className={layer} sideOffset={6}>
          <Popover.Popup className={cn(popup, "tw:w-72 tw:p-4 tw:grid tw:gap-2")}>
            <Popover.Title className="ui-card-title">{content.title}</Popover.Title>
            {body}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
export function UiCardHeader({
  title,
  help,
  action,
  subtitle,
}: {
  title: ReactNode;
  help?: MetricHelpContent;
  action?: ReactNode;
  subtitle?: ReactNode;
}) {
  return (
    <header className="ui-card-head">
      <div className="tw:min-w-0">
        <div className="tw:flex tw:items-center tw:gap-1">
          {title && <h3 className="ui-card-title">{title}</h3>}
          {help && <UiHelp content={help} />}
        </div>
        {subtitle && <div className="ui-secondary">{subtitle}</div>}
      </div>
      {action}
    </header>
  );
}
export function UiPage({
  measure,
  title,
  crumbs,subtitle,inlineActions,
  actions,
  filters,
  children,
  busy,
}: {
  title: ReactNode;
  measure?: "form" | "settings" | "conversation" | "review";
  crumbs?: ReactNode;subtitle?:ReactNode;inlineActions?:boolean;
  actions?: ReactNode;
  filters?: ReactNode;
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="ui-scope ui-content" data-ui-page="" data-measure={measure} aria-busy={busy}>
      <UiPageCrumbs>{crumbs}</UiPageCrumbs>
      <header className={cn("ui-page",inlineActions&&"tw:flex-row! tw:items-center! tw:justify-between tw:w-full")}>
        <div><h1 className="ui-title"><UiPageTitle>{title}</UiPageTitle></h1>{subtitle&&<div className="ui-secondary">{subtitle}</div>}</div>
        {actions}
      </header>
      {filters}
      {children}
    </div>
  );
}
export function UiRefresh({ busy, children, reserve }: { busy: boolean; children: ReactNode; reserve?:"results" }) {
  return (
    <div className="ui-refresh" data-reserve={reserve} aria-busy={busy} inert={busy}>
      {children}
    </div>
  );
}

export function Card({
  help,
  subtitle,
  title,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  help?: MetricHelpContent;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section data-ui-card="" className={cn(surface, "tw:p-4", className)}>
      {(title || action) && <UiCardHeader title={title} action={action} help={help} subtitle={subtitle} />}
      {children}
    </section>
  );
}
export function Scroll({ children, height }: { children: ReactNode; height: string }) {
  return (
    <UiScrollArea className="tw:overscroll-contain" style={{ height }}>
      {children}
    </UiScrollArea>
  );
}
export function Divider() {
  return <Separator className="tw:my-2 tw:h-px tw:bg-border" />;
}

type Panel = {
  initialFocus?: React.RefObject<HTMLElement|null>;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  title: string;
  open: boolean;
  onOpenChange: (value: boolean) => void;
  children: ReactNode;
  footer?: ReactNode;
};
function PanelBody({ children, footer }: Pick<Panel, "children" | "footer">) {
  return (
    <>
      <UiScrollArea className="tw:min-h-0 tw:overscroll-contain">{children}</UiScrollArea>
      {footer && <footer className="tw:mt-3 tw:flex tw:justify-end tw:gap-2">{footer}</footer>}
    </>
  );
}
export function Overlay({
  width,
  kind,
  title,
  open,
  onOpenChange,
  children,
  footer,
  returnFocusRef, initialFocus,
}: Panel & { kind: "drawer" | "sheet" | "dialog"; width?: "form" }) {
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
            <Drawer.Popup finalFocus={returnFocusRef}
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
        <Dialog.Popup initialFocus={initialFocus} finalFocus={returnFocusRef}
          aria-describedby={undefined}
          className={cn(
            surface,
            layer,
            "tw:fixed tw:flex tw:w-full tw:flex-col tw:p-4 tw:outline-none",
            width==="form" ? "tw:max-w-(--ui-layout-form)" : "tw:max-w-(--ui-layout-rail)",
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
      <Popover.Trigger data-ui-control="FilterPill" className={pill} aria-label={value ? label + " · " + value : label}>
        {icon}
        <span className="tw:truncate">{value || label}</span>
        <CaretDown size={13} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={6} className={layer}>
          <Popover.Popup className={popup} aria-label={label}>
            <UiScrollArea className="tw:max-h-(--available-height)">{children}</UiScrollArea>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger data-ui-control="Hint" className={cn(item, "tw:min-h-0 tw:p-0 tw:text-ui-xs")}>{children}</Tooltip.Trigger>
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
export function Actions({ items,menu=false }: { items: Action[];menu?:boolean }) {
  const t = useTranslations("Controls");
  if (!menu && items.length < 2)
    return items[0] ? (
      <Button variant={items[0].danger ? "danger" : "secondary"} onClick={items[0].run}>
        {items[0].label}
      </Button>
    ) : null;
  return (
    <Menu.Root>
      <Menu.Trigger data-ui-control="Actions" className={pill} aria-label={t("more")} onPointerDown={event=>{
        // Escape restores keyboard focus. A second pointer press on that same
        // trigger needs a new focus event for :focus-visible to change modality.
        if(event.currentTarget.matches(":focus-visible"))event.currentTarget.blur();
      }}>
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
