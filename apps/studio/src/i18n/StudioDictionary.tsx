"use client";

import {NextIntlClientProvider,type AbstractIntlMessages} from "next-intl";
import {gunzipSync,strFromU8} from "fflate";
import {useMemo,type ReactNode} from "react";

export function StudioDictionary({locale,payload,children}:{locale:string;payload:string;children:ReactNode}){
  const messages=useMemo(()=>{
    const bytes=Uint8Array.from(atob(payload),c=>c.charCodeAt(0));
    return JSON.parse(strFromU8(gunzipSync(bytes))) as AbstractIntlMessages;
  },[payload]);
  return <NextIntlClientProvider locale={locale} messages={messages}>{children}</NextIntlClientProvider>;
}
