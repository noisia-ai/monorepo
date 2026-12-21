import {getLocale,getMessages} from "next-intl/server";
import type {ReactNode} from "react";
import {resolveRequestLocale} from "./locales";
import {catalog} from "./catalog";
import {layoutMessages,type Scope,type Audience} from "./layout-messages";
import {StudioDictionary} from "./StudioDictionary";

export async function StudioMessages({children,scope="all",user}:{
  children:ReactNode;scope?:Scope;user?:Audience;
}) {
  const locale=resolveRequestLocale(await getLocale());
  const payload=await layoutMessages(scope,user,()=>getMessages(),()=>catalog(locale),locale);
  return <StudioDictionary locale={locale} payload={payload}>{children}</StudioDictionary>;
}
