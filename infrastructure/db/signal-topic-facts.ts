import { pointItems, pointAttributes } from "./signal-map-points";
import { moveOverview, overviewZone } from "./signal-topic-bins";
import { publishedMap, topicDelta } from "./signal-topic-delta";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { signalListeningEditsInternalsV1 as edits } from "./signal-listening-edits";
import { SIGNAL_LISTENING_VALID_JOIN_SETTING_V1 } from "./signal-listening-cycle";
import { signalMentionNamesCategoryJoinSqlV1 } from "./signal-mention-attributes-store";
import {
  SIGNAL_LISTENING_RIGHTS_SQL_V1,
  SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1,
} from "./signal-workspace-topics-serving";

type Client = Pick<PoolClient, "query">;
type MapCut = NonNullable<Awaited<ReturnType<typeof edits.finalMap>>>;
type Stamp = { zone?:string; shape: string; source: string; edits: string; current: boolean; touch: boolean };
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Imported totals may be a JSON number, a decimal string, or a counter object.
// Reject invalid values before casting and never add component counts to an explicit total.
const numberSql = (
  expr: string,
) => `CASE WHEN btrim(${expr}) ~ '^(?:[0-9]{1,15}|[0-9]{1,3}(?:,[0-9]{3}){1,4})(?:[.]0+)?$'
 THEN replace(btrim(${expr}),',','')::numeric END`;
export const topicAmountSql = `COALESCE(${numberSql("COALESCE(m.engagement->>'interactions',m.engagement->>'total_interactions',m.engagement->>'total',m.engagement #>> '{}')")},
 ${["likes", "comments", "shares", "reposts", "saves"].map((key) => `COALESCE(${numberSql(`m.engagement->>'${key}'`)},0)`).join("+")})`;

async function editDigest(client: Client, workspace: string) {
  // Edits are append-only. Include their ordering and content as well as their keys.
  return (
    await client.query<{ value: string }>(
      `SELECT md5(coalesce(string_agg(
    jsonb_build_array(id,operation,topic_key,root_id,payload,extract(epoch from created_at))::text,
    '' ORDER BY created_at,id),'')) value FROM signal_listening_human_edits WHERE workspace_id=$1`,
      [workspace],
    )
  ).rows[0]!.value;
}

export async function topicFactStamp(client: Client, workspace: string, map: MapCut): Promise<Stamp | null> {
  if (
    !(await client.query("SELECT to_regclass('public.signal_topic_fact_states') IS NOT NULL present")).rows[0]
      ?.present
  )
    return null;
  const rights = (await client.query(SIGNAL_WORKSPACE_RIGHTS_DIGEST_SQL_V1, [workspace])).rows[0].digest;
  const { rows } = await client.query(
    `SELECT
    (SELECT jsonb_object_agg(reason,revision::text) FROM signal_map_refresh_queue WHERE workspace_id=$1) revisions,
    (SELECT max(revision) FROM signal_mass_labeling_study_policies WHERE workspace_id=$1) lexicon,
    (SELECT jsonb_build_array(sources_digest,extract(epoch FROM coalesce(changed_at,refreshed_at))::text)
      FROM signal_mass_labeling_attribute_states WHERE workspace_id=$1 AND map_id=$2) attributes,
    (SELECT jsonb_object_agg(topic_key,question_id::text) FROM signal_listening_round_topics WHERE round_id=$3) questions,
    to_jsonb(s)->'dependencies'->>'zone' zone,s.source_digest,s.edits_digest,s.served_at < now()-interval '1 hour' AS touch
    FROM (SELECT 1) seed LEFT JOIN signal_topic_fact_states s ON s.workspace_id=$1 AND ${publishedMap("s")}=$2`,
    [workspace, map.base_map_id, map.round_id],
  );
  const { zone, source_digest, edits_digest, touch, revisions, ...sources } = rows[0];
  const source = hash([
    "topics-v1",
    workspace,
    map.base_map_id,
    map.cycle_id,
    map.round_id,
    map.policy,
    map.catalog.map((t) => t.topic_key),
    [...map.merged],
    // The queue entry disappears atomically with publication. Its next
    // revision may start at 1 again, so any entry invalidates this snapshot.
    { revisions: null, ...sources },
    rights,
  ]);
  const decisions = await editDigest(client, workspace);
  return {
    zone, shape: hash([map.cycle_id,map.round_id,map.policy,map.catalog.map(t=>t.topic_key),[...map.merged],
      sources.lexicon,sources.questions,sources.attributes?.[0]]),
    source,
    edits: decisions,
    current: !revisions && source === source_digest && decisions === edits_digest,
    touch: !!touch,
  };
}

