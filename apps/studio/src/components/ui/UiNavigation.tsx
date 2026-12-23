"use client";

import Link from "next/link";
import { WorkspaceAccount, WorkspaceProductBrand } from "@/components/workspace/WorkspaceShell";

import tokens from "../../../../../packages/ui-tokens/tokens.json";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Popover } from "@base-ui/react/popover";
import { MagnifyingGlass, ArrowLeft, Buildings, ChartLine, Chats, ClipboardText, Database, DotsThree,
  FileText, Gear, House, SidebarSimple, SignOut, Tag, UsersThree, Waves } from "@phosphor-icons/react";

import { Overlay, popup, layer } from "./primitives/surfaces";
import { Button } from "./primitives/button";

import type { AppNavigation } from "@/lib/navigation/app-navigation";
import { control } from "./primitives/inputs";
import { Combobox } from "@base-ui/react/combobox";
import { useRouter } from "next/navigation";
import { useCommandEntries } from "./UiCommandEntries";
import { item } from "./primitives/surfaces";
import { UiStack } from "./UiSheet";
import { UiEmpty } from "./UiEmpty";

export function mentionSearchHref(path:string,text:string,source:string) {
  const current=new URLSearchParams(source);
  const params=new URLSearchParams({view:"all_conversations",q:text.trim()});
  for(const key of ["start","end","date_from","date_to","conversation_segment","focus","country","language","platform","author","sentiment","topic"])
    for(const value of current.getAll(key))params.append(key,value);
  return path+"?"+params;
}

