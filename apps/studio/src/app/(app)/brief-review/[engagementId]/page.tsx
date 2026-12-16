import {notFound} from "next/navigation";
import {briefEnabled} from "@/lib/agent-tools/brief-session";
import {SharedBrief} from "@/components/engagements/SharedBrief";

import {requireAppUser} from "@/lib/auth/app-guards";

export const dynamic = "force-dynamic";
export default async function Page({params}:{params:Promise<{engagementId:string}>}){
  if(!briefEnabled()) notFound();
  const {engagementId}=await params;
  await requireAppUser(`/brief-review/${encodeURIComponent(engagementId)}`);
  return <SharedBrief key={engagementId} engagement={engagementId}/>;
}
