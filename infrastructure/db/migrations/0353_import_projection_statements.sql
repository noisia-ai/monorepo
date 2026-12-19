SET lock_timeout='5s';

-- Existing INSERT invalidations already use transition tables. On revisions,
-- lock once per workspace, retain every policy and refresh only changed roots.
CREATE FUNCTION refresh_import_mention_projections_v1() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE w uuid;
BEGIN
 FOR w IN SELECT DISTINCT n.workspace_id FROM updated_mentions n JOIN prior_mentions o USING(id)
   WHERE n.text_clean IS DISTINCT FROM o.text_clean ORDER BY 1 LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended('mass-study-policy:'||w::text,0));
   WITH changed AS MATERIALIZED (
     SELECT n.id,n.text_clean FROM updated_mentions n JOIN prior_mentions o USING(id)
     WHERE n.workspace_id=w AND n.text_clean IS DISTINCT FROM o.text_clean
   ), policies AS MATERIALIZED (
     SELECT revision,lexicon_terms FROM signal_mass_labeling_study_policies WHERE workspace_id=w
     UNION ALL SELECT 0,signal_mass_labeling_default_lexicon_v1(w)
   )
   UPDATE signal_mass_labeling_category_matches c
   SET matched=signal_mass_labeling_category_matches_v1(m.text_clean,p.lexicon_terms)
   FROM changed m CROSS JOIN policies p
   WHERE c.workspace_id=w AND c.root_id=m.id AND c.policy_revision=p.revision;
 END LOOP;
 UPDATE signal_mass_labeling_root_segments s SET hashtag_only=signal_mass_labeling_r13_hashtags_v1(n.text_clean)
 FROM updated_mentions n JOIN prior_mentions o USING(id)
 WHERE n.text_clean IS DISTINCT FROM o.text_clean AND s.workspace_id=n.workspace_id AND s.root_id=n.id;
 FOR w IN SELECT DISTINCT n.workspace_id FROM updated_mentions n JOIN prior_mentions o USING(id)
   WHERE n.canonical_mention_id IS DISTINCT FROM o.canonical_mention_id ORDER BY 1 LOOP
   PERFORM queue_signal_semantic_review_projection_refresh_v1(w,NULL,'canonical_merge_changed',true);
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION refresh_import_mention_projections_v1() FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION refresh_import_mention_projections_v1() FROM %I',r);
  END IF;
 END LOOP;
END $$;
DROP TRIGGER mass_labeling_category_text ON mentions;
DROP TRIGGER mass_labeling_serving_text ON mentions;
DROP TRIGGER trg_semantic_review_projection_canonical_merge ON mentions;
CREATE TRIGGER mass_labeling_serving_text AFTER UPDATE ON mentions
 REFERENCING OLD TABLE AS prior_mentions NEW TABLE AS updated_mentions
 FOR EACH STATEMENT EXECUTE FUNCTION refresh_import_mention_projections_v1();

-- Preserve 0061's transaction key and eligibility semantics. Each statement
-- contributes the full counts/date range, with one representative transition.
CREATE OR REPLACE FUNCTION invalidate_signal_population_membership_change()
RETURNS trigger LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE
  changes text;
  transition_key text;
  scope_row record;
  target_watermark_id uuid;
  prior_eligible boolean;
  next_eligible boolean;
