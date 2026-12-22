"use client";

import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";

export type CommandEntry = { mentions?: number; label: string; suffix: string; section: "knowledge-topics"|"deliverables" };
const Entries = createContext<CommandEntry[]>([]);
const Publish = createContext<((items:CommandEntry[])=>void)|null>(null);

/** Scoped to one mounted brand. No document-wide cache, background reads or cross-account history. */
export function UiCommandScope({children}:{children:ReactNode}) {
  const [items,set]=useState<CommandEntry[]>([]);
  return <Publish.Provider value={set}><Entries.Provider value={items}>{children}</Entries.Provider></Publish.Provider>;
}
export const useCommandEntries=()=>useContext(Entries);
export function useOfferCommands(items:CommandEntry[]){
  const set=useContext(Publish);
  const snapshot=JSON.stringify(items);
  useLayoutEffect(()=>{
    if(!set)return;
    set(JSON.parse(snapshot));
    return ()=>set([]);
  },[snapshot,set]);
}
