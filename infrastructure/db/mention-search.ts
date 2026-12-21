import {createHash} from "node:crypto";
import type {Pool} from "pg";
import {SIGNAL_WORKSPACE_EMBEDDING_PROFILE_V1 as profile} from "@noisia/query-engine";
import {loadSignalWorkspaceCapabilitiesStoreV1} from "./signal-workspace-capabilities";

export type QueryTransport=(text:string)=>Promise<{embedding:number[];tokens:number}>;
type Search={database:Pick<Pool,"connect">;actor_user_id:string;workspace_id:string;embed?:QueryTransport};

// A quoted phrase or explicit boolean condition is a constraint. Never reintroduce
// excluded results through an approximate match. Punctuation alone stays literal.
export function queryMode(text:string){
  if(!/[\p{L}\p{N}]/u.test(text))return "literal";
  return /"|(?:^|\s)-\S|\bOR\b/iu.test(text)?"boolean":"hybrid";
}

// Pagination and the comparison period can ask for the same vector in parallel.
// Reauthorize on every request. Cache neither text nor rows, only candidate IDs.
type Pending={expires:number;value:Promise<string[]|null>};
const vectors=new WeakMap<Search["database"],Map<string,Pending>>();

export async function queryNeighbors(scope:Search,text:string,order?:string) {
  if(order===orderDigest([]) || (!scope.embed && !order) || queryMode(text)!=="hybrid")return null;
  const db=await scope.database.connect();
  try{
    const rights=await loadSignalWorkspaceCapabilitiesStoreV1({queryable:db,workspace_id:scope.workspace_id,actor_user_id:scope.actor_user_id});
    if(!rights.can_view)return null;
    // A later page on any replica can reuse the same order even if the
    // provider is unavailable. The reader still checks scope and every root.
    if(order){
      const result=await db.query<{candidate_ids:string[]}>(`SELECT candidate_ids FROM mention_query_receipts
        WHERE workspace_id=$1 AND actor_id=$2 AND candidate_digest=$3 AND state='done' LIMIT 1`,
        [scope.workspace_id,scope.actor_user_id,order]);
      return result.rows[0]?.candidate_ids ?? null;
    }
    if(!scope.embed)return null;
    const cache=vectors.get(scope.database)??new Map<string,Pending>();
    vectors.set(scope.database,cache);
    const key=createHash("sha256").update(JSON.stringify([scope.actor_user_id,scope.workspace_id,profile.config_digest,text])).digest("hex");
    const last=cache.get(key);
    if(last && last.expires>Date.now())return last.value;
    if(cache.size>=256)cache.delete(cache.keys().next().value!);
    const value=embedWithReceipt(db,scope,scope.embed,text);
    cache.set(key,{expires:Date.now()+120_000,value});
    let result:string[]|null=null;
    try{
      result=await value;
      return result;
    }finally{
      if(!result && cache.get(key)?.value===value)cache.delete(key);
    }
  }finally{db.release();}
}

async function embedWithReceipt(db:import("pg").PoolClient,scope:Search,embed:QueryTransport,text:string){
    // A separate statement after the lock gets a fresh READ COMMITTED snapshot.
    // Count unknown and pending attempts too. Never hold a transaction over HTTP.
    let receipt:{id:string}|undefined;
    await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    try{
      await db.query(`SELECT pg_advisory_xact_lock(hashtextextended(
        'mention-search:'||$1::uuid::text||':'||$2::uuid::text,0))`,[scope.actor_user_id,scope.workspace_id]);
      receipt=(await db.query<{id:string}>(`INSERT INTO mention_query_receipts(workspace_id,actor_id,model,state)
        SELECT $1,$2,$3,'pending' WHERE EXISTS(SELECT FROM signal_workspace_chunk_embeddings WHERE workspace_id=$1 AND config_digest=$4)
          AND (SELECT count(*) FROM mention_query_receipts WHERE actor_id=$2 AND workspace_id=$1
            AND created_at >= statement_timestamp()-interval '1 hour') < $5
        RETURNING id`,[scope.workspace_id,scope.actor_user_id,profile.model,profile.config_digest,120])).rows[0];
      await db.query("COMMIT");
    }catch(error){
      await db.query("ROLLBACK");
      throw error;
    }
    if(!receipt)return null;
    try{
      const {tokens,embedding}=await embed(text);
      if(!Number.isSafeInteger(tokens)||tokens<0||tokens>profile.dimensions*32)throw Error("usage");
      await db.query("UPDATE mention_query_receipts SET state='done',tokens=$2,micro_usd=$3 WHERE id=$1",
        [receipt.id,tokens,Math.ceil(tokens*profile.rate_micro_usd_per_million_tokens/1e6)]);
      if(!Array.isArray(embedding)||embedding.length!==profile.dimensions ||
        !embedding.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6)||!embedding.some(n=>n!==0))return null;
      // Dedicated connection, outside the read-only listing transaction.
      // Planner settings expire here, before the corpus query begins.
      await db.query("BEGIN READ ONLY");
      let ids:string[];
      try{
        await db.query("SET LOCAL enable_nestloop=on;SET LOCAL hnsw.iterative_scan='strict_order'");
        ids=(await db.query<{id:string}>(neighborSql,[scope.workspace_id,JSON.stringify(embedding),neighborProfile])).rows.map(row=>row.id);
      }finally{
        await db.query("ROLLBACK");
      }
      if(ids.length)await db.query("UPDATE mention_query_receipts SET candidate_ids=$2,candidate_digest=$3 WHERE id=$1",
        [receipt.id,ids,orderDigest(ids)]);
      return ids;
    }catch{
      await db.query("UPDATE mention_query_receipts SET state='unknown' WHERE id=$1 AND state='pending'",[receipt.id]);
      return null;
    }
}

