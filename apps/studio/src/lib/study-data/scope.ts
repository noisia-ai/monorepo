import { scoped, deny, type StudyScope } from "@noisia/db/study-book/data-scope";
import type { readTopics } from "@noisia/db/study-book/data-topics";
import type { Actor } from "../agent-tools/contract";
import { isInternalRole } from "../auth/roles";
import type { Locale } from "../study-spec/format";
import type { Scope } from "../study-spec/tools";

export type StudyDataContext = {actor:Actor;scope:Scope;database:Parameters<typeof readTopics>[0];locale?:Locale;turn?:string};
export function teamScope(actor:Actor,scope:Scope):StudyScope {
  if (!scope.workspaceId || !scope.brandId || !scope.organizationId || !actor.id || actor.id!==scope.actorId ||
      actor.status!=="active" || actor.userType!=="noisia_internal" || !isInternalRole(actor.primaryRole)) deny();
  return {team:true,organization:scope.organizationId,actor:actor.id,workspace:scope.workspaceId,brand:scope.brandId,study:scope.studyId};
}
export async function session(ctx:StudyDataContext) {
  const s = teamScope(ctx.actor,ctx.scope);
  const info = await scoped(ctx.database,s,async (_,record)=>record);
  const start = new Date(Date.parse(info.today)-29*86400000).toISOString().slice(0,10);
  // Inside a study, a reading without a period covers the study's own window.
  const period = info.start && info.end ? {from:info.start,to:info.end} : {from:start,to:info.today};
  return {s,db:ctx.database,info,locale:info.language ?? ctx.locale ?? "en-US",period};
}
export type Session = Awaited<ReturnType<typeof session>> & {ref:string; internal:Record<string,unknown>};
