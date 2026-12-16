import type { Pool } from "pg";

export type QuestionScope = {
  hash:string; actor:string; workspace:string; model:string; key:string;
};
type Call<P> = {
  fingerprint:string; state:"held"|"paused"|"done"|"invalid"|"unknown"; cost:number;
  provider?:string; input?:number; output?:number; plan?:P;
};
export type QuestionAccount<P> = {
  spent:number; limit:number; lastActivity?:number; calls:Record<string,Call<P>>;
};

// Serialize only the reservation or settlement. Never hold a connection during transport.
// One indexed receipt per key, including failed deliveries. Session rollover never deletes them.
export async function changeQuestionAccount<P,T>(
  pool:Pick<Pool,"connect">, scope:QuestionScope, initialLimit:number,
  change:(account:QuestionAccount<P>)=>T
):Promise<T> {
  const client = await pool.connect();
  const {hash,actor,workspace,model,key} = scope;
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO brand_question_accounts(scope_hash,actor_id,workspace_id,ceiling_micro_usd)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[hash,actor,workspace,initialLimit]);
    const row = (await client.query(`SELECT spent_micro_usd,ceiling_micro_usd,last_activity
      FROM brand_question_accounts WHERE scope_hash=$1 AND actor_id=$2 AND workspace_id=$3 FOR UPDATE`,
      [hash,actor,workspace])).rows[0];
    if (!row) throw Error("question_scope_invalid");
    const previous = (await client.query(`SELECT fingerprint,state,amount_micro_usd,provider_id,input_tokens,output_tokens,plan
      FROM brand_question_receipts WHERE scope_hash=$1 AND request_key=$2`,[hash,key])).rows[0];
    const account:QuestionAccount<P> = {
      spent:Number(row.spent_micro_usd), limit:Number(row.ceiling_micro_usd),
      lastActivity:row.last_activity?.getTime(), calls:{}
    };
    if (previous) account.calls[key] = {
      fingerprint:previous.fingerprint,state:previous.state,cost:Number(previous.amount_micro_usd),
      provider:previous.provider_id,input:previous.input_tokens??undefined,output:previous.output_tokens??undefined,plan:previous.plan
    };
    const result = change(account);
    const current = account.calls[key];
    if (!current || previous && previous.fingerprint !== current.fingerprint) throw Error("question_receipt_invalid");
    await client.query(`UPDATE brand_question_accounts SET spent_micro_usd=$2,ceiling_micro_usd=$3,
      last_activity=$4 WHERE scope_hash=$1`,[hash,account.spent,account.limit,new Date(account.lastActivity!)]);
    if (!previous || previous.state !== current.state) {
      await client.query(`INSERT INTO brand_question_receipts
        (scope_hash,request_key,model,fingerprint,state,amount_micro_usd,provider_id,input_tokens,output_tokens,plan)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        ON CONFLICT(scope_hash,request_key) DO UPDATE SET state=excluded.state,
          amount_micro_usd=excluded.amount_micro_usd,provider_id=excluded.provider_id,input_tokens=excluded.input_tokens,
          output_tokens=excluded.output_tokens,plan=excluded.plan,updated_at=clock_timestamp()`,
        [hash,key,model,current.fingerprint,current.state,current.cost,current.provider,current.input,current.output,current.plan]);
    }
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { client.release(); }
}
