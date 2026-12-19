import { StudioMessages } from "@/i18n/StudioMessages";
import type { ReactNode } from "react";
import { requireBrandAccess } from "@/lib/auth/app-guards";
import { SignalAppShellProvider } from "@/components/signal-v2/SignalAppShellContext";

// Only the frame resolves here. Each page still checks its own section and data rights.
export default async function ListeningFrame({children,params}:{
  children:ReactNode;params:Promise<{slug:string}>
}){
  const {slug}=await params;
  const {navigation,session}=await requireBrandAccess(slug);
  const person=session.appUser.fullName??session.appUser.email;
  return <StudioMessages team={session.appUser.userType==="noisia_internal"}><SignalAppShellProvider value={{brandSlug:slug,navigation,person}}>{children}</SignalAppShellProvider></StudioMessages>;
}
