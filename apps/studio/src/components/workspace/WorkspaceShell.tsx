"use client";

import { Button } from "@/components/ui/primitives/button";
import { UiChipRow, UiTag } from "@/components/ui/UiTag";
import { UiButton } from "@/components/ui/UiButton";
import { UiPageTitle } from "@/components/ui/UiPageTitle";
import Image from "next/image";
import Link from "next/link";
import { MagnifyingGlass, SpinnerGap, X } from "@phosphor-icons/react";
import {
  type ComponentPropsWithoutRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef
} from "react";
import { createPortal } from "react-dom";

function classes(...values: Array<string | false | null | undefined>) {
  return values.filter(Boolean).join(" ");
}

export function WorkspaceShell({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div className={classes("workspace-shell", className)} {...props}>
      {children}
    </div>
  );
}

export function WorkspaceSkipLink({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"a">) {
  return (
    <a className={classes("workspace-shell__skip", className)} {...props}>
      {children}
    </a>
  );
}

export function WorkspaceTopbar({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"header">) {
  return (
    <header className={classes("workspace-shell__topbar", className)} {...props}>
      {children}
    </header>
  );
}

// The Node ESM gallery sees the CommonJS namespace, Next supplies the component.
const ProductImage = (Image as typeof Image & {default?: typeof Image}).default ?? Image;

export function WorkspaceProductBrand({
  href,
  product
}: {
  href: string;
  /** The single app has one product, so it shows the logo alone. */
  product?: string;
}) {
  return (
    <Link className="workspace-shell__product-brand" href={href} prefetch={false}>
      <ProductImage
        alt="Noisia"
        height={20}
        priority
        src="/assets/logos/logo_black.svg"
        width={70}
      />
      {product ? <span>{product}</span> : null}
    </Link>
  );
}

export function WorkspaceSearchTrigger({
  children,
  onClick
}: {
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <UiButton onClick={onClick} type="button">
      <MagnifyingGlass aria-hidden size={16} />
      <span>{children}</span>
      <kbd>⌘ K</kbd>
    </UiButton>
  );
}

export function WorkspaceTopbarActions({ children }: { children: ReactNode }) {
  return <div className="workspace-shell__topbar-actions">{children}</div>;
}

export function WorkspaceAccount({
  label,
  name,
  tone = "neutral"
}: {
  label: string;
  name: string;
  tone?: "brand" | "neutral";
}) {
  return (
    <div className={`workspace-shell__account workspace-shell__account--${tone}`}>
      <span>{label}</span>
      <strong>{name}</strong>
    </div>
  );
}

export function WorkspaceStatus({
  children,
  marker = true,
  tone = "neutral"
}: {
  children: ReactNode;
  marker?: boolean;
  tone?: "danger" | "neutral" | "success" | "warning";
}) {
  return (
    <span className={`workspace-status workspace-status--${tone}`}>
      {marker ? <i aria-hidden /> : null}
      {children}
    </span>
  );
}

export function WorkspaceConfirmDialog({
  busy,
  cancelLabel,
  children,
  confirmDisabled = false,
  confirmLabel,
  message,
  open,
  title,
  tone = "default",
  onClose,
  onConfirm
}: {
  busy: boolean;
  cancelLabel: string;
  children?: ReactNode;
  confirmDisabled?: boolean;
  confirmLabel: string;
  message: string;
  open: boolean;
  title: string;
  tone?: "danger" | "default";
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [busy, onClose, open]);

  if (!open) return null;

  return createPortal(
    <div
      className="workspace-dialog-layer"
      role="presentation"
      onMouseDown={() => {
        if (!busy) onClose();
      }}
    >
      <section
        aria-modal="true"
        className="workspace-dialog"
        role="dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="workspace-dialog__head">
          <div>
            <h2 className="ui-section-title">{title}</h2>
            <p>{message}</p>
          </div>
          <UiButton variant="quiet"
            aria-label={cancelLabel}
            disabled={busy}
            onClick={onClose}
            type="button"
          >
            <X aria-hidden size={17} />
          </UiButton>
        </header>
        {children ? <div className="workspace-dialog__body">{children}</div> : null}
        <footer className="workspace-dialog__actions">
          <UiButton disabled={busy} onClick={onClose} type="button">
            {cancelLabel}
          </UiButton>
          <UiButton variant={tone === "danger" ? "danger" : "primary"}
            disabled={busy || confirmDisabled}
            onClick={onConfirm}
            type="button"
          >
            {busy ? <SpinnerGap aria-hidden className="workspace-shell__nav-pending" size={14} /> : null}
            {confirmLabel}
          </UiButton>
        </footer>
      </section>
    </div>,
    document.body
  );
}

export function WorkspaceNavigation({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"nav">) {
  return (
    <nav className={classes("workspace-shell__navigation", className)} {...props}>
      {children}
    </nav>
  );
}

export function WorkspaceGlobalSidebar({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"aside">) {
  return (
    <aside className={classes("workspace-shell__global-sidebar", className)} {...props}>
      {children}
    </aside>
  );
}

export function WorkspaceContextSidebar({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"aside">) {
  return (
    <aside className={classes("workspace-shell__context-sidebar", className)} {...props}>
      {children}
    </aside>
  );
}

export function WorkspaceMain({
  children,
  className,
  ...props
}: ComponentPropsWithoutRef<"main">) {
  return (
    <main className={classes("workspace-shell__main", className)} {...props}>
      {children}
    </main>
  );
}

export function WorkspaceOverlay({
  className,
  ...props
}: ComponentPropsWithoutRef<"button">) {
  return (
    <Button backdrop
      className={classes("workspace-shell__overlay", className)}
      type="button"
      {...props}
    />
  );
}

export function WorkspaceNavLink({
  active = false,
  activeClassName,
  children,
  className,
  current,
  href,
  icon,
  label,
  onClick,
  onNavigate,
  pending = false,
  pendingClassName,
  pendingIconClassName,
  ...props
}: Omit<ComponentPropsWithoutRef<typeof Link>, "children" | "href"> & {
  active?: boolean;
  activeClassName?: string;
  children?: ReactNode;
  /**
   * Whether this link is the very page on screen. It defaults to `active`.
   * Pass `false` for a link that is only highlighted because a page under it
   * is open, so a click still goes back to it.
   */
  current?: boolean;
  href: string;
  icon?: ReactNode;
  label?: ReactNode;
  onNavigate?: () => void;
  pending?: boolean;
  pendingClassName?: string;
  pendingIconClassName?: string;
}) {
  return (
    <Link
      aria-busy={pending}
      aria-current={active ? (current === false ? "true" : "page") : undefined}
      className={classes(
        "workspace-shell__nav-link",
        className,
        active && (activeClassName ?? "workspace-shell__nav-link--active"),
        pending && (pendingClassName ?? "workspace-shell__nav-link--pending")
      )}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        if (
          event.button !== 0
          || event.metaKey
          || event.ctrlKey
          || event.shiftKey
          || event.altKey
        ) return;
        if (active && current !== false && !onNavigate) {
          event.preventDefault();
          return;
        }
        if (!onNavigate) return;
        event.preventDefault();
        onNavigate();
      }}
      prefetch={false}
      {...props}
    >
      {icon ? <span className="workspace-shell__nav-icon">{icon}</span> : null}
      {label ?? children}
      {pending ? (
        <SpinnerGap
          aria-hidden
          className={classes("workspace-shell__nav-pending", pendingIconClassName)}
          size={13}
        />
      ) : null}
    </Link>
  );
}

export function WorkspaceHeader({
  "data-signal-module-header": signalModuleHeader,
  aside,
  className,
  controls,
  controlsClassName,
  eyebrow,
  headClassName,
  icon,
  status,
  subtitle,
  title,
  titleId
}: {
  aside?: ReactNode;
  className?: string;
  controls?: ReactNode;
  controlsClassName?: string;
  eyebrow?: ReactNode;
  headClassName?: string;
  icon?: ReactNode;
  status?: ReactNode;
  subtitle?: ReactNode;
  title: ReactNode;
  titleId?: string;
  "data-signal-module-header"?: string;
}) {
  return (
    <header
      aria-labelledby={titleId}
      className={classes(
        "workspace-header",
        controls != null && "workspace-header--with-controls",
        className
      )}
      data-signal-module-header={signalModuleHeader}
      data-workspace-header
    >
      <div className={classes("workspace-header__head", headClassName)}>
        <div>
          {eyebrow ? <p className="workspace-header__eyebrow">{eyebrow}</p> : null}
          <UiChipRow>
            {icon}
            <h1 className="ui-title" id={titleId}><UiPageTitle>{title}</UiPageTitle></h1>
            {status ? <UiTag>{status}</UiTag> : null}
          </UiChipRow>
          {subtitle ? <p className="workspace-header__subtitle">{subtitle}</p> : null}
        </div>
        {aside}
      </div>
      {controls ? (
        <div className={classes("workspace-header__controls", controlsClassName)}>
          {controls}
        </div>
      ) : null}
    </header>
  );
}

export function WorkspaceDrawer({
  ariaLabel,
  bodyClassName,
  children,
  closeLabel,
  eyebrow,
  footer,
  headerClassName,
  layerClassName,
  onClose,
  panelClassName,
  returnFocusRef,
  scrimClassName,
  title
}: {
  ariaLabel: string;
  bodyClassName?: string;
  children: ReactNode;
  closeLabel: string;
  eyebrow?: ReactNode;
  footer?: ReactNode;
  headerClassName?: string;
  layerClassName?: string;
  onClose: () => void;
  panelClassName?: string;
  returnFocusRef?: RefObject<HTMLElement | null>;
  scrimClassName?: string;
  title: ReactNode;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const explicitReturnFocusTo = returnFocusRef?.current ?? null;
    const fallbackReturnFocusTo = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const containKeyboardFocus = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      event.preventDefault();
      cycleWorkspaceDrawerFocusV1(panel, document.activeElement, event.shiftKey);
    };
    document.body.classList.add("workspace-drawer-open");
    document.addEventListener("keydown", containKeyboardFocus);
    closeButtonRef.current?.focus();
    return () => {
      document.body.classList.remove("workspace-drawer-open");
      document.removeEventListener("keydown", containKeyboardFocus);
      restoreWorkspaceDrawerFocusV1(explicitReturnFocusTo ?? fallbackReturnFocusTo);
    };
  }, [returnFocusRef]);

  return (
    <div className={classes("workspace-drawer-layer", layerClassName)}>
      <Button backdrop
        aria-hidden="true"
        className={classes("workspace-drawer__scrim", scrimClassName)}
        onClick={onClose}
        tabIndex={-1}
        type="button"
      />
      <aside
        aria-label={ariaLabel}
        aria-modal="true"
        className={classes("workspace-drawer", panelClassName)}
        ref={panelRef}
        role="dialog"
      >
        <header className={classes("workspace-drawer__header", headerClassName)}>
          <div>
            {eyebrow ? <small>{eyebrow}</small> : null}
            <h2 className="ui-section-title">{title}</h2>
          </div>
          <UiButton variant="quiet" aria-label={closeLabel} onClick={onClose} ref={closeButtonRef} type="button">
            <X aria-hidden size={17} />
          </UiButton>
        </header>
        <div className={classes("workspace-drawer__body", bodyClassName)}>{children}</div>
        {footer ? <footer className="workspace-drawer__footer">{footer}</footer> : null}
      </aside>
    </div>
  );
}

const WORKSPACE_DRAWER_FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "object",
  "embed",
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])'
].join(",");

