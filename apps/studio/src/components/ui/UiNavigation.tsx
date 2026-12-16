"use client";

import Link from "next/link";
import { WorkspaceAccount, WorkspaceProductBrand } from "@/components/workspace/WorkspaceShell";

import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Popover } from "@base-ui/react/popover";
import { ArrowLeft, Buildings, ChartLine, Chats, ClipboardText, Database, DotsThree,
  FileText, Gear, House, SidebarSimple, SignOut, Tag, UsersThree, Waves } from "@phosphor-icons/react";

import { Overlay, popup, layer } from "./primitives/surfaces";
import { Button } from "./primitives/button";

export function UiTopbar({home, person}: {home: string; person: string}) {
  const initials = person.trim().split(/\s+/u).slice(0, 2).map(part => part[0]?.toUpperCase()).join("") || "N";
  return <header className="ui-frame-top">
    <WorkspaceProductBrand href={home} />
    <WorkspaceAccount label={initials} name={person} />
  </header>;
}

export type NavigationEntry = {
  id: string;
  label: string;
  href: string;
  active?: boolean;
  pending?: boolean;
  current?: boolean;
  navigate?: () => void;
  parent?: { id: string; label: string };
};
type Group = { id: string; label: string; children: NavigationEntry[] };

function Glyph({ id }: { id: string }) {
  const Draw = ({
    overview: House, briefs: ClipboardText, sources: Database, listening: Waves,
    knowledge: ChartLine, "knowledge-topics": Tag, "knowledge-mentions": Chats,
    deliverables: FileText, settings: Gear, clients: Buildings, brands: Tag, team: UsersThree,
    back: ArrowLeft, exit: SignOut,
  } as Record<string, typeof House>)[id] ?? DotsThree;
  return <Draw size={18} aria-hidden />;
}

function grouped(entries: NavigationEntry[]) {
  const result: Group[] = [];
  for (const entry of entries) {
    const parent = entry.parent;
    const last = result.at(-1);
    if (parent && last?.id === parent.id) last.children.push(entry);
    else result.push({ id: parent?.id ?? entry.id, label: parent?.label ?? entry.label, children: [entry] });
  }
  return result;
}

