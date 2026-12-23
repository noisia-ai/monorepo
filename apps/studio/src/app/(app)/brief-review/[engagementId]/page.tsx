import {notFound} from "next/navigation";
import {briefEnabled} from "@/lib/agent-tools/brief-session";
import {briefChatAccess} from "@/lib/agent-tools/study-access";
import {SharedBrief} from "@/components/engagements/SharedBrief";

import {requireAppUser} from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";
export default async function Page({params}:{params:Promise<{engagementId:string}>}){
  if(!briefEnabled()) notFound();
  const {engagementId}=await params;
  const {appUser}=await requireAppUser(`/brief-review/${encodeURIComponent(engagementId)}`);
  const canAsk=appUser.userType==="client" && await briefChatAccess(appUser.organizationId);
  return <SharedBrief canAsk={canAsk} key={engagementId} engagement={engagementId}/>;
}