function isWorkspaceDrawerControlAvailableV1(element: HTMLElement) {
  if (!element.isConnected || element.hidden || element.getAttribute("aria-hidden") === "true") {
    return false;
  }
  if (element.getAttribute("aria-disabled") === "true") return false;
  if ("disabled" in element && Boolean((element as HTMLButtonElement).disabled)) return false;
  if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  if (style?.display === "none" || style?.visibility === "hidden" || style?.visibility === "collapse") {
    return false;
  }
  return element.getClientRects().length > 0;
}

/** Re-queries the live dialog on every Tab press so loading and disabled states cannot stale. */
export function cycleWorkspaceDrawerFocusV1(
  panel: HTMLElement,
  activeElement: Element | null,
  backwards: boolean
) {
  const controls = Array.from(
    panel.querySelectorAll<HTMLElement>(WORKSPACE_DRAWER_FOCUSABLE_SELECTOR)
  ).filter(isWorkspaceDrawerControlAvailableV1);
  if (controls.length === 0) return null;

  const activeIndex = controls.findIndex((element) => element === activeElement);
  const nextIndex = activeIndex < 0
    ? backwards ? controls.length - 1 : 0
    : (activeIndex + (backwards ? -1 : 1) + controls.length) % controls.length;
  const next = controls[nextIndex]!;
  next.focus({ preventScroll: true });
  return next;
}

