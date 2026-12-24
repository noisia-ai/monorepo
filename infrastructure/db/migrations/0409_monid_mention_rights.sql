-- Keep the old license, bindings and run seals intact for audit. Only the
-- current connection follows the successor. An old attempt cannot reuse it.
DO $upgrade$
DECLARE
  old_license signal_licensing_policies%ROWTYPE;
  old_binding signal_provenance_policy_bindings%ROWTYPE;
  rights constant text[] := ARRAY['client-mention-list','client-text-or-excerpt','internal-qa'];
  license_id uuid;
  binding_id_new uuid;
  version_new integer;
  digest_new text;
BEGIN
  FOR old_license IN
    SELECT l.* FROM signal_licensing_policies l
    WHERE l.policy_key='monid-license' AND l.status='active'
      AND (SELECT count(*) FROM signal_licensing_policy_usages u
           WHERE u.licensing_policy_id=l.id AND u.workspace_id=l.workspace_id
             AND u.usage_purpose=ANY(rights) AND u.decision='allowed') < cardinality(rights)
    ORDER BY l.workspace_id FOR UPDATE
  LOOP
    SELECT max(policy_version)+1 INTO version_new FROM signal_licensing_policies
      WHERE workspace_id=old_license.workspace_id AND policy_key=old_license.policy_key;
    digest_new := 'sha256:' || encode(sha256(convert_to(
      '0409-monid-mention-rights:' || old_license.definition_hash, 'UTF8')), 'hex');
    INSERT INTO signal_licensing_policies(organization_id,workspace_id,policy_key,policy_version,
      approval_evidence_hash,definition_hash,created_by_user_id,effective_from,effective_to,creation_idempotency_key)
    VALUES(old_license.organization_id,old_license.workspace_id,old_license.policy_key,version_new,
      digest_new,digest_new,old_license.created_by_user_id,old_license.effective_from,old_license.effective_to,digest_new)
    RETURNING id INTO license_id;

    INSERT INTO signal_licensing_policy_usages(workspace_id,licensing_policy_id,usage_purpose,decision)
      SELECT workspace_id,license_id,usage_purpose,decision FROM signal_licensing_policy_usages
        WHERE licensing_policy_id=old_license.id AND workspace_id=old_license.workspace_id
          AND NOT (usage_purpose=ANY(rights))
      UNION ALL
      SELECT old_license.workspace_id,license_id,unnest(rights),'allowed';
    UPDATE signal_licensing_policies SET definition_hash=signal_licensing_policy_definition_hash(id)
      WHERE id=license_id;
    UPDATE signal_licensing_policies SET status='retired',
      effective_to=greatest(effective_from,least(now(),effective_to)) WHERE id=old_license.id;
    UPDATE signal_licensing_policies SET status='active',
      approved_by_user_id=old_license.approved_by_user_id,approved_at=now() WHERE id=license_id;

    FOR old_binding IN
      SELECT * FROM signal_provenance_policy_bindings
      WHERE workspace_id=old_license.workspace_id AND licensing_policy_id=old_license.id
        AND status='active' ORDER BY id FOR UPDATE
    LOOP
      SELECT max(binding_version)+1 INTO version_new FROM signal_provenance_policy_bindings
        WHERE workspace_id=old_binding.workspace_id AND data_source_id=old_binding.data_source_id
          AND import_batch_id IS NOT DISTINCT FROM old_binding.import_batch_id;
      digest_new := 'sha256:' || encode(sha256(convert_to(concat_ws(chr(31),
        'signal-provenance-policy-binding-v1', old_binding.workspace_id::text, old_binding.data_source_id::text,
        coalesce(old_binding.import_batch_id::text,'∅'), version_new::text, old_binding.quality_policy_id::text,
        old_binding.retention_policy_id::text, license_id::text), 'UTF8')), 'hex');
      UPDATE signal_provenance_policy_bindings SET status='retired',
        effective_to=greatest(effective_from,least(now(),effective_to)) WHERE id=old_binding.id;
      INSERT INTO signal_provenance_policy_bindings(workspace_id,data_source_id,import_batch_id,binding_version,
        status,quality_policy_id,retention_policy_id,licensing_policy_id,definition_hash,created_by_user_id,
        activated_by_user_id,activated_at,effective_from,effective_to,creation_idempotency_key)
      VALUES(old_binding.workspace_id,old_binding.data_source_id,old_binding.import_batch_id,version_new,
        'active',old_binding.quality_policy_id,old_binding.retention_policy_id,license_id,digest_new,
        old_binding.created_by_user_id,old_binding.activated_by_user_id,now(),
        old_binding.effective_from,old_binding.effective_to,digest_new)
      RETURNING id INTO binding_id_new;
      UPDATE signal_connector_connections SET binding_id=binding_id_new,rights_hash=digest_new
        WHERE workspace_id=old_binding.workspace_id AND data_source_id=old_binding.data_source_id
          AND binding_id=old_binding.id AND rights_hash=old_binding.definition_hash;
    END LOOP;
  END LOOP;
END;
$upgrade$;
