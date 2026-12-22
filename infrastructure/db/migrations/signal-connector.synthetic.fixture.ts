import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { seed } from "./signal-import-finalization.synthetic.fixture";
import {
  signalQualityPolicyDefinitionHashV1,
  signalRetentionPolicyDefinitionHashV1,
  signalProvenancePolicyBindingDefinitionHashV1,
} from "@noisia/query-engine";
const sha = (value: string) => "sha256:" + createHash("sha256").update(value).digest("hex");

export async function seedConnector(
  client: PoolClient,
  account: string,
  continuous: boolean | "unreviewed" = false,
  provider: "monid" | "sentione" = "sentione",
) {
  const monid = provider === "monid";
  await client.query("BEGIN");
  const fixture = await seed(client);
  const { workspace, organization, actor, brand } = fixture;
  const source = randomUUID(),
    quality = randomUUID(),
    retention = randomUUID(),
    license = randomUUID();
  await client.query(
    `INSERT INTO data_sources(id,workspace_id,organization_id,brand_id,source_type,provider,
    connection_method,name,source_contract_version,status,visibility)
    VALUES($1,$2,$3,$4,'social-listening',$5,$6,'Synthetic connector',
      'signal-data-source-connector-v1','active','internal')`,
    [source, workspace, organization, brand, provider, monid ? "api" : "csv"],
  );

  const qualityHash = signalQualityPolicyDefinitionHashV1({
    workspace_id: workspace,
    policy_key: "h1-quality",
    policy_version: 1,
    min_quality_score: null,
    required_quality_flags: [],
    forbidden_quality_flags: [],
    canonical_root_disposition: "evaluate",
  });
  const retentionHash = signalRetentionPolicyDefinitionHashV1({
    workspace_id: workspace,
    policy_key: "h1-retention",
    policy_version: 1,
    retention_state: "allowed",
    retention_mode: "indefinite",
    retain_until: null,
    expiry_action: "block_use",
    approval_evidence_hash: sha("retention approval"),
  });
  const bindingHash = signalProvenancePolicyBindingDefinitionHashV1({
    workspace_id: workspace,
    data_source_id: source,
    import_batch_id: null,
    binding_version: 1,
    quality_policy_id: quality,
    retention_policy_id: retention,
    licensing_policy_id: license,
  });
  await client.query(
    `INSERT INTO signal_quality_policies(id,organization_id,workspace_id,policy_key,policy_version,
    status,definition_hash,created_by_user_id,activated_by_user_id,activated_at,creation_idempotency_key)
    VALUES($1,$2,$3,'h1-quality',1,'active',$4,$5,$5,now(),$4)`,
    [quality, organization, workspace, qualityHash, actor],
  );
  await client.query(
    `INSERT INTO signal_retention_policies(id,organization_id,workspace_id,policy_key,
    policy_version,status,retention_state,retention_mode,expiry_action,approval_evidence_hash,
    definition_hash,created_by_user_id,approved_by_user_id,approved_at,creation_idempotency_key)
    VALUES($1,$2,$3,'h1-retention',1,'active','allowed','indefinite','block_use',$4,$5,$6,$6,now(),$5)`,
    [retention, organization, workspace, sha("retention approval"), retentionHash, actor],
  );
  await client.query(
    `INSERT INTO signal_licensing_policies(id,organization_id,workspace_id,policy_key,
    policy_version,status,approval_evidence_hash,definition_hash,created_by_user_id,
    approved_by_user_id,approved_at,creation_idempotency_key)
    VALUES($1,$2,$3,'h1-license',1,'draft',$4,$5,$6,NULL,NULL,$5)`,
    [license, organization, workspace, sha("license approval"), sha("license"), actor],
  );
  await client.query(
    `INSERT INTO signal_licensing_policy_usages(workspace_id,licensing_policy_id,usage_purpose,decision)
    VALUES($1,$2,'client-derived-metrics','allowed'),($1,$2,'client-mention-list','allowed'),
    ($1,$2,'client-text-or-excerpt','allowed'),($1,$2,'llm-processing','allowed')`,
    [workspace, license],
  );
  await client.query(
    `UPDATE signal_licensing_policies SET
    definition_hash=signal_licensing_policy_definition_hash(id) WHERE id=$1`,
    [license],
  );
  await client.query(
    `UPDATE signal_licensing_policies SET status='active',
    approved_by_user_id=$2, approved_at=now() WHERE id=$1`,
    [license, actor],
  );
  await client.query(
    `INSERT INTO signal_provenance_policy_bindings(workspace_id,data_source_id,binding_version,
    status,quality_policy_id,retention_policy_id,licensing_policy_id,definition_hash,created_by_user_id,
    activated_by_user_id,activated_at,creation_idempotency_key)
    VALUES($1,$2,1,'active',$3,$4,$5,$6,$7,$7,now(),$6)`,
    [workspace, source, quality, retention, license, bindingHash, actor],
  );
  const revision = continuous ? randomUUID() : null;
  if (revision) {
    const engagement = randomUUID();
    await client.query("INSERT INTO brand_engagements(id,brand_id,kind,title) VALUES($1,$2,'brand_report','Daily')", [
      engagement,
      brand,
    ]);
    await client.query(
      `INSERT INTO brand_engagement_brief_revisions(id,engagement_id,revision,template_key,template_version,answers,content_digest,provenance)
      VALUES($1,$2,1,'daily',1,$3,$4,'human')`,
      [revision, engagement, { comments: ["yes"], top_posts: "2", comments_per_post: "7" }, sha("brief")],
    );
    await client.query(
      "UPDATE brand_engagements SET status='approved',approved_revision=1,approved_at=now(),approved_by_user_id=$2 WHERE id=$1",
      [engagement, actor],
    );
  }
  const query = randomUUID(),
    plan = randomUUID(),
    profile = randomUUID(),
    slot = randomUUID();
  await client.query(
    `INSERT INTO brand_os_profiles(id,organization_id,brand_id,name,status,version,metadata)
    VALUES($1,$2,$3,'Synthetic','active',1,jsonb_build_object('snapshot_hash',$4::text))`,
    [profile, organization, brand, sha("profile")],
  );
  await client.query(
    `INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
    VALUES($1,$2,'reconcile-acquisition-plan',$3,$3,'in_progress')`,
    [workspace, actor, sha("plan")],
  );
  await client.query(
    `INSERT INTO signal_acquisition_plans(id,workspace_id,plan_version,status,brand_os_profile_id,
    brand_os_profile_version,brand_os_digest,identity_catalog_digest,draft_digest,created_by_user_id,creation_idempotency_key,request_digest)
    VALUES($1,$2,1,'draft',$3,1,$4,$5,$5,$6,$5,$5)`,
    [plan, workspace, profile, sha("profile"), sha("plan"), actor],
  );
  await client.query(
    `INSERT INTO signal_acquisition_slots(id,workspace_id,plan_id,slot_key,slot_version,scope,entity_type,entity_id,
    entity_revision_digest,label,desired_state,position,definition_hash,created_by_user_id)
    VALUES($1,$2,$3,'primary-brand',1,'primary_brand','brand',$4,$5,'Synthetic','active',1,$5,$6)`,
    [slot, workspace, plan, brand, sha("slot"), actor],
  );
  await client.query(
    `INSERT INTO signal_governance_control_operations(workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
    VALUES($1,$2,'create-acquisition-query',$3,$3,'in_progress')`,
    [workspace, actor, sha("query")],
  );
  await client.query(
    `INSERT INTO signal_acquisition_query_versions(id,workspace_id,plan_id,slot_id,query_key,query_version,
    data_source_id,provider_key,provider_syntax_version,provider_schema_version,query_text_private,structured_terms,query_hash,
    definition_hash,cadence,default_period_start,default_period_end,timezone,status,effective_from,origin_kind,created_by_user_id,origin_reference_id,
    creation_idempotency_key,request_digest) VALUES($1,$2,$3,$4,$5,1,$6,$13,$14,$15,'synthetic',
    '{}',$7,$7,$9,current_date-30,current_date-$10::integer,'UTC',$11,now(),'operator',$8,$12,$7,$7)`,
    [
      query,
      workspace,
      plan,
      slot,
      "query-sha256-" + sha("q").slice(7),
      source,
      sha("query"),
      actor,
      continuous ? "manual" : "daily",
      continuous ? 3 : 0,
      continuous === true ? "draft" : "current",
      revision,
      provider,
      monid ? "keyword-v1" : "lql-v2",
      monid ? "monid-v1" : "sentione-listen-v2",
    ],
  );
  if (continuous === true) {
    const op = randomUUID();
    await client.query(
      `INSERT INTO signal_governance_control_operations(id,workspace_id,actor_user_id,action,request_digest,idempotency_key,status)
      VALUES($1,$2,$3,'review-acquisition-query',$4,$4,'in_progress')`,
      [op, workspace, actor, sha("review")],
    );
    await client.query(
      `INSERT INTO signal_acquisition_query_review_events(workspace_id,query_version_id,operation_id,decision,
      evidence,evidence_hash,decided_by_user_id,event_hash) VALUES ($1,$2,$3,'approved','ok',$4,$5,$4)`,
      [workspace, query, op, sha("ok"), actor],
    );
    await client.query("UPDATE signal_acquisition_query_versions SET status='current' WHERE id=$1", [query]);
  }
  await client.query(
    `UPDATE signal_acquisition_plans SET status='current',definition_hash=draft_digest,
    effective_from=now(),promoted_at=now(),promoted_by_user_id=$2 WHERE id=$1`,
    [plan, actor],
  );
  await client.query(
    `INSERT INTO signal_connector_accounts(id,provider,account_key,credential_fingerprint,active,
    cycle_start,cycle_end,request_limit,delivery_limit,byte_limit,window_limit,parallelism,page_micro_usd,
    tranche_micro_usd,tariff_revision) VALUES($1,$4,$2,$3,true,now()-interval '1 day',now()+interval '1 day',
    100,10000,1000000000,100,2,$5,$6,1)`,
    [account, randomUUID(), sha(account).slice(7), provider, monid ? 1000 : 1, monid ? 7200 : 1],
  );
  await client.query(
    `INSERT INTO signal_connector_connections(workspace_id,organization_id,brand_id,account_id,data_source_id,
    query_id,binding_id,rights_hash,project_ref,coverage_verified,active,expires_at,revision)
    SELECT $1,$2,$3,$4,$5,$6,id,definition_hash,$7,true,true,now()+interval '1 day',1 FROM signal_provenance_policy_bindings
    WHERE workspace_id=$1 AND data_source_id=$5`,
    [workspace, organization, brand, account, source, query, monid ? "tiktok" : "123"],
  );
  if (monid && !continuous)
    await client.query(
      `UPDATE signal_connector_connections SET filters='{"comments":{"topPosts":1,"perPost":1}}' WHERE query_id=$1`,
      [query],
    );
  await client.query("COMMIT");
  return { fixture, query, source, workspace, organization, actor, brand };
}