export function restoreWorkspaceDrawerFocusV1(target: HTMLElement | null) {
  if (!target || !isWorkspaceDrawerControlAvailableV1(target)) return false;
  target.focus({ preventScroll: true });
  return true;
}

export function WorkspaceControlsPanel({
  ariaLabel,
  bodyClassName,
  bodyOpenClassName,
  children,
  closeLabel,
  count,
  footer,
  icon,
  label,
  onClose,
  panelClassName,
  portal = false,
  scrimClassName,
  tabIcon,
  title
}: {
  ariaLabel: string;
  bodyClassName?: string;
  bodyOpenClassName?: string;
  children: ReactNode;
  closeLabel: string;
  count?: number;
  footer?: ReactNode;
  icon?: ReactNode;
  label: ReactNode;
  onClose: () => void;
  panelClassName?: string;
  portal?: boolean;
  scrimClassName?: string;
  tabIcon?: ReactNode;
  title: ReactNode;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const returnFocusTo = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    if (bodyOpenClassName) document.body.classList.add(bodyOpenClassName);
    document.addEventListener("keydown", closeOnEscape);
    closeButtonRef.current?.focus();
    return () => {
      if (bodyOpenClassName) document.body.classList.remove(bodyOpenClassName);
      document.removeEventListener("keydown", closeOnEscape);
      returnFocusTo?.focus();
    };
  }, [bodyOpenClassName]);

  const content = (
    <>
      <Button backdrop
        aria-label={closeLabel}
        className={classes("workspace-controls-scrim", scrimClassName)}
        onClick={onClose}
        type="button"
      />
      <aside
        aria-label={ariaLabel}
        className={classes("workspace-controls", panelClassName)}
      >
        <header className="workspace-controls__header">
          <div>
            {icon}
            <strong>{title}</strong>
          </div>
          <UiButton variant="quiet" aria-label={closeLabel} onClick={onClose} ref={closeButtonRef} type="button">
            <X aria-hidden size={16} />
          </UiButton>
        </header>
        <div className="workspace-controls__editor">
          <div className="workspace-controls__tabs" role="tablist">
            <UiButton variant="secondary" aria-selected="true" role="tab" type="button">
              {tabIcon}
              {label}
            </UiButton>
            <span>{count || null}</span>
          </div>
          <div className={classes("workspace-controls__body", bodyClassName)}>{children}</div>
          {footer ? <footer className="workspace-controls__footer">{footer}</footer> : null}
        </div>
      </aside>
    </>
  );

  return portal && typeof document !== "undefined"
    ? createPortal(content, document.body)
    : content;
}
