import {isInternalRole} from "../auth/roles";
import type {WorkspaceImportHistoryCountersV1 as Counters} from "./workspace-import-history";

type Actor={userType:string;primaryRole:string};
export const teamReceipt=(actor:Actor)=>actor.userType==="noisia_internal" && isInternalRole(actor.primaryRole);

// The same projection applies to creation, replay, polling and the history.
export function publicImport(value:Record<string,unknown>,actor:Actor){
  if(teamReceipt(actor)){
    const safe={...value};
    delete safe.data_source_id;
    return safe;
  }
  const {id,source_key,source_name,status,phase,source_file_name,resolved,acquisition,
    failure,recovery,created_at,updated_at,completed_at,failed_at}=value;
  const counts=value.final_counts as {record_count:number}|null;
  return {id,source_key,source_name,status,phase,source_file_name,resolved,acquisition,
    failure,recovery,created_at,updated_at,completed_at,failed_at,
    progress:{percent:null},final_counts:counts?{record_count:counts.record_count}:null};
}
export function publicSummary(summary:{totals:Counters;slots:(Counters & {slot_key:string|null})[]},actor:Actor){
  const project=({attempt_count,completed_count,failed_count,uploading_count,processing_count,records,last_import_at}:Counters)=>
    ({attempt_count,completed_count,failed_count,uploading_count,processing_count,records,last_import_at});
  if(teamReceipt(actor))return summary;
  return {totals:project(summary.totals),slots:summary.slots.map(row=>({slot_key:row.slot_key,...project(row)}))};
}