// These are candidates only. A root must still pass the live authorized period,
// evidence, integrity, lens, topic, country, network and author predicates.
export function orderDigest(ids:string[]){
  return "sha256:"+createHash("sha256").update(JSON.stringify(ids)).digest("hex");
}

export const neighborSql=`WITH nearest AS MATERIALIZED (
  SELECT chunk_sha256,embedding <=> $2::vector AS distance FROM signal_workspace_chunk_embeddings
  WHERE workspace_id=$1 AND config_digest=$3 ORDER BY embedding <=> $2::vector LIMIT 256
)
SELECT m.id,min(n.distance) AS distance FROM nearest n
JOIN signal_corpus_text_assets a ON a.workspace_id=$1
  AND (a.chunks->'chunks') @> jsonb_build_array(jsonb_build_object('sha256',n.chunk_sha256))
JOIN mentions m ON m.workspace_id=a.workspace_id AND m.text_clean_sha256=a.text_sha256
WHERE n.distance < 0.5 GROUP BY m.id ORDER BY distance,m.id LIMIT 256`;

export const neighborProfile=profile.config_digest;

// Shared lexical semantics. Study readers select by these same GIN expressions
// but order by date, engagement or probability, never by relevance.
export function lexicalSql(mode:ReturnType<typeof queryMode>,parameter:number){
  if(!Number.isSafeInteger(parameter)||parameter<1) throw Error("invalid_search_parameter");
  const term="$"+parameter;
  const doc="to_tsvector('simple'::regconfig,public.mention_fold(m.text_clean))";
  const query=`websearch_to_tsquery('simple'::regconfig,public.mention_fold(${term}::text))`;
  const literal=String.raw`public.mention_fold(m.text_clean) LIKE '%' || replace(replace(replace(public.mention_fold(${term}::text),
    chr(92),chr(92)||chr(92)),'%',chr(92)||'%'),'_',chr(92)||'_') || '%' ESCAPE E'\\'`;
  const match=mode==="literal"?literal:mode==="boolean"?`${doc} @@ ${query}`:`${literal} OR ${doc} @@ ${query}`;
  return {doc,query,match};
}

export function searchSql(mode:ReturnType<typeof queryMode>,semantic:number|null){
  if(semantic!==null && (!Number.isSafeInteger(semantic)||semantic<1)) throw Error("invalid_vector_parameter");
  const {doc,query,match}=lexicalSql(mode,7);
  // A small probe chooses an access path only. Both branches use the same
  // predicate. For frequent terms avoid expanding both GIN posting lists.
  const probe=mode==="hybrid"?`(SELECT count(*)>=8 FROM (SELECT root_id FROM eligible LIMIT 64) e
    JOIN LATERAL (SELECT text_clean FROM mentions WHERE workspace_id=$1 AND id=e.root_id OFFSET 0) m ON true
    WHERE strpos(public.mention_fold(m.text_clean),public.mention_fold($7))>0)`:"false";
  return `frequent AS MATERIALIZED (SELECT ${probe} AS hit),
  lexical AS (
    SELECT e.root_id,m.text_clean FROM eligible e JOIN mentions m ON m.id=e.root_id AND m.workspace_id=$1
      WHERE NOT (SELECT hit FROM frequent) AND (${match})
    UNION ALL
    SELECT e.root_id,m.text_clean FROM eligible e
      JOIN LATERAL (SELECT text_clean FROM mentions WHERE workspace_id=$1 AND id=e.root_id OFFSET 0) m ON true
      WHERE (SELECT hit FROM frequent) AND (strpos(m.text_clean,$7)>0 OR ${match})
  ), candidates AS MATERIALIZED (
    SELECT coalesce(l.root_id,n.root_id) AS root_id,l.text_clean,n.position FROM lexical l FULL JOIN
    ${semantic ? `unnest($${semantic}::uuid[]) WITH ORDINALITY` : "(SELECT NULL::uuid,NULL::bigint WHERE false)"} n(root_id,position) USING(root_id)
  ), matched AS MATERIALIZED (
    SELECT e.*,c.text_clean,c.position FROM candidates c JOIN eligible e USING(root_id)
  ), broad AS MATERIALIZED (SELECT count(*)>4096 AS hit FROM matched),
  weighted AS (
    SELECT m.*,CASE WHEN text_clean IS NULL THEN NULL ELSE
      ${mode==="literal"?"1":`ts_rank_cd(${doc},${query})`} END AS weight
    FROM matched m WHERE NOT (SELECT hit FROM broad)
  )`;
}

export const rankedSql=`, ranked AS (
  SELECT weighted.*,
    CASE WHEN weight IS NULL THEN 0 ELSE 1.0/(60+row_number() OVER(ORDER BY weight DESC NULLS LAST,root_id)) END +
    CASE WHEN position IS NULL THEN 0 ELSE 1.0/(60+row_number() OVER(ORDER BY position NULLS LAST,root_id)) END AS score
  FROM weighted
), positions AS (
  SELECT r.root_id,row_number() OVER(ORDER BY r.score DESC,r.root_id) AS search_position
    FROM ranked r
  UNION ALL
  SELECT e.root_id,row_number() OVER(ORDER BY e.published_at DESC NULLS LAST,e.root_id) FROM matched e WHERE (SELECT hit FROM broad)
), filtered_mentions AS MATERIALIZED (
  SELECT m.*,p.search_position FROM matched m JOIN positions p USING(root_id)
)`;
