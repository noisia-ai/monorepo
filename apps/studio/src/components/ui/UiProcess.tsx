import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { AppBrandSectionKey, AppNavigation } from "@/lib/navigation/app-navigation";
import Link from "next/link";
import { UiPageTitle } from "./UiPageTitle";
import { UiTag } from "./UiTag";
import { UiScrollArea } from "./UiScrollArea";

type Header = {
  title: ReactNode;
  context?: ReactNode;
  status?: ReactNode;
  action?: ReactNode;
  secondary?: ReactNode;
  level?: 1 | 2;
};

/** A single primary action docks above the mobile navigation. */
export function UiPageHeader({title,context,status,action,secondary,level=2}:Header) {
  return <header className="ui-page">
    <div>
      {level===1?<h1 className="ui-title"><UiPageTitle>{title}</UiPageTitle></h1>:<h2>{title}</h2>}
      {context?<div className="ui-secondary">{context}</div>:null}
      {status}
    </div>
    {secondary||action?<div className="ui-page-actions">{secondary}
      {action?<div className="ui-page-primary">{action}</div>:null}
    </div>:null}
  </header>;
}

/** Actual sibling pages. Native links retain open-in-new-tab and Back. */
export function UiSectionTabs({label,items,current}:{
  label:string;items:readonly {label:string;href:string;navigate?:()=>void}[];current:string;
}) {
  if(items.length<2)return null;
  return <nav aria-label={label}><UiScrollArea axis="x" className="ui-tabs">
    {items.map(item=><Link className="ui-tabs__tab" key={item.href} href={item.href} prefetch={false}
      onNavigate={item.navigate ? event => { event.preventDefault(); item.navigate?.(); } : undefined}
      aria-current={item.href===current?"page":undefined}>{item.label}</Link>)}
  </UiScrollArea></nav>;
}

/** Only use links already authorized for this brand, including the flat client menu. */
export function UiBrandTabs({navigation,active,onNavigateBrand}:{
  navigation:AppNavigation;active?:AppBrandSectionKey|null;
  onNavigateBrand?:(key:AppBrandSectionKey)=>(()=>void)|undefined;
}) {
  const t = useTranslations("App.nav");
  const items = navigation.brand?.items ?? [];
  const current = items.find(item=>item.key===active);
  if (!current) return null;
  const groupOf = (item:typeof current) => item.group ?? (
    item.key==="knowledge" || item.key==="knowledge-topics" || item.key==="knowledge-mentions" ? "listening" : null
  );
  const group = groupOf(current);
  if (!group) return null;
  const siblings = items.filter(item=>groupOf(item)===group)
    .map(item=>({label:t(`brand.${item.key}`),href:item.href,navigate:onNavigateBrand?.(item.key)}));
  return <div className="ui-brand-tabs">
    <UiSectionTabs label={t(`groups.${group}`)} current={current.href} items={siblings}/>
  </div>;
}

export function UiStepCard({title,status,metric,description,action}:{
  title:string;status:ReactNode;metric:ReactNode;description:string;action:ReactNode;
}) {
  return <article className="ui-sheet ui-process-step">
    <header className="ui-chip-row"><h2>{title}</h2>{status}</header>
    <strong>{metric}</strong>
    <p className="ui-secondary">{description}</p>
    <footer>{action}</footer>
  </article>;
}

/** Call from the server with its resolved audience. The render callback must
 * stay here, before the client component boundary and before private reads. */
export function UiTeamOnly({audience,label,children}:{
  audience:"team"|"client";label:string;children:()=>ReactNode;
}) {
  if(audience!=="team")return null;
  return <section className="ui-stack" aria-label={label}>
    <div><UiTag>{label}</UiTag></div>
    {children()}
  </section>;
}