BEGIN
  -- Only the transition relations declared for the current operation exist.
  -- All three fragments are constant, independent of imported values.
  changes := CASE TG_OP
    WHEN 'INSERT' THEN $q$
      SELECT workspace_id,population_id,mention_id,true AS added
      FROM next_members WHERE membership_status='included' AND removed_at IS NULL
    $q$
    WHEN 'DELETE' THEN $q$
      SELECT workspace_id,population_id,mention_id,false AS added
      FROM prior_members WHERE membership_status='included' AND removed_at IS NULL
    $q$
    WHEN 'UPDATE' THEN $q$
      SELECT n.workspace_id,n.population_id,n.mention_id,
        (n.membership_status='included' AND n.removed_at IS NULL) AS added
      FROM next_members n JOIN prior_members o USING(id)
      WHERE n.membership_reason IS DISTINCT FROM 'population_pointer_replaced'
        AND (n.membership_status='included' AND n.removed_at IS NULL)
         <> (o.membership_status='included' AND o.removed_at IS NULL)
    $q$
  END;
  FOR scope_row IN EXECUTE $q$
    WITH changed AS ($q$ || changes || $q$)
    SELECT c.workspace_id,c.population_id,d.version,d.definition_hash,
      min(c.mention_id::text) FILTER(WHERE c.added) AS first_added,
      min(c.mention_id::text) FILTER(WHERE NOT c.added) AS first_removed,
      min((m.published_at AT TIME ZONE w.timezone)::date) AS first_day,
      max((m.published_at AT TIME ZONE w.timezone)::date) AS last_day,
      count(*) FILTER(WHERE c.added) AS added,
      count(*) FILTER(WHERE NOT c.added) AS removed
    FROM changed c
    JOIN signal_population_definitions d ON d.workspace_id=c.workspace_id AND d.id=c.population_id
    JOIN signal_workspaces w ON w.id=c.workspace_id
    LEFT JOIN mentions m ON m.id=c.mention_id AND m.workspace_id=c.workspace_id
    GROUP BY c.workspace_id,c.population_id,d.version,d.definition_hash
    ORDER BY c.workspace_id,c.population_id
  $q$ LOOP
    next_eligible := scope_row.added > 0;
    prior_eligible := NOT next_eligible;
    UPDATE metric_materializations materialization
    SET materialization_state = CASE
          WHEN materialization.materialization_state = 'not_available'
            THEN materialization.materialization_state
          ELSE 'stale'
        END,
        stale_after = LEAST(COALESCE(materialization.stale_after, now()), now())
    WHERE materialization.workspace_id = scope_row.workspace_id
      AND materialization.study_corpus_id IS NULL
      AND materialization.population_id = scope_row.population_id;

    UPDATE signal_interpretation_freshness freshness
    SET state = CASE WHEN freshness.state = 'not_available' THEN freshness.state ELSE 'stale' END,
        reason = CASE
          WHEN freshness.state = 'not_available' THEN freshness.reason
          ELSE 'population_membership_changed'
        END,
        updated_at = now()
    WHERE freshness.workspace_id = scope_row.workspace_id
      AND freshness.data_scope->>'population_id' = scope_row.population_id::text;

    SELECT watermark.id
    INTO target_watermark_id
    FROM signal_data_watermarks watermark
    WHERE watermark.workspace_id = scope_row.workspace_id
      AND watermark.study_corpus_id IS NULL
      AND watermark.population_id = scope_row.population_id
    ORDER BY watermark.accepted_at DESC, watermark.id DESC
    LIMIT 1;

    -- A population that has never accepted data has no materialized state to
    -- refresh. Once a watermark exists, every eligibility transition becomes a
    -- durable invalidation for the existing refresh worker.
    IF target_watermark_id IS NOT NULL THEN
      transition_key := 'sha256:' || encode(sha256(convert_to(concat_ws(':',
        'population-membership-v1',
        scope_row.workspace_id::text,
        scope_row.population_id::text,
        scope_row.version::text,
        scope_row.definition_hash,
        txid_current()::text
      ), 'UTF8')), 'hex');

      INSERT INTO signal_data_invalidations (
        workspace_id, study_corpus_id, population_id, data_watermark_id,
        source_key, idempotency_key, reason, affected_from, affected_through,
        scope
      ) VALUES (
        scope_row.workspace_id, NULL, scope_row.population_id, target_watermark_id,
        'operational-population-membership', transition_key,
        'operational_population_membership_changed', scope_row.first_day, scope_row.last_day,
        jsonb_build_object(
          'kind', 'governed_population',
          'population_id', scope_row.population_id,
          'population_version', scope_row.version,
          'population_definition_hash', scope_row.definition_hash,
          'mention_id', coalesce(scope_row.first_added,scope_row.first_removed),
          'eligible_before', prior_eligible,
          'eligible_after', next_eligible,
          'eligible_removed_count', scope_row.removed,
          'eligible_added_count', scope_row.added,
          'deleted_count', CASE WHEN TG_OP='DELETE' THEN scope_row.removed ELSE 0 END,
          'transition', CASE
            WHEN TG_OP = 'DELETE' THEN 'deleted'
            WHEN next_eligible THEN 'included'
            ELSE 'excluded'
          END
        )
      ) ON CONFLICT (idempotency_key) DO UPDATE SET
        affected_from = CASE
          WHEN signal_data_invalidations.affected_from IS NULL THEN EXCLUDED.affected_from
          WHEN EXCLUDED.affected_from IS NULL THEN signal_data_invalidations.affected_from
          ELSE LEAST(signal_data_invalidations.affected_from, EXCLUDED.affected_from)
        END,
        affected_through = CASE
          WHEN signal_data_invalidations.affected_through IS NULL THEN EXCLUDED.affected_through
          WHEN EXCLUDED.affected_through IS NULL THEN signal_data_invalidations.affected_through
          ELSE GREATEST(signal_data_invalidations.affected_through, EXCLUDED.affected_through)
        END,
        scope = signal_data_invalidations.scope || jsonb_build_object(
          'eligible_removed_count',
            COALESCE((signal_data_invalidations.scope->>'eligible_removed_count')::int, 0)
            + COALESCE((EXCLUDED.scope->>'eligible_removed_count')::int, 0),
          'eligible_added_count',
            COALESCE((signal_data_invalidations.scope->>'eligible_added_count')::int, 0)
            + COALESCE((EXCLUDED.scope->>'eligible_added_count')::int, 0),
          'deleted_count',
            COALESCE((signal_data_invalidations.scope->>'deleted_count')::int, 0)
            + COALESCE((EXCLUDED.scope->>'deleted_count')::int, 0)
        );
    END IF;

  END LOOP;
  RETURN NULL;
