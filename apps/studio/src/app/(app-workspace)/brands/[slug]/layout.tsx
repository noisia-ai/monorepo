import { StudioMessages } from "@/i18n/StudioMessages";
import type { ReactNode } from "react";
import { requireBrandAccess } from "@/lib/auth/app-guards";
import { SignalAppShellProvider } from "@/components/signal-v2/SignalAppShellContext";

// Only the frame resolves here. Each page still checks its own section and data rights.
export default async function ListeningFrame({children,params}:{
  children:ReactNode;params:Promise<{slug:string}>
}){
  const {slug}=await params;
  const frame=await requireBrandAccess(slug);
  if (!frame) return children;
  const {navigation,session}=frame;
  const person=session.appUser.fullName??session.appUser.email;
  return <StudioMessages scope="workspace" user={session.appUser}><SignalAppShellProvider value={{brandSlug:slug,navigation,person}}>{children}</SignalAppShellProvider></StudioMessages>;
}
