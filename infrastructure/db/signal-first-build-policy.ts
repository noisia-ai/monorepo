import type {Pool} from "pg";

export type StepName="mass_labeling_jev"|"listening_jev";
export type StepSetting={organization:string;policy:string;step:StepName;enabled:boolean;configured:boolean};
export type StepCap=StepSetting & {cap:string|null};
type Reader=Pick<Pool,"query">;

// The account layout checks admin access. Amounts stay on the usage route.
export async function readStepCaps(db:Reader){
  if(!(await db.query("SELECT to_regprocedure('public.signal_first_build_policy_v1(uuid,uuid,uuid,text,boolean,bigint)') IS NOT NULL ready")).rows[0]?.ready)return [];
  return (await db.query<StepCap>(`SELECT v.organization_id organization,v.id policy,k.step,
    coalesce(a.automatic_allowed,false) enabled,coalesce(a.max_execution_micro_usd>0,false) configured,
    a.max_execution_micro_usd::text cap
    FROM signal_processing_policy_versions v CROSS JOIN (VALUES ('mass_labeling_jev'),('listening_jev')) k(step)
    LEFT JOIN signal_processing_policy_actions a ON a.policy_version_id=v.id AND a.action=k.step
    WHERE v.status='active' AND v.valid_from<=now() AND v.valid_until>now() ORDER BY v.organization_id,k.step`)).rows;
}
export async function readStepSettings(db:Reader):Promise<StepSetting[]>{
  return (await readStepCaps(db)).map(({organization,policy,step,enabled,configured})=>({organization,policy,step,enabled,configured}));
}
export async function changeStep(db:Reader,actor:string,args:Pick<StepSetting,"organization"|"policy"|"step"> &
  ({enabled:boolean}|{cap:number})){
  const result=await db.query<{policy:string}>("SELECT public.signal_first_build_policy_v1($1,$2,$3,$4,$5,$6) policy",
    [args.organization,actor,args.policy,args.step,"enabled" in args?args.enabled:null,"cap" in args?args.cap:null]);
  return result.rows[0]!.policy;
}
