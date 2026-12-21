import type {PoolClient} from "pg";

export type ListeningReceipt={
  workspace_id:string;actor_user_id:string;run_id:string;delivery_id:string;
  provider_receipt:string;charge_micro_usd:number;
};

// Caller holds process authority in this transaction. Provider evidence is
// unique, scoped to one dispatch, and never inferred from a timeout.
export async function recordListeningReceipt(client:Pick<PoolClient,"query">,args:ListeningReceipt){
  const {workspace_id,actor_user_id,run_id,delivery_id,provider_receipt,charge_micro_usd}=args;
  if(!Number.isSafeInteger(charge_micro_usd)||charge_micro_usd<0||!/^[-a-zA-Z0-9_.]{1,128}$/u.test(provider_receipt))return false;
  const locked=await client.query(`SELECT FROM signal_listening_runs WHERE workspace_id=$1 AND id=$2
    AND status NOT IN ('queued','running') FOR UPDATE`,[workspace_id,run_id]);
  if(!locked.rowCount)return false;
  const result=await client.query(`UPDATE signal_listening_unknown_deliveries
    SET charge_micro_usd=$3,verified_by=$4,provider_receipt=$5,settled_at=clock_timestamp()
    WHERE run_id=$1 AND delivery_id=$2 AND settled_at IS NULL AND reserve_micro_usd>=$3`,
    [run_id,delivery_id,charge_micro_usd,actor_user_id,provider_receipt]);
  if(result.rowCount!==1)return false;
  await client.query(`UPDATE signal_listening_runs SET spent_micro_usd=spent_micro_usd+$2,
    roots_failed=GREATEST(roots_failed-CASE WHEN $2::bigint=0 THEN 1 ELSE 0 END,0),
    receipt=receipt||(SELECT jsonb_build_object('delivery_unknown',count(*),
       'delivery_reserved_micro_usd',coalesce(sum(reserve_micro_usd),0))
      FROM signal_listening_unknown_deliveries WHERE run_id=$1 AND settled_at IS NULL)
    WHERE id=$1`,[run_id,charge_micro_usd]);
  return true;
}
