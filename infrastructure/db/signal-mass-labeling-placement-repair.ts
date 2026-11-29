import {createHash} from "node:crypto";
import type {PoolClient} from "pg";
import {applyMassLabelingPlacementRepairV1,signalWorkspaceEmbeddingDigestV1 as digest,
 type MassLabelingConsolidationBatchV1,type MassLabelingPlacementRepairReceiptV1} from "@noisia/query-engine";

/** What the consolidation artifact keeps of its repair: the receipt, the paid call and that call's exact answer. */
export type MassLabelingPlacementRepairArtifactV1=MassLabelingPlacementRepairReceiptV1&{call_id:string;raw_response:string};
const sha=(text:string)=>`sha256:${createHash("sha256").update(text).digest("hex")}`;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
function fail():never {throw new Error("mass_labeling_placement_repair_receipt_invalid");}

/** Adopting a repaired map follows the digests from the source answer to the repair answer to the merged map.
 * The map is rebuilt here from the two stored answers, and the repair must be the settled call bound to that source. */
export async function verifyMassLabelingPlacementRepairWithClientV1(client:Pick<PoolClient,"query">,args:{
 workspace_id:string;execution_id:string;source_call_id:string;artifact_metadata:Record<string,unknown>;
 batch:MassLabelingConsolidationBatchV1;raw_response:string;placement_repair:MassLabelingPlacementRepairArtifactV1}){
 const {call_id,raw_response:repairRaw,...claimed}=args.placement_repair;
 if(typeof call_id!=="string"||!uuid.test(call_id)||typeof repairRaw!=="string")fail();
 let applied:ReturnType<typeof applyMassLabelingPlacementRepairV1>;
 try{applied=applyMassLabelingPlacementRepairV1({batch:args.batch,raw_response:args.raw_response,source_call_id:args.source_call_id,repair_raw_response:repairRaw});}
 catch{return fail();}
 const metadata=args.artifact_metadata;
 if(digest(applied.receipt)!==digest(claimed)||metadata.placement_repair_call_id!==call_id
  ||metadata.placement_repair_request_digest!==applied.receipt.request_digest
  ||metadata.placement_repair_response_sha256!==applied.receipt.response_sha256)fail();
 const bound=(await client.query(`SELECT 1 FROM engine_cost_events repair JOIN engine_cost_events source ON source.id=$4::uuid
   AND source.workspace_id=repair.workspace_id AND source.catalog_execution_id=repair.catalog_execution_id
   AND source.actor_user_id=repair.actor_user_id AND source.workspace_contract=repair.workspace_contract
  WHERE repair.id=$1::uuid AND repair.workspace_id=$2::uuid AND repair.catalog_execution_id=$3::uuid
   AND repair.workspace_contract='workspace-engine-interpretation-v1' AND repair.call_state='settled' AND repair.response_http_status=200
   AND COALESCE((repair.metadata->>'response_complete')::boolean,true)
   AND repair.request_digest=$5 AND repair.response_sha256=$6 AND source.call_state='settled' AND source.response_sha256=$7
   AND repair.metadata->'mass_labeling_stage'=source.metadata->'mass_labeling_stage'
   AND repair.metadata#>>'{placement_repair,contract_version}'='workspace-mass-labeling-placement-repair-v1'
   AND lower(repair.metadata#>>'{placement_repair,source_call_id}')=lower(source.id::text)
   AND repair.metadata#>>'{placement_repair,source_request_digest}'=source.request_digest
   AND repair.metadata#>>'{placement_repair,source_response_sha256}'=source.response_sha256
   AND NOT source.metadata ? 'placement_repair' AND repair.call_configuration=source.call_configuration`,
  [call_id,args.workspace_id,args.execution_id,args.source_call_id,applied.receipt.request_digest,applied.receipt.response_sha256,sha(args.raw_response)])).rows.length===1;
 if(!bound)fail();
 return {output:applied.output,usage:applied.usage,receipt:applied.receipt};
}
