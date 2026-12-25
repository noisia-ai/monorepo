import { studyPeriod } from "@noisia/db/study-book/data-study";
import { scoped, deny, type StudyScope } from "@noisia/db/study-book/data-scope";
import type { readTopics } from "@noisia/db/study-book/data-topics";
import type { Actor } from "../agent-tools/contract";
import { isInternalRole } from "../auth/roles";
import type { Locale } from "../study-spec/format";
import type { Scope } from "../study-spec/tools";

export type StudyDataContext = {actor:Actor;scope:Scope;database:Parameters<typeof readTopics>[0];locale?:Locale;turn?:string;update?:string};
export function teamScope(actor:Actor,scope:Scope):StudyScope {
  if (!scope.workspaceId || !scope.brandId || !scope.organizationId || !actor.id || actor.id!==scope.actorId ||
      actor.status!=="active" || actor.userType!=="noisia_internal" || !isInternalRole(actor.primaryRole)) deny();
  return {team:true,organization:scope.organizationId,actor:actor.id,workspace:scope.workspaceId,brand:scope.brandId,study:scope.studyId};
}
export async function session(ctx:StudyDataContext) {
  const s:StudyScope = {...teamScope(ctx.actor,ctx.scope),update:ctx.update};
  return scoped(ctx.database,s,async (db,info)=>{
    const period=s.study ? await studyPeriod(db,s,info,ctx) : {
      from:new Date(Date.parse(info.today)-29*86400000).toISOString().slice(0,10),to:info.today
    };
    return {s,db:ctx.database,periodScope:ctx.scope,info,locale:info.language ?? ctx.locale ?? "en-US",period};
  });
}
export type Session = Awaited<ReturnType<typeof session>> & {ref:string; internal:Record<string,unknown>};