END $$;

DROP TRIGGER trg_signal_population_membership_invalidation ON signal_population_memberships;
CREATE TRIGGER trg_signal_population_membership_invalidation AFTER INSERT ON signal_population_memberships
 REFERENCING NEW TABLE AS next_members FOR EACH STATEMENT
 EXECUTE FUNCTION invalidate_signal_population_membership_change();
CREATE TRIGGER trg_population_membership_removed AFTER DELETE ON signal_population_memberships
 REFERENCING OLD TABLE AS prior_members FOR EACH STATEMENT
 EXECUTE FUNCTION invalidate_signal_population_membership_change();
CREATE TRIGGER trg_population_membership_updated AFTER UPDATE ON signal_population_memberships
 REFERENCING OLD TABLE AS prior_members NEW TABLE AS next_members FOR EACH STATEMENT
 EXECUTE FUNCTION invalidate_signal_population_membership_change();

-- Retain the 0291 locks, predicates, admission fences and digest refresh.
CREATE OR REPLACE FUNCTION reconcile_signal_workspace_import_completion_v1()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE population record;
DECLARE semantic_contract boolean;
DECLARE locked_pointer uuid;
DECLARE pointer_attempt integer;
BEGIN
  IF NEW.status<>'completed' OR OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;
  -- Same first row lock as promote_signal_workspace_population. A promotion
  -- deletes/reinserts the pointer; retry a fresh statement if the old row vanished
  -- while waiting (REPEATABLE READ instead raises its native 40001).
  PERFORM pg_advisory_xact_lock(hashtextextended('workspace-import-completion:'||NEW.workspace_id::text,0));
  FOR pointer_attempt IN 1..8 LOOP
    SELECT id INTO locked_pointer FROM signal_workspace_population_pointers
      WHERE workspace_id=NEW.workspace_id AND purpose='operational' FOR UPDATE;
    EXIT WHEN FOUND;
    EXIT WHEN NOT EXISTS(SELECT 1 FROM signal_workspace_population_pointers
      WHERE workspace_id=NEW.workspace_id AND purpose='operational');
    IF pointer_attempt=8 THEN
      RAISE EXCEPTION 'workspace_import_population_changed' USING ERRCODE='40001';
    END IF;
  END LOOP;
  -- Share the existing creation locks before locking definitions: a draft
  -- cannot appear between the lock query and the population cursor.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.workspace_id::text||':primary-brand-semantic-v2',0));
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws(':','attributable-semantic-base-v1',NEW.workspace_id::text),0));
  -- Lock definitions only after the pointer. The following population query is
  -- a new statement, so a completion that waited never uses a stale list.
  PERFORM definition.id FROM signal_workspace_population_pointers pointer
    JOIN signal_population_definitions definition ON definition.id=pointer.population_id
    WHERE pointer.id=locked_pointer FOR UPDATE OF definition;
  PERFORM id FROM signal_population_definitions WHERE workspace_id=NEW.workspace_id
    AND status='draft' AND definition->>'contract_version' IN (
      'signal-operational-primary-brand-semantic-v2','signal-operational-attributable-semantic-v1')
    ORDER BY id FOR UPDATE;
  PERFORM set_config('noisia.import_bulk_reconcile','on',true);
  -- New batches are absent from table statistics. Two unindexed CTE scans
  -- can turn into a nested loop over 99k x 99k rows. Build the common roots
  -- once and give both sides an indexed, analyzed key before reconciliation.
  -- A transaction can complete more than one import, so reset only our scratch.
  CREATE TEMP TABLE IF NOT EXISTS import_0353_roots(
    id uuid PRIMARY KEY, inclusion_status text, quality_score integer, published_at timestamptz
  ) ON COMMIT DROP;
  CREATE TEMP TABLE IF NOT EXISTS import_0353_attributed(mention_id uuid PRIMARY KEY) ON COMMIT DROP;
  TRUNCATE pg_temp.import_0353_roots;
  INSERT INTO pg_temp.import_0353_roots
      SELECT mention.id,mention.inclusion_status,mention.quality_score,mention.published_at
      FROM signal_mention_import_memberships membership
      JOIN mentions mention ON mention.id=membership.mention_id AND mention.workspace_id=NEW.workspace_id
        AND mention.canonical_mention_id=mention.id
      WHERE membership.import_batch_id=NEW.id AND membership.workspace_id=NEW.workspace_id;
  ANALYZE pg_temp.import_0353_roots;
  -- Iterate populations (normally one active bridge and at most two drafts),
  -- never the potentially 100K roots. Draft contracts remain unpromoted.
  FOR population IN
    SELECT definition.*,workspace.brand_id,'operational'::text reconcile_kind
    FROM signal_workspace_population_pointers pointer
    JOIN signal_population_definitions definition
      ON definition.id=pointer.population_id AND definition.workspace_id=pointer.workspace_id
    JOIN signal_workspaces workspace ON workspace.id=definition.workspace_id
    WHERE pointer.workspace_id=NEW.workspace_id AND pointer.purpose='operational'
      AND definition.status='active'
    UNION ALL
    SELECT definition.*,workspace.brand_id,'semantic'::text reconcile_kind
    FROM signal_population_definitions definition
    JOIN signal_workspaces workspace ON workspace.id=definition.workspace_id
    WHERE definition.workspace_id=NEW.workspace_id AND definition.population_key='primary-brand-operational'
      AND definition.purpose='operational' AND definition.status='draft'
      AND definition.definition->>'contract_version'='signal-operational-primary-brand-semantic-v2'
    UNION ALL
    SELECT definition.*,workspace.brand_id,'attributable'::text reconcile_kind
    FROM signal_population_definitions definition
    JOIN signal_workspaces workspace ON workspace.id=definition.workspace_id
    WHERE definition.workspace_id=NEW.workspace_id AND definition.status='draft'
      AND definition.definition->>'contract_version'='signal-operational-attributable-semantic-v1'
  LOOP
    semantic_contract:=COALESCE(population.definition->>'contract_version'
      ='signal-operational-primary-brand-semantic-v2',false);
    TRUNCATE pg_temp.import_0353_attributed;
    INSERT INTO pg_temp.import_0353_attributed(mention_id)
      SELECT DISTINCT attribution.mention_id
      FROM signal_mention_attributions attribution JOIN pg_temp.import_0353_roots roots ON roots.id=attribution.mention_id
      WHERE attribution.workspace_id=NEW.workspace_id AND (
        (population.reconcile_kind='operational' AND NOT semantic_contract
          AND attribution.attribution_basis='source_intent' AND attribution.review_status='approved'
          AND attribution.scope=ANY(population.allowed_scopes))
        OR ((population.reconcile_kind='semantic' OR (population.reconcile_kind='operational' AND semantic_contract))
          AND attribution.attribution_basis='mention_semantic' AND attribution.is_current
          AND attribution.review_status='approved' AND attribution.eligibility_status='eligible'
          AND attribution.scope='primary_brand' AND attribution.entity_type='brand'
          AND attribution.entity_id=population.brand_id)
        OR (population.reconcile_kind='attributable' AND attribution.attribution_basis='mention_semantic'
          AND attribution.is_current AND attribution.review_status='approved'
          AND attribution.eligibility_status='eligible'
          AND attribution.scope IN ('primary_brand','competitor','category','reference')
          AND signal_population_policy_entity_is_governed_v1(NEW.workspace_id,
            attribution.scope,attribution.entity_type,attribution.entity_id))
      );
    ANALYZE pg_temp.import_0353_attributed;
    WITH decisions AS (
      SELECT roots.*,
        CASE WHEN population.reconcile_kind='operational' THEN
          roots.inclusion_status=population.acceptance_status
          AND (population.min_quality_score IS NULL OR COALESCE(roots.quality_score,0)>=population.min_quality_score)
          AND (population.period_start IS NULL OR roots.published_at::date>=population.period_start)
          AND (population.period_end IS NULL OR roots.published_at::date<=population.period_end)
          AND attributed.mention_id IS NOT NULL
        ELSE roots.inclusion_status='included' AND attributed.mention_id IS NOT NULL END eligible
      FROM pg_temp.import_0353_roots roots LEFT JOIN pg_temp.import_0353_attributed attributed ON attributed.mention_id=roots.id
    )
    INSERT INTO signal_population_memberships(population_id,workspace_id,mention_id,
      membership_status,membership_reason,effective_at,removed_at)
    SELECT population.id,NEW.workspace_id,decision.id,
      CASE WHEN eligible THEN 'included' ELSE 'excluded' END,
      CASE WHEN population.reconcile_kind='attributable' THEN
        CASE WHEN eligible THEN 'semantic_attributable_approved_eligible_v1' ELSE 'semantic_attributable_not_eligible_v1' END
      WHEN population.reconcile_kind='semantic' THEN
        CASE WHEN eligible THEN 'semantic_primary_brand_approved_eligible_v2'
          WHEN inclusion_status<>'included' THEN 'mention_acceptance_not_eligible' ELSE 'semantic_assertion_not_eligible' END
      ELSE CASE
        WHEN eligible AND semantic_contract THEN 'semantic_primary_brand_approved_eligible_v2'
        WHEN eligible THEN 'governed_operational_population_v1'
        WHEN inclusion_status<>population.acceptance_status THEN 'mention_acceptance_not_eligible'
        WHEN population.min_quality_score IS NOT NULL AND COALESCE(quality_score,0)<population.min_quality_score THEN 'quality_not_eligible'
        WHEN population.period_start IS NOT NULL AND published_at::date<population.period_start THEN 'period_not_eligible'
        WHEN population.period_end IS NOT NULL AND published_at::date>population.period_end THEN 'period_not_eligible'
        WHEN semantic_contract THEN 'semantic_assertion_not_eligible' ELSE 'scope_or_review_not_eligible' END END,
      now(),CASE WHEN eligible THEN NULL ELSE now() END
    FROM decisions decision
    WHERE population.reconcile_kind='operational' OR eligible OR EXISTS(
      SELECT 1 FROM signal_population_memberships prior WHERE prior.population_id=population.id AND prior.mention_id=decision.id)
    ON CONFLICT(population_id,mention_id) DO UPDATE SET
      workspace_id=EXCLUDED.workspace_id,membership_status=EXCLUDED.membership_status,
      membership_reason=EXCLUDED.membership_reason,
      effective_at=CASE WHEN signal_population_memberships.membership_status IS DISTINCT FROM EXCLUDED.membership_status
        THEN now() ELSE signal_population_memberships.effective_at END,
      removed_at=EXCLUDED.removed_at;

    -- 0073 also retires prior draft memberships when a former root is no longer
    -- canonical. Operational and primary-brand candidate helpers simply skip it.
    IF population.reconcile_kind='attributable' THEN
      UPDATE signal_population_memberships prior SET membership_status='excluded',
        membership_reason='canonical_identity_changed_v1',removed_at=now()
      WHERE prior.population_id=population.id AND prior.mention_id IN (
        SELECT membership.mention_id FROM signal_mention_import_memberships membership
        WHERE membership.import_batch_id=NEW.id AND membership.workspace_id=NEW.workspace_id
          AND NOT EXISTS(SELECT 1 FROM mentions mention WHERE mention.id=membership.mention_id
            AND mention.workspace_id=NEW.workspace_id AND mention.canonical_mention_id=mention.id))
        AND (prior.membership_status<>'excluded' OR prior.removed_at IS NULL);
    END IF;
  END LOOP;
  PERFORM set_config('noisia.import_bulk_reconcile','off',true);
  PERFORM refresh_signal_operational_bridge_membership_digest_v1(NEW.workspace_id);
  FOR population IN SELECT id,definition->>'contract_version' contract_version
    FROM signal_population_definitions WHERE workspace_id=NEW.workspace_id AND status='draft'
      AND definition->>'contract_version' IN (
        'signal-operational-primary-brand-semantic-v2','signal-operational-attributable-semantic-v1')
  LOOP
    IF population.contract_version='signal-operational-primary-brand-semantic-v2' THEN
      PERFORM refresh_signal_semantic_candidate_membership_digest(population.id);
    ELSE
      PERFORM refresh_signal_attributable_semantic_base_digest_v1(population.id);
    END IF;
  END LOOP;
  RETURN NEW;
END; $$;

RESET lock_timeout;
