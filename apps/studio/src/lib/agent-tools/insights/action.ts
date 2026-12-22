"use server";

import { featureEnabled } from "@/lib/business-features";
import { loadSignalWorkspaceCapabilitiesStoreV1 } from "@noisia/db";
import { readTopicsDashboard } from "@noisia/db/signal-topics-dashboard";
import { queryMonitoring } from "@noisia/db/agent-monitoring-query";
import { getAuthenticatedAppUser } from "@/lib/auth/session";
import { loadAppBrandForUser } from "@/lib/data/app-brand";
import { resolveSignalWorkspaceForUser } from "@/lib/data-os/signal-workspace";
import { isSignalListeningEnabled } from "@/lib/data-os/signal-listening-api";
import { loadSignalStrategicReleasesV1 } from "@/lib/data-os/signal-strategic-releases";
import { loadNativeSignalTopicsPageV1 } from "@/lib/data-os/signal-workspace-topics-native";
import { loadNativeSignalMentionsV1 } from "@/lib/data-os/signal-workspace-mentions-native";
import { monitoringOverviewForReaderV1 } from "@/lib/data-os/signal-consumer-signal-reader";
import { allowImportedSignalFallbackV1 } from "@/lib/data-os/signal-imported-serving";
import { pool } from "@/lib/db";
import { appSessionAudience,canOpenAppBrandSection } from "@/lib/navigation/app-navigation";
import { check } from "../contract";
import {planQuestion} from "../brand-skills";
import { enabled } from "./tools";
import { chapters } from "./read";
import { ask,type Scope } from "./service";

async function resolve(slug:string):Promise<Scope|null>{
  const actor=(await getAuthenticatedAppUser())?.appUser;
  if(!actor || actor.status!=="active" || !appSessionAudience(actor))return null;
  const brand=await loadAppBrandForUser(actor,slug);
  if(!brand?.workspace || !await featureEnabled("questions",brand.organizationId))return null;
  const w=await resolveSignalWorkspaceForUser(actor,{workspaceId:brand.workspace.id});
  if(!w || w.id!==brand.workspace.id || w.status!=="active" || w.subject.type!=="brand" ||
    w.subject.id!==brand.id || w.organizationId!==brand.organizationId)return null;
  const access={workspace_id:w.id,actor_user_id:actor.id,timezone:w.timezone};
  const native={...access,imported_fallback:allowImportedSignalFallbackV1(w)};
  const team=appSessionAudience(actor)==="team";
  const capabilities=()=>loadSignalWorkspaceCapabilitiesStoreV1({...access,queryable:pool});
  const caps=await capabilities();
  const requireView=async(section:"knowledge"|"knowledge-mentions"|"knowledge-topics"|"deliverables")=>{
    check(canOpenAppBrandSection(actor.primaryRole,section) && (await capabilities()).can_view,"sin_acceso");
  };
  return {actor,organization:w.organizationId,workspace:w.id,brand:brand.id,slug:brand.slug,
    visible:caps.can_view,
    today:new Intl.DateTimeFormat("sv-SE",{timeZone:w.timezone}).format(new Date()),source:{
      timezone:w.timezone,
      async overview(params){
        await requireView("knowledge");
        const bundle=await loadNativeSignalTopicsPageV1(native,params,{surface:"monitoring"});
        return monitoringOverviewForReaderV1(bundle?.overview??null,team);
      },
      async topics(query){
        await requireView("knowledge-topics");
        check(isSignalListeningEnabled());
        return readTopicsDashboard({...access,database:pool,...query,readOnly:true});
      },
      async mentions(params){
        await requireView("knowledge-mentions");
        return loadNativeSignalMentionsV1({...native,team:false},params);
      },
      async published(){
        await requireView("deliverables");
        return (await loadSignalStrategicReleasesV1(w,false)).history;
      },
      get position(){return JSON.parse(process.env.NOISIA_AGENT_POSITION_TOPICS??"{}")[w.id];},
      ...(team?{
        study:async(tool:import("../../study-spec/tools").DataToolName,input:unknown,language:"es"|"en")=>{
          await requireView("knowledge");
          const {evaluate}=await import("../../study-data/run");
          const {datasetSchema}=await import("../../study-spec/dataset");
          const {packet}=await evaluate(tool,input,{database:pool,actor,locale:language==="es"?"es-MX":"en-US",
            scope:{actorId:actor.id,workspaceId:w.id,organizationId:w.organizationId,brandId:brand.id}});
          return datasetSchema.parse(packet);
        },
        weekdays:async(input:Parameters<typeof queryMonitoring>[2])=>{
        await requireView("knowledge");
        return queryMonitoring(pool,{actor:actor.id,organization:w.organizationId,workspace:w.id,brand:brand.id},input);
      }}:{})
    }};
}

// Next checks Origin for Server Actions. A caller may choose a slug, never the tenant, role, budget or query.
export async function askBrand(data:unknown){
  const {state,answer,prose,aggregate} = await ask(data,{resolve,managed:planQuestion});
  return {state,answer,...(aggregate?{aggregate}:{}),...(prose?{prose}:{})};
}

export async function publishedChapter(slug:string,reference:string){
  if(!enabled() || !/^[a-f0-9]{64}$/u.test(reference))return null;
  const scope=await resolve(slug);
  if(!scope?.visible || scope.slug!==slug)return null;
  return chapters(await scope.source.published()).find(chapter=>chapter?.reference===reference)??null;
}