export function UiNavigation({
  entries, shortcuts, brand, label, preference, client, agent,
}: {
  entries: NavigationEntry[];
  shortcuts: NavigationEntry[];
  brand?: string;
  label: string;
  preference?: string;
  client: boolean;
  agent?: ReactNode;
}) {
  const t = useTranslations("App.nav");
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState<"more" | "agent" | null>(null);
  const [flyout, setFlyout] = useState<string | null>(null);
  const [push, setPush] = useState(false);
  const [phone, setPhone] = useState(false);
  const key = preference && "noisia:nav:" + preference;
  useEffect(() => {
    const large = window.matchMedia?.(`(min-width: ${tokens.breakpoint.assistant})`);
    const desktop = window.matchMedia?.(`(min-width: ${tokens.breakpoint.desktop})`);
    const wide = window.matchMedia?.(`(min-width: ${tokens.breakpoint.tablet})`);
    function sync() {
      let stored = null;
      try { if (key) stored = window.localStorage.getItem(key); } catch { /* Private browsing. */ }
      setCollapsed(stored === null ? !desktop?.matches : stored === "compact");
      setPhone(!wide?.matches);
      setPush(!!large?.matches);
      setDrawer(null);
      setFlyout(null);
    }
    sync();
    large?.addEventListener?.("change", sync);
    desktop?.addEventListener?.("change", sync);
    wide?.addEventListener?.("change", sync);
    return () => {
      large?.removeEventListener?.("change", sync);
      desktop?.removeEventListener?.("change", sync);
      wide?.removeEventListener?.("change", sync);
    };
  }, [key]);
  // The native browser and nested detail stack own their own back gestures.
  useEffect(() => {
    if (!phone || !brand || drawer || flyout || preference === "gallery") return;
    const main = document.querySelector<HTMLElement>(".ui-frame-main");
    if (!main || !main.closest(".ui-frame")) return;
    let edge: Touch | undefined;
    function start(e: TouchEvent) {
      const point = e.touches[0];
      edge = e.touches.length === 1 && point && point.clientX >= 12 && point.clientX < 32
        && !(e.target as Element).closest("[data-stack-back],input,textarea,[role=slider]") ? point : undefined;
    }
    function end(e: TouchEvent) {
      const point = e.changedTouches[0];
      const from = edge;
      edge = undefined;
      if (!point || !from || point.clientX - from.clientX < 72 || Math.abs(point.clientY - from.clientY) > 40) return;
      const back = main?.querySelector<HTMLButtonElement>(".ui-panel--detail header button");
      if (back) back.click();
      else if (window.history.length > 1) window.history.back();
    }
    main.addEventListener("touchstart", start, { passive: true });
    main.addEventListener("touchend", end, { passive: true });
    return () => {
      main.removeEventListener("touchstart", start);
      main.removeEventListener("touchend", end);
    };
  }, [brand, drawer, flyout, phone, preference]);

  const toggle = () => {
    try { if (key) window.localStorage.setItem(key, collapsed ? "full" : "compact"); } catch { /* In memory only. */ }
    setFlyout(null);
    setCollapsed(!collapsed);
  };
  const sections = grouped(entries);
  const primary = brand
    ? client ? ["knowledge", "knowledge-topics", "deliverables"] : ["overview", "listening", "deliverables"]
    : sections.slice(0, 3).map(group => group.id);
  const link = (entry: NavigationEntry, dock = false) => (
    <Link key={entry.id} prefetch={false} href={entry.href} title={entry.label}
      aria-label={entry.label} aria-busy={entry.pending}
      aria-current={entry.active ? entry.current === false ? "true" : "page" : undefined}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        setDrawer(null);
        setFlyout(null);
        if (entry.navigate) { event.preventDefault(); entry.navigate(); }
      }}>
      {dock || !entry.parent ? <Glyph id={entry.id} /> : null}
      <span>{entry.label}</span>
    </Link>
  );
  const groupLinks = (group: Group) => (
    <div className="ui-nav-links" key={group.id}>
      {group.children[0]?.parent && <strong>{group.label}</strong>}
      {group.children.map(entry => link(entry))}
    </div>
  );
  const button = (group: Group) => (
    <Popover.Root key={group.id} open={!phone && flyout === group.id} onOpenChange={open => setFlyout(open ? group.id : null)}>
      <Popover.Trigger title={group.label} aria-label={group.label} data-active={group.children.some(e => e.active)}>
        <Glyph id={group.id} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className={layer} side="right" sideOffset={8}>
          <Popover.Popup className={popup}>{groupLinks(group)}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
  const more = sections.filter(group => !primary.includes(group.id));
  return <>
    <aside className="ui-nav" data-compact={collapsed} aria-label={label}>
      <div className="ui-nav-head">
        <strong title={brand}>{brand}</strong>
        <Button variant="quiet" aria-label={t(collapsed ? "expand" : "collapse")} aria-expanded={!collapsed} onClick={toggle}>
          <SidebarSimple aria-hidden size={18} />
        </Button>
      </div>
      <nav className="app-nav ui-nav-links" aria-label={label}>
        {sections.map(group => !group.children[0]?.parent ? link(group.children[0]!)
          : collapsed ? button(group) : groupLinks(group))}
      </nav>
      <div className="ui-nav-links">{shortcuts.map(entry => link(entry))}</div>
    </aside>
    <nav className="ui-nav-dock" aria-label={label}>
      {primary.map(id => {
        const group = sections.find(g => g.id === id);
        if (!group) return null;
        if (group.children.length === 1) return link(group.children[0]!, true);
        return <Button key={id} variant="quiet" data-active={group.children.some(e => e.active)}
          aria-expanded={flyout === id} aria-haspopup="dialog" onClick={() => { setDrawer(null); setFlyout(id); }}><Glyph id={id} />{group.label}</Button>;
      })}
      {agent && <Button variant="quiet" onClick={() => setDrawer("agent")}><Chats aria-hidden />{t("agent")}</Button>}
      <Button variant="quiet" aria-expanded={drawer === "more"} onClick={() => setDrawer("more")}>
        <DotsThree aria-hidden size={18} />{t("more")}
      </Button>
    </nav>
    {phone && <Overlay kind="drawer" title={sections.find(g => g.id === flyout)?.label ?? t("more")}
      open={drawer === "more" || !!flyout} onOpenChange={open => { if (!open) { setDrawer(null); setFlyout(null); } }}>
      {flyout ? <div className="ui-nav-links">{sections.find(g => g.id === flyout)?.children.map(entry => link(entry))}</div> : <>
        {more.map(groupLinks)}
        <div className="ui-nav-links">{shortcuts.map(entry => link(entry))}</div>
      </>}
    </Overlay>}
    {agent && <>
      <div className="ui-nav-agent">
        <Button onClick={() => setDrawer(drawer ? null : "agent")}>{t("agent")}</Button>
      </div>
      {push && drawer === "agent" ? (
        <aside className="ui-agent-rail" aria-label={t("agent")}>{agent}</aside>
      ) : <Overlay kind={phone ? "drawer" : "sheet"} title={t("agent")} open={drawer === "agent"}
        onOpenChange={open => setDrawer(open ? "agent" : null)}>{agent}</Overlay>}
    </>}
  </>;
}