// The worker calls this inside one REPEATABLE READ transaction. Readers see the old snapshot
// until every row of the replacement and its corresponding stamp can be committed together.
export async function rebuildTopicFacts(client: Client, workspace: string) {
  const map = await edits.finalMap(client, workspace);
  if (!map) {
    await client.query("DELETE FROM signal_topic_fact_states WHERE workspace_id=$1", [workspace]);
    return "absent";
  }
  const stamp = await topicFactStamp(client, workspace, map);
  if (!stamp) throw new Error("topic_facts_schema_missing");
  if (stamp.current) return "current";
  const anyMatch = (await client.query(`SELECT EXISTS(SELECT FROM signal_mass_labeling_category_matches
    WHERE workspace_id=$1 AND matched AND policy_revision=(SELECT max(revision) FROM signal_mass_labeling_study_policies
    WHERE workspace_id=$1)) present`, [workspace])).rows[0].present;
  const zone=await overviewZone(client,workspace);
  const delta = await topicDelta(client,workspace,map.base_map_id,hash([stamp.shape,anyMatch,zone]),stamp.edits,SIGNAL_LISTENING_RIGHTS_SQL_V1);
  const roots=delta?.roots;
  const slot=delta?.slot??map.base_map_id;
  // A fresh cut checks every segment once. A delta can only add a
  // prefix to a complete parent, and 0412 journals segment writes too.
  let grouped=zone && delta && (!roots || ("previousZone" in delta && delta.previousZone===zone)) ? zone : undefined;
  await client.query("SET LOCAL jit=off");
  if (roots) {
    await client.query("SET LOCAL enable_nestloop=on");
    if(grouped)await moveOverview(client,workspace,slot,grouped,roots,true);
    await client.query("DELETE FROM signal_topic_facts WHERE workspace_id=$1 AND map_id=$2 AND root_id=ANY($3::uuid[])",
      [workspace,delta.slot,roots]);
    await client.query(`UPDATE signal_topic_fact_states SET source_digest=$3,edits_digest=$4,changed_at=clock_timestamp(),
        served_at=CASE WHEN ${publishedMap("signal_topic_fact_states")}=$2 THEN served_at ELSE clock_timestamp() END
      WHERE workspace_id=$1`,[workspace,map.base_map_id,stamp.source,stamp.edits]);
  } else {
    // PG17 cold, 102k roots: 16.6s vs 352.7s with nested loops.
    await client.query(SIGNAL_LISTENING_VALID_JOIN_SETTING_V1);
    const old = await client.query(
      "DELETE FROM signal_topic_fact_states WHERE workspace_id=$1 RETURNING map_id,CASE WHEN source_digest<>'evicted' THEN served_at END served_at",
      [workspace],
    );
    const served = old.rows[0]?.map_id === map.base_map_id ? old.rows[0].served_at : null;
    await client.query(
      `INSERT INTO signal_topic_fact_states(workspace_id,map_id,source_digest,edits_digest,served_at)
      VALUES($1,$2,$3,$4,coalesce($5::timestamptz,clock_timestamp()))`,
      [workspace, map.base_map_id, stamp.source, stamp.edits, served],
    );
  }
  if(grouped && delta) {
    const verified=roots ? await client.query(`WITH ${pointItems("$3",true)} SELECT NOT EXISTS(
      SELECT FROM signal_map_items_v1 i WHERE i.workspace_id=$1 AND i.map_id=$2 AND i.root_id=ANY($3::uuid[])
      AND NOT EXISTS(SELECT FROM signal_map_segments_v1 s WHERE s.workspace_id=$1 AND s.map_id=$2 AND s.root_id=i.root_id)
    ) complete`,[workspace,map.base_map_id,roots]) : await client.query(`SELECT root_count=(
       SELECT count(*) FROM signal_map_segments_v1 WHERE workspace_id=$1 AND map_id=$2
      ) complete FROM signal_mass_labeling_maps WHERE workspace_id=$1 AND id=$2`,[workspace,map.base_map_id]);
    if(verified.rows[0]?.complete)delta.dependencies.zone=grouped;
    else grouped=undefined;
  }
  if(delta) await client.query(`UPDATE signal_topic_fact_states SET dependencies=$2::jsonb,fact_snapshot=pg_current_snapshot()
    WHERE workspace_id=$1`,[workspace,JSON.stringify(delta.dependencies)]);
  // Filter the inputs before the materialized CTEs. The attribution, policy
  // and human corrections are the same statements as for a complete build.
  const effective = roots ? edits.EFFECTIVE.replace("WHERE topic.round_id=$3",
    "WHERE topic.round_id=$3 AND answer.root_id=ANY($8::uuid[])") : edits.EFFECTIVE;
  const rights = roots ? SIGNAL_LISTENING_RIGHTS_SQL_V1.replace("GROUP BY origin.canonical_mention_id",
    "WHERE origin.canonical_mention_id=ANY($8::uuid[]) GROUP BY origin.canonical_mention_id") : SIGNAL_LISTENING_RIGHTS_SQL_V1;
  const named = signalMentionNamesCategoryJoinSqlV1({ workspace: "$1", root: "m.id" });
  // Keep empty memberships too. Moving the last label on a root is still a one-row change.
  await client.query(
    `WITH ${roots ? pointItems("$8",!!grouped)+", "+pointAttributes("$8")+", " : ""}${effective}, ${rights},
    member AS (SELECT root_id,array_agg(DISTINCT topic_key ORDER BY topic_key) keys
      FROM effective WHERE topic_key=ANY($7::text[]) GROUP BY root_id)
    INSERT INTO signal_topic_facts(workspace_id,map_id,root_id,topic_keys,metrics,evidence,published_at,
      platform,country,lang,author,amount,category_focus,names_category${grouped?",conversation":""})
    SELECT $1,${roots ? "$9" : "$2"},m.id,coalesce(member.keys,'{}'::text[]),coalesce(rights.metrics,false),
      coalesce(rights.evidence,false),m.published_at,
      COALESCE(NULLIF(btrim(m.resolved_platform),''),NULLIF(btrim(m.platform),''),'Web'),
      kept.country,trim(m.language::text),CASE WHEN rights.evidence THEN m.source_author_label END,
      (${topicAmountSql})::bigint,COALESCE(kept.category_focus,'undetermined'),${named.names}
      ${grouped?",segment.conversation_segment='conversation'":""}
    FROM signal_map_items_v1 item
    ${grouped?"JOIN signal_map_segments_v1 segment ON segment.workspace_id=$1 AND segment.map_id=$2 AND segment.root_id=item.root_id":""}
    JOIN mentions m ON m.workspace_id=$1 AND m.id=item.root_id AND m.canonical_mention_id=m.id AND m.inclusion_status='included'
    LEFT JOIN member ON member.root_id=m.id
    LEFT JOIN root_rights rights ON rights.root_id=m.id
    LEFT JOIN signal_map_attributes_v1 kept ON kept.map_id=$2 AND kept.root_id=m.id
    ${named.join}
    WHERE item.workspace_id=$1 AND item.map_id=$2 ${roots?"AND item.root_id=ANY($8::uuid[])":""}`,
    [
      workspace,
      map.base_map_id,
      map.round_id,
      map.policy.approval,
      ...edits.pairs(map.merged),
      map.catalog.filter((t) => !map.merged.has(t.topic_key)).map((t) => t.topic_key),
      ...(roots ? [roots,delta.slot] : []),
    ],
  );
  if(grouped)await moveOverview(client,workspace,slot,grouped,roots??null,false);
  return "built";
}

