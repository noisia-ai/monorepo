"use client";

import { useContext } from "react";
import { SignalAppShellContext } from "@/components/signal-v2/SignalAppShellContext";
import { AppShell } from "@/components/workspace/AppShell";
import { RouteLoadingStatus } from "@/components/workspace/RouteLoadingStatus";

export default function WorkspaceLoading(){
  const context=useContext(SignalAppShellContext);
  if(!context)return <RouteLoadingStatus/>;
  return <AppShell navigation={context.navigation} user={{fullName:context.person??null,email:""}}>
    <RouteLoadingStatus/>
  </AppShell>;
}