export function UiTopbar({ home, person, navigation,email,language,preview }: {
  preview?:ReactNode;
  language?:ReactNode;
  email?:string|null;
  home: string;
  person: string;
  navigation: AppNavigation & {questionsEnabled?:boolean};
}) {
  const t = useTranslations("App.nav");
  const [open, setOpen] = useState(false);
  const input=useRef<HTMLInputElement>(null);
  const [keys,setKeys]=useState("⌘K");
  const router=useRouter();
  const commands=useCommandEntries();
  const app=useTranslations("App");
  const [query, setQuery] = useState("");
  const initials = person.trim().split(/\s+/u).slice(0, 2).map(part => part[0]?.toUpperCase()).join("") || "N";
  const { brand, global } = navigation;
  const questions=navigation.questionsEnabled && brand?.items.find(entry=>entry.key==="knowledge");
  function choose(value:string|null){
    if(!value)return;
    if(value==="ask" && questions && brand){
      const request=new CustomEvent("noisia:ask",{cancelable:true,detail:{slug:brand.slug,query:query.trim().slice(0,500)}});
      change(false);
      // Only the current brand's mounted reader may consume the question.
      if(window.dispatchEvent(request))router.push(questions.href+"#ask-noisia");
      return;
    }
    if(groups.some(group=>group.items.some(entry=>entry.href===value))){
      change(false);
      router.push(value);
    }
  }
  const entries = [
    ...(brand?.items ?? []).map(item => ({href: item.href, label: t(`brand.${item.key}`)})),
    ...global.filter(() => !brand || navigation.audience === "team" || navigation.canSwitchBrand)
      .map(item => ({href: item.href, label: t(`global.${item.key}`)}))
  ];
  const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
  const groups: {
    name:string;
    icon:typeof FileText;
    items:{href:string;label:string;mentions?:number}[];
  }[]=[
    {name:t("pages"),icon:FileText,items:entries},
    ...(["knowledge-topics","deliverables"] as const).map(section=>{
      const page=brand?.items.find(i=>i.key===section);
      return {name:t("brand."+section),icon:section==="knowledge-topics"?Tag:ClipboardText,items:page?commands.filter(i=>i.section===section).map(i=>({label:i.label,mentions:i.mentions,href:page.href+i.suffix})):[]};
    })
  ].map(group=>({...group,items:group.items.filter(entry=>normalize(entry.label).includes(normalize(query))).slice(0,30)}))
    .filter(group=>group.items.length);
  const destination=brand?.items.find(item=>item.key==="knowledge-mentions");
  if(open && destination && query.trim() && query.trim().length<=300){
    // Keep matching destinations first for ArrowDown + Enter navigation.
    groups.push({name:t("brand.knowledge-mentions"),icon:Chats,items:[{
      href:mentionSearchHref(destination.href,query,window.location.search),label:t("searchMentions",{query:query.trim()})
    }]});
  }
  useEffect(() => {
    if(/Win/i.test(navigator.platform))setKeys("Ctrl K");
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  function change(value: boolean) {
    setOpen(value);
    if (!value) setQuery("");
  }
  return <header className="ui-frame-top">
    <WorkspaceProductBrand href={home} />
    {brand && <strong title={brand.name} className="tw:min-w-0 tw:truncate tw:grow">{brand.name}</strong>}
    {brand && preview && <div className="tw:shrink-0 tw:whitespace-nowrap">{preview}</div>}
    <Button aria-label={t("search")} onClick={() => change(true)}>
      <MagnifyingGlass aria-hidden size={18} /><span className="tw:hidden tw:md:inline">{t("search")}</span><kbd className="tw:hidden tw:md:inline tw:text-ui-xs">{keys}</kbd>
    </Button>
    <div data-ui-filter-slot=""/>
    <Popover.Root>
      <Popover.Trigger data-ui-control="UiNavigation" aria-label={person} className="ui-account-trigger">
        <WorkspaceAccount label={initials} name={person}/>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className={layer} sideOffset={8} align="end">
          <Popover.Popup className={popup}>
            <div className="ui-nav-links">
              <strong>{person}</strong>
              {email&&email!==person&&<span className="ui-secondary tw:wrap-anywhere">{email}</span>}
              {language}
              <Link prefetch={false} href="/api/auth/logout">{app("signOut")}</Link>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
    <Overlay kind="dialog" initialFocus={input} title={t("search")} open={open} onOpenChange={change}>
      <Combobox.Root inline open filter={null} inputValue={query} onInputValueChange={setQuery}
        onValueChange={choose}>
        <UiStack>
          <Combobox.Input ref={input} className={control} aria-label={t("searchSection")} placeholder={t("searchSection")}/>
          <Combobox.List>
            {groups.map(g=><Combobox.Group key={g.name}>
              <Combobox.GroupLabel className="ui-secondary">{g.name}</Combobox.GroupLabel>
              {g.items.map(e=><Combobox.Item key={e.href} value={e.href} className={item}>
                <g.icon size={16} aria-hidden className="tw:shrink-0"/>
                <span className="tw:line-clamp-2 tw:min-w-0 tw:wrap-anywhere" title={e.label}>{e.label}</span>
                {e.mentions !== undefined && <span className="ui-secondary tw:ml-auto tw:shrink-0">{t("resultMentions",{count:e.mentions})}</span>}
              </Combobox.Item>)}
            </Combobox.Group>)}
            {questions && <Combobox.Item value="ask" className={item}>{t("askNoisia")}</Combobox.Item>}
          </Combobox.List>
          {!questions&&!groups.length&&<UiEmpty>{t("noResults")}</UiEmpty>}
        </UiStack>
      </Combobox.Root>
    </Overlay>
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
    boards: ChartLine, deliverables: FileText, settings: Gear, clients: Buildings, brands: Tag, team: UsersThree,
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
  account, switchBrand, entries, shortcuts, brand, label, preference, client, agent, language,
}: {
  entries: NavigationEntry[];
  shortcuts: NavigationEntry[];
  brand?: string;
  label: string;
  preference?: string;
  client: boolean;
  agent?: ReactNode;
  language?: ReactNode;
  account?: {name:string; email?:string | null};
  switchBrand?: string;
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
      <Popover.Trigger data-ui-control="UiNavigation" title={group.label} aria-label={group.label} data-active={group.children.some(e => e.active)}>
        <Glyph id={group.id} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className={layer} side="right" sideOffset={8}>
          <Popover.Popup className={popup}>{groupLinks(group)}</Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
  // The team dock groups Listening. Include its authorized Mentions link in More too.
  const mentions = sections.find(group => group.id === "listening")?.children.find(entry => entry.id === "knowledge-mentions");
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
          : collapsed ? button(group)
          : group.children.some(entry => entry.active) ? groupLinks(group)
          : link({...group.children[0]!, id:group.id, label:group.label, parent:undefined}))}
      </nav>
      <div className="ui-nav-links">{shortcuts.filter(entry=>entry.id!=="exit").map(entry => link(entry))}</div>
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
        {mentions && <div className="ui-nav-links">{link({...mentions, parent:undefined})}</div>}
        {more.map(groupLinks)}
        <div className="ui-nav-links">
          {shortcuts.filter(entry => entry.id !== "exit").map(entry => link(entry.id === "brands" && switchBrand ? {...entry, label:switchBrand} : entry))}
          {account && <div className="tw:min-w-0 tw:wrap-anywhere">
            <strong>{account.name}</strong>
            {account.email && account.email !== account.name && <div className="ui-secondary">{account.email}</div>}
          </div>}
          {language}
          {shortcuts.filter(entry => entry.id === "exit").map(entry => link(entry))}
        </div>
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