export async function requestTopicFacts(client: Client, workspace: string) {
  await client.query(
    `INSERT INTO signal_map_refresh_queue AS q(workspace_id,reason) VALUES($1,'membership')
    ON CONFLICT(workspace_id,reason) DO UPDATE SET revision=q.revision+1,changed_at=clock_timestamp()
    WHERE q.completed_revision=q.revision`,
    [workspace],
  );
}

// The listening lock serializes human corrections. Only advance the edits component of a
// matching stamp. A concurrent import, attribute refresh or rights change still forces a miss.
export async function correctTopicFact(
  client: Client,
  workspace: string,
  map: MapCut,
  prior: Stamp | null,
  change?: { root: string; remove: string; add?: string },
) {
  if (!prior) return;
  if (!prior.current) return requestTopicFacts(client, workspace);
  const updated = await client.query(
    `UPDATE signal_topic_fact_states SET edits_digest=$5,changed_at=clock_timestamp()
    WHERE workspace_id=$1 AND ${publishedMap("signal_topic_fact_states")}=$2 AND source_digest=$3 AND edits_digest=$4 RETURNING map_id`,
    [workspace, map.base_map_id, prior.source, prior.edits, await editDigest(client, workspace)],
  );
  if (!updated.rows.length) return requestTopicFacts(client, workspace);
  if (change) {
    const slot=updated.rows[0].map_id;
    if(prior.zone)await moveOverview(client,workspace,slot,prior.zone,[change.root],true);
    await client.query(
      `UPDATE signal_topic_facts f SET topic_keys=ARRAY(
      SELECT DISTINCT key FROM unnest(array_append(f.topic_keys,$5::text)) key
        WHERE key IS NOT NULL AND key<>$4 ORDER BY key)
    WHERE workspace_id=$1 AND map_id=$2 AND root_id=$3`,
      [workspace, updated.rows[0].map_id, change.root, change.remove, change.add ?? null],
    );
    if(prior.zone)await moveOverview(client,workspace,slot,prior.zone,[change.root],false);
  }
}
