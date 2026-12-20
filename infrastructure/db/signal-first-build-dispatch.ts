import {continueMassLabelingV1} from "./signal-mass-labeling";
import type { Pool } from "pg";
import {
  SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile, signalWorkspaceMassLabelingConfigV3,
  SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_CONFIGURATION_V2 as current,
  SIGNAL_WORKSPACE_MASS_LABELING_PRODUCT_LEGACY_CONFIGURATION_V2 as legacy,
} from "@noisia/query-engine";
import type { FirstBuildDispatch } from "./signal-first-build";
import { requestSignalWorkspaceCorpusPreparationStoreV1 } from "./signal-workspace-corpus-preparation-management";
import { quoteSignalWorkspaceEmbeddingsStoreV1,requestSignalWorkspaceEmbeddingsStoreV1 } from "./signal-workspace-embeddings-management";
import { signalAutomaticCeilingMicroUsdV1, SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1 } from "./signal-spend-ceiling";
import { loadSignalDiscoveryPolicyV1 } from "./signal-workspace-discovery-policy";
import { beginSignalWorkspaceEngineV1,loadSignalWorkspaceEnginePreflightV1 } from "./signal-workspace-engine";
import { getMassLabelingStudyPolicyV1 } from "./signal-mass-labeling-study-policy";
import { requestMassLabelingProductV2,loadMassLabelingProductStatusV2 } from "./signal-mass-labeling-product";
import { estimateSignalListeningV1, requestSignalListeningV1 } from "./signal-listening-configuration";

type Database = Pick<Pool,"query"|"connect">;
type Available = {vectors:boolean;map:boolean;classification:boolean;listening:boolean};

// Never provision or increase an organization's allowance on the importer's behalf.
export async function ceiling(database:Database,workspace:string,action:string,estimate?:number) {
  const policy=(await database.query(`SELECT v.id AS policy_id,a.max_execution_micro_usd AS maximum,
    a.configuration=$3::jsonb AS current,a.configuration=$4::jsonb AS legacy
    FROM signal_workspaces w JOIN signal_processing_policy_versions v USING(organization_id)
    JOIN signal_processing_policy_actions a ON a.policy_version_id=v.id
    WHERE w.id=$1 AND v.status='active' AND v.valid_from<=now() AND v.valid_until>now()
      AND a.action=$2 AND a.automatic_allowed`,[workspace,action,JSON.stringify(current),JSON.stringify(legacy)])).rows[0];
  if(!policy) throw new Error("automatic_action_not_allowed");
  const cap=Math.min(estimate===undefined ? SIGNAL_UNESTIMATED_CEILING_MICRO_USD_V1 : signalAutomaticCeilingMicroUsdV1(estimate),
    Number(policy.maximum??Infinity));
  if(!Number.isSafeInteger(cap)||cap<=0||cap<(estimate??0)) throw new Error("automatic_cap_insufficient");
  return {cap,policy_id:policy.policy_id as string,configuration:policy.current ? current : policy.legacy ? legacy : null};
}

