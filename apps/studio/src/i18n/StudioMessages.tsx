"use client";

import { NextIntlClientProvider, useLocale, type AbstractIntlMessages } from "next-intl";
import { use, type ReactNode } from "react";
import { resolveRequestLocale, type AppLocale } from "./locales";

// No full dictionary in a browser chunk. The server uses its own locale at
// SSR time. In the browser the authenticated route enforces team membership.
async function load(locale:AppLocale,team:boolean):Promise<AbstractIntlMessages>{
  if(typeof window==="undefined"){
    const messages=await (await import("./catalog")).catalog(locale);
    return team?messages:(await import("./reader-messages")).readerMessages(messages);
  }
  const response=await fetch(team?"/api/team/messages?locale="+locale:"/messages/"+locale,
    team?{cache:"no-store",credentials:"same-origin"}:{credentials:"omit"});
  if(!response.ok)throw Error("studio_messages_unavailable");
  return response.json();
}

const pending=new Map<string,Promise<AbstractIntlMessages>>();
export function StudioMessages({children,team=false}: {children: ReactNode;team?:boolean}) {
  const locale = resolveRequestLocale(useLocale());
  const key=(team?"team:":"reader:")+locale;
  if(!pending.has(key))pending.set(key,load(locale,team).catch(error=>{pending.delete(key);throw error;}));
  const messages=use(pending.get(key)!);
  return <NextIntlClientProvider locale={locale} messages={messages}>{children}</NextIntlClientProvider>;
}