export function firstBuildDispatch(database:Database, available:Available,
  continueTrial:typeof continueMassLabelingV1=continueMassLabelingV1):FirstBuildDispatch {
  return async ({workspace_id,actor_user_id,idempotency_key,next,run_id,map_id}) => {
    const access={database,workspace_id,actor_user_id};
    const request={...access,idempotency_key};
    // Recover already admitted work before recomputing estimates or inspecting a
    // provider on this replica. A newer cap must never create a second receipt.
    if(next==="map" || next==="classification"){
      const prior=(await database.query(`SELECT a.target_id AS run_id,m.map_id
        FROM signal_processing_admissions a LEFT JOIN signal_mass_labeling_runs m
          ON m.workspace_id=a.workspace_id AND m.run_id=a.target_id
        WHERE a.workspace_id=$1 AND a.actor_user_id=$2 AND a.idempotency_key=$3
          AND a.action=$4 AND a.automatic`,[workspace_id,actor_user_id,idempotency_key,
        next==="map"?"topic_interpretation":"mass_labeling_jev"])).rows[0];
      if(prior && (next==="map" || prior.map_id))return prior;
    }
    if(next==="listening" && map_id){
      const prior=(await database.query(`SELECT id AS run_id FROM signal_listening_runs
        WHERE workspace_id=$1 AND kind='listening' AND requested_by_user_id=$2
          AND receipt->>'idempotency_key'=$3 AND plan->>'map_id'=$4`,[workspace_id,actor_user_id,idempotency_key,map_id])).rows[0];
      if(prior)return prior;
    }
    if(next==="vectors" && !available.vectors || next==="map" && !available.map ||
       next==="classification" && !available.classification || next==="listening" && !available.listening)
      throw new Error("first_build_stage_unavailable");
    if(next==="preparation") return requestSignalWorkspaceCorpusPreparationStoreV1(request);
    if(next==="vectors") {
      const existing=(await database.query(`SELECT id FROM signal_workspace_embedding_runs WHERE workspace_id=$1
        AND preparation_run_id=$2 AND config_digest=$3 AND input_contract='corpus'
        AND (status='completed' OR request_keys ? $4) ORDER BY created_at DESC LIMIT 1`,
      [workspace_id,run_id,profile.config_digest,idempotency_key])).rows[0];
      if(existing) return {run_id:existing.id};
      const quote=await quoteSignalWorkspaceEmbeddingsStoreV1({...access,profile});
      if(quote.preparation_run_id!==run_id || quote.resume_run_id)
        throw new Error("first_build_vectors_changed");
      const cap=quote.missing_asset_chunks ? (await ceiling(database,workspace_id,"corpus_embeddings",quote.estimated_upper_micro_usd)).cap : 0;
      return requestSignalWorkspaceEmbeddingsStoreV1({...request,profile,preparation_run_id:run_id,
        quote_digest:quote.quote_digest,provider_available:available.vectors,hard_cap_micro_usd:cap});
    }
    if(next==="map") {
      const policy=await loadSignalDiscoveryPolicyV1(database,workspace_id);
      const limit=await ceiling(database,workspace_id,"topic_interpretation");
      if(!policy.available || !limit.configuration) throw new Error("automatic_action_not_allowed");
      if(!(await getMassLabelingStudyPolicyV1(access)).category.trim())
        throw new Error("first_build_map_unavailable");
      const preflight=await loadSignalWorkspaceEnginePreflightV1(access);
      if(preflight.embedding_run_id!==run_id) throw new Error("first_build_vectors_changed");
      const embedded=(await database.query(`SELECT counts FROM signal_workspace_embedding_runs
        WHERE workspace_id=$1 AND id=$2 AND input_contract='corpus' AND status='completed'`,[workspace_id,run_id])).rows[0];
      const result=await beginSignalWorkspaceEngineV1({...request,embedding_run_id:run_id,
        expected_context_digest:preflight.expected_context_digest,expected_catalog_digest:preflight.expected_catalog_digest,
        claude_cap_micro_usd:limit.cap,engine_config:signalWorkspaceMassLabelingConfigV3(embedded.counts.eligible_roots),
        interpretation_config:{call_configuration:limit.configuration,budget_timezone:policy.budget_timezone,
          daily_cap_micro_usd:policy.daily_cap_micro_usd}});
      return {run_id:result.execution_id};
    }
    if(next==="classification") {
      const state=await loadMassLabelingProductStatusV2(access);
      if(!state.map) {
        const failed=await database.query(`SELECT 1 FROM signal_mass_labeling_product_materializations
          WHERE workspace_id=$1 AND execution_id=$2 AND status='failed'`,[workspace_id,run_id]);
        if(failed.rowCount) throw new Error("first_build_map_failed");
        return "materializing";
      }
      if(state.map.source_engine_execution_id!==run_id || state.estimated_micro_usd==null)
        throw new Error("first_build_map_changed");
      const limit=await ceiling(database,workspace_id,"mass_labeling_jev",state.estimated_micro_usd);
      const made=await requestMassLabelingProductV2({...request,map_id:state.map.id,cap_micro_usd:limit.cap,provider_available:true});
      return {run_id:made.run_id,map_id:state.map.id};
    }
    if(next==="listening" && available.listening && map_id) {
      const row=(await database.query(`SELECT m.smoke_root_limit,m.smoke_metrics,s.map_id FROM signal_mass_labeling_runs m
        LEFT JOIN signal_mass_labeling_selections s USING(workspace_id)
        WHERE m.workspace_id=$1 AND m.run_id=$2 AND m.map_id=$3`,[workspace_id,run_id,map_id])).rows[0];
      if(row?.smoke_metrics?.technical_failure)throw Error("first_build_smoke_failed");
      if(!row || row.map_id && row.map_id!==map_id) throw new Error("first_build_selection_changed");
      if(row.smoke_root_limit!==null){
        // Finalization normally continues the same run. Recover the gap
        // between saving a passing trial and clearing its limit after a crash.
        if(row.smoke_metrics?.technical_failure===false){
          await ceiling(database,workspace_id,"mass_labeling_jev");
          await continueTrial({...access,run_id});
        }
        return "materializing";
      }
      if(!row.map_id)return "materializing";
      const quote=await estimateSignalListeningV1(access);
      const limit=await ceiling(database,workspace_id,"listening_jev",quote.estimated_micro_usd);
      return requestSignalListeningV1({...request,expected_map_id:map_id,
        automatic_policy_id:limit.policy_id,cap_micro_usd:limit.cap});
    }
    throw new Error("first_build_stage_unavailable");
  };
}
