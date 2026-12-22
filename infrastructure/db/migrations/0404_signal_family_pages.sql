SET lock_timeout='5s';

-- Pages are private until their target map is atomically inserted. Each slot
-- names the original physical item, even across a chain of extensions.
CREATE TABLE signal_mass_labeling_family_pages (
 workspace_id uuid NOT NULL,
 target_id uuid NOT NULL,
 parent_id uuid NOT NULL,
 preparation_id uuid NOT NULL,
 after_ordinal integer NOT NULL CHECK(after_ordinal>=0),
 through_ordinal integer NOT NULL CHECK(through_ordinal>after_ordinal),
 ordinal_offset integer NOT NULL CHECK(ordinal_offset>=0),
 roots uuid[] NOT NULL,
 sources uuid[] NOT NULL,
 staged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(workspace_id,target_id,after_ordinal),
 FOREIGN KEY(workspace_id,parent_id) REFERENCES signal_mass_labeling_maps(workspace_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(workspace_id,preparation_id) REFERENCES signal_corpus_preparation_runs(workspace_id,id) ON DELETE RESTRICT,
 CHECK(cardinality(roots)=cardinality(sources) AND cardinality(roots)<=5000 AND target_id<>parent_id)
);
ALTER TABLE signal_mass_labeling_family_pages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_mass_labeling_family_pages FROM PUBLIC;

-- Point reads must not expand the bulk view. Locate the page by target and
-- root together, then dereference the original source at most once.
CREATE INDEX family_page_root ON signal_mass_labeling_family_pages USING gin ((ARRAY[target_id]),roots);
CREATE VIEW signal_family_slots_v1 WITH (security_invoker=true) AS
 SELECT p.workspace_id,p.target_id map_id,s.root_id,s.source_id,(p.ordinal_offset+s.position)::int ordinal
 FROM signal_mass_labeling_family_pages p
 JOIN signal_mass_labeling_maps m ON m.workspace_id=p.workspace_id AND m.id=p.target_id
   AND m.extends_map_id=p.parent_id AND m.preparation_run_id=p.preparation_id
 CROSS JOIN LATERAL unnest(p.roots,p.sources) WITH ORDINALITY s(root_id,source_id,position)
 WHERE s.source_id<>p.target_id; -- pending positions are physical child rows

CREATE VIEW signal_family_items_v1 WITH (security_invoker=true) AS
 SELECT i.workspace_id,i.map_id,i.root_id,i.ordinal,i.input_digest,i.root_fingerprint,i.chunk_index,
   i.chunk_sha256,i.text,i.candidates,i.map_id source_id FROM signal_mass_labeling_items i
 UNION ALL
 SELECT s.workspace_id,s.map_id,s.root_id,s.ordinal,i.input_digest,i.root_fingerprint,i.chunk_index,
   i.chunk_sha256,i.text,i.candidates,s.source_id
 FROM signal_family_slots_v1 s JOIN signal_mass_labeling_items i
 ON (i.workspace_id,i.map_id,i.root_id)=(s.workspace_id,s.source_id,s.root_id);

CREATE VIEW signal_family_results_v1 WITH (security_invoker=true) AS
 SELECT r.workspace_id,r.map_id,r.root_id,r.run_id,r.call_id,r.status,r.probabilities,r.error_code,r.created_at FROM signal_mass_labeling_results r
 UNION ALL
 SELECT s.workspace_id,s.map_id,s.root_id,r.run_id,r.call_id,r.status,r.probabilities,r.error_code,r.created_at
 FROM signal_family_slots_v1 s JOIN signal_mass_labeling_results r
 ON (r.workspace_id,r.map_id,r.root_id)=(s.workspace_id,s.source_id,s.root_id) WHERE r.status<>'error';

CREATE VIEW signal_family_interests_v1 WITH (security_invoker=true) AS
 SELECT r.workspace_id,r.map_id,r.interest_key,r.definition_digest,r.root_id,r.input_digest,r.probability,
   r.request_digest,r.response_digest,r.usage,r.created_by_user_id,r.created_at FROM signal_mass_labeling_study_interest_results r
 UNION ALL
 SELECT s.workspace_id,s.map_id,r.interest_key,r.definition_digest,s.root_id,r.input_digest,r.probability,
   r.request_digest,r.response_digest,r.usage,r.created_by_user_id,r.created_at
 FROM signal_family_slots_v1 s JOIN signal_mass_labeling_study_interest_results r
 ON (r.workspace_id,r.map_id,r.root_id)=(s.workspace_id,s.source_id,s.root_id);

CREATE VIEW signal_family_segments_v1 WITH (security_invoker=true) AS
 SELECT r.workspace_id,r.map_id,r.root_id,r.hashtag_only,r.promotion_probability,r.conversation_segment,r.candidate_count
 FROM signal_mass_labeling_root_segments r
 UNION ALL
 SELECT s.workspace_id,s.map_id,s.root_id,r.hashtag_only,r.promotion_probability,r.conversation_segment,r.candidate_count
 FROM signal_family_slots_v1 s JOIN signal_mass_labeling_root_segments r
 ON (r.workspace_id,r.map_id,r.root_id)=(s.workspace_id,s.source_id,s.root_id);

CREATE VIEW signal_family_probabilities_v1 WITH (security_invoker=true) AS
 SELECT r.workspace_id,r.map_id,r.root_id,r.concept_key,r.candidate_ordinal,r.probability
 FROM signal_mass_labeling_topic_probabilities r
 UNION ALL
 SELECT s.workspace_id,s.map_id,s.root_id,r.concept_key,r.candidate_ordinal,r.probability
 FROM signal_family_slots_v1 s JOIN signal_mass_labeling_topic_probabilities r
 ON (r.workspace_id,r.map_id,r.root_id)=(s.workspace_id,s.source_id,s.root_id);

CREATE FUNCTION signal_family_slot_v1(ws uuid, target uuid, root uuid)
 RETURNS TABLE(source_id uuid,ordinal integer) LANGUAGE sql STABLE
 SET search_path=public,extensions,pg_temp AS $$
 SELECT i.map_id,i.ordinal::int FROM signal_mass_labeling_items i
 WHERE i.workspace_id=ws AND i.map_id=target AND i.root_id=root
 UNION ALL
 SELECT p.sources[idx.pos],p.ordinal_offset+idx.pos
 FROM signal_mass_labeling_family_pages p
 JOIN signal_mass_labeling_maps m ON m.workspace_id=p.workspace_id AND m.id=p.target_id
   AND m.extends_map_id=p.parent_id AND m.preparation_run_id=p.preparation_id
 CROSS JOIN LATERAL (SELECT array_position(p.roots,root) pos OFFSET 0) idx
 WHERE p.workspace_id=ws AND p.target_id=target AND ARRAY[p.target_id] @> ARRAY[target]
   AND p.roots @> ARRAY[root] AND p.sources[idx.pos]<>target
$$;

-- Maps remain immutable (0271). If a retention migration ever removes an
-- authorized leaf, retire its sealed pages in that transaction. RESTRICT
-- prevents deleting ancestors or preparations while descendants need them.
CREATE FUNCTION retire_signal_family_pages_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
BEGIN
 DELETE FROM signal_mass_labeling_family_pages WHERE workspace_id=OLD.workspace_id AND target_id=OLD.id;
 RETURN OLD;
END $$;
CREATE TRIGGER family_leaf_retired AFTER DELETE ON signal_mass_labeling_maps
 FOR EACH ROW EXECUTE FUNCTION retire_signal_family_pages_v1();

-- A page cannot introduce a root, change its source, or cross a workspace.
-- Only settled roots are shared. A pending root needs its own writable item.
CREATE FUNCTION guard_signal_family_page_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE prior signal_mass_labeling_family_pages%ROWTYPE; expected_roots uuid[]; expected_sources uuid[];
BEGIN
 IF TG_OP='DELETE' THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('family:'||OLD.target_id::text,0));
   IF EXISTS(SELECT FROM signal_mass_labeling_maps WHERE id=OLD.target_id)
   THEN RAISE EXCEPTION 'family_page_sealed'; END IF;
   RETURN OLD;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('family:'||NEW.target_id::text,0));
 IF TG_OP<>'INSERT' OR EXISTS(SELECT FROM signal_mass_labeling_maps WHERE id=NEW.target_id)
 THEN RAISE EXCEPTION 'family_page_sealed'; END IF;
 SELECT * INTO prior FROM signal_mass_labeling_family_pages
 WHERE workspace_id=NEW.workspace_id AND target_id=NEW.target_id ORDER BY after_ordinal DESC LIMIT 1;
 IF NEW.through_ordinal-NEW.after_ordinal>5000 OR NEW.through_ordinal>(
   SELECT root_count FROM signal_mass_labeling_maps WHERE workspace_id=NEW.workspace_id AND id=NEW.parent_id)
   OR NEW.after_ordinal<>coalesce(prior.through_ordinal,0) OR
  (prior.target_id IS NOT NULL AND (NEW.parent_id<>prior.parent_id OR NEW.preparation_id<>prior.preparation_id
    OR NEW.ordinal_offset<>prior.ordinal_offset+cardinality(prior.roots)))
 THEN RAISE EXCEPTION 'family_cursor_conflict'; END IF;
 SELECT
     coalesce(array_agg(i.root_id ORDER BY i.ordinal),'{}'::uuid[]),
     coalesce(array_agg(CASE WHEN r.root_id IS NULL THEN NEW.target_id ELSE i.source_id END ORDER BY i.ordinal),'{}'::uuid[]) INTO expected_roots,expected_sources
   FROM signal_family_items_v1 i
   JOIN signal_corpus_preparation_items a ON a.workspace_id=i.workspace_id AND a.run_id=NEW.preparation_id
     AND a.root_id=i.root_id AND a.disposition='eligible' AND a.fingerprint=i.root_fingerprint
   LEFT JOIN signal_mass_labeling_results r ON r.workspace_id=i.workspace_id AND r.map_id=i.source_id
     AND r.root_id=i.root_id AND r.status<>'error'
   WHERE i.workspace_id=NEW.workspace_id AND i.map_id=NEW.parent_id
     AND i.ordinal>NEW.after_ordinal AND i.ordinal<=NEW.through_ordinal;
 IF NEW.roots IS DISTINCT FROM expected_roots OR NEW.sources IS DISTINCT FROM expected_sources
 THEN RAISE EXCEPTION 'family_lineage_invalid'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER signal_family_page_guard BEFORE INSERT OR UPDATE OR DELETE ON signal_mass_labeling_family_pages
 FOR EACH ROW EXECUTE FUNCTION guard_signal_family_page_v1();
-- A partially staged target cannot become visible. Check the entire chain
-- again at publication, including holes left by interrupted cleanup.
CREATE FUNCTION guard_signal_family_publication_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE parent_size int;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('family:'||NEW.id::text,0));
 IF NOT EXISTS(SELECT FROM signal_mass_labeling_family_pages WHERE workspace_id=NEW.workspace_id AND target_id=NEW.id)
 THEN RETURN NEW; END IF;
 SELECT root_count INTO parent_size FROM signal_mass_labeling_maps WHERE workspace_id=NEW.workspace_id AND id=NEW.extends_map_id;
 IF parent_size IS NULL OR NOT (
   SELECT bool_and(parent_id=NEW.extends_map_id AND preparation_id IS NOT DISTINCT FROM NEW.preparation_run_id
      AND after_ordinal=previous_end AND ordinal_offset=previous_offset)
     AND max(through_ordinal)=parent_size AND max(ordinal_offset+cardinality(roots))=NEW.root_count
   FROM (
     SELECT p.*,lag(through_ordinal,1,0) OVER positions previous_end,
       lag(ordinal_offset+cardinality(roots),1,ordinal_offset) OVER positions previous_offset
     FROM signal_mass_labeling_family_pages p WHERE workspace_id=NEW.workspace_id AND target_id=NEW.id
     WINDOW positions AS (ORDER BY after_ordinal)
   ) chain
 ) THEN RAISE EXCEPTION 'family_coverage_incomplete'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER family_publication_guard BEFORE INSERT ON signal_mass_labeling_maps
 FOR EACH ROW EXECUTE FUNCTION guard_signal_family_publication_v1();

-- Items need topics, so the writer fills pending positions after the header
-- and topics. A commit with missing, duplicate or substituted items fails.
CREATE FUNCTION check_signal_family_items_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM signal_mass_labeling_family_pages WHERE workspace_id=NEW.workspace_id AND target_id=NEW.id)
 THEN RETURN NULL; END IF;
 IF NOT (SELECT count(*)=NEW.root_count AND count(DISTINCT ordinal)=NEW.root_count
     AND min(ordinal)=1 AND max(ordinal)=NEW.root_count AND count(DISTINCT root_id)=NEW.root_count
     FROM signal_family_items_v1 WHERE workspace_id=NEW.workspace_id AND map_id=NEW.id)
 OR EXISTS(
   SELECT FROM signal_mass_labeling_family_pages p
   CROSS JOIN LATERAL unnest(p.roots,p.sources) WITH ORDINALITY s(root_id,source_id,pos)
   LEFT JOIN signal_mass_labeling_items child ON child.workspace_id=p.workspace_id
     AND child.map_id=p.target_id AND child.root_id=s.root_id AND child.ordinal=p.ordinal_offset+s.pos
   LEFT JOIN signal_mass_labeling_items old_item ON old_item.workspace_id=p.workspace_id
     AND old_item.map_id=p.parent_id AND old_item.root_id=s.root_id
   WHERE p.workspace_id=NEW.workspace_id AND p.target_id=NEW.id AND s.source_id=p.target_id
     AND (child.root_id IS NULL OR old_item.root_id IS NULL OR
       (child.input_digest,child.root_fingerprint,child.chunk_index,child.chunk_sha256,child.text,child.candidates)
       IS DISTINCT FROM
       (old_item.input_digest,old_item.root_fingerprint,old_item.chunk_index,old_item.chunk_sha256,old_item.text,old_item.candidates))
 ) THEN RAISE EXCEPTION 'family_items_incomplete'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER family_items_complete AFTER INSERT ON signal_mass_labeling_maps
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_signal_family_items_v1();
REVOKE ALL ON FUNCTION signal_family_slot_v1(uuid,uuid,uuid),retire_signal_family_pages_v1(),guard_signal_family_page_v1(),guard_signal_family_publication_v1(),check_signal_family_items_v1() FROM PUBLIC;
DO $$ DECLARE role_name text; v text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON TABLE signal_mass_labeling_family_pages FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON FUNCTION signal_family_slot_v1(uuid,uuid,uuid),retire_signal_family_pages_v1(),guard_signal_family_page_v1(),guard_signal_family_publication_v1(),check_signal_family_items_v1() FROM %I',role_name);
  END IF;
 END LOOP;
 FOREACH v IN ARRAY ARRAY['signal_family_slots_v1','signal_family_items_v1','signal_family_results_v1',
  'signal_family_interests_v1','signal_family_segments_v1','signal_family_probabilities_v1'] LOOP
  EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC',v);
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS(SELECT FROM pg_roles WHERE rolname=role_name) THEN EXECUTE format('REVOKE ALL ON TABLE %I FROM %I',v,role_name); END IF;
  END LOOP;
 END LOOP;
END $$;

-- The compatibility writer still has to populate physical child rows until
-- every reader uses family slots. Validate those inserts as sets. An inherited
-- row can only reproduce a previously validated, immutable parent receipt.
ALTER TABLE signal_mass_labeling_results ADD COLUMN inherited boolean NOT NULL DEFAULT false;
ALTER TABLE signal_mass_labeling_study_interest_results ADD COLUMN inherited boolean NOT NULL DEFAULT false;

CREATE FUNCTION validate_signal_inherited_results_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM incoming WHERE inherited) THEN RETURN NULL; END IF;
 IF EXISTS(
   SELECT FROM incoming n WHERE n.inherited AND NOT EXISTS(
     SELECT FROM signal_mass_labeling_maps m
     CROSS JOIN LATERAL (SELECT r.call_id,r.run_id,r.status,r.probabilities,r.error_code,r.created_at FROM signal_mass_labeling_results r
       WHERE r.map_id=m.extends_map_id AND r.root_id=n.root_id AND r.workspace_id=n.workspace_id OFFSET 0) p
     CROSS JOIN LATERAL (SELECT i.input_digest,i.root_fingerprint,i.chunk_sha256,i.chunk_index,i.candidates,i.text FROM signal_mass_labeling_items i
       WHERE i.map_id=m.extends_map_id AND i.root_id=n.root_id AND i.workspace_id=n.workspace_id OFFSET 0) old_item
     CROSS JOIN LATERAL (SELECT i.input_digest,i.root_fingerprint,i.chunk_sha256,i.chunk_index,i.candidates,i.text FROM signal_mass_labeling_items i
       WHERE i.map_id=n.map_id AND i.root_id=n.root_id AND i.workspace_id=n.workspace_id OFFSET 0) child
     WHERE p.status<>'error' AND child.input_digest=old_item.input_digest
       AND child.root_fingerprint=old_item.root_fingerprint AND child.chunk_sha256=old_item.chunk_sha256
       AND child.chunk_index=old_item.chunk_index AND child.candidates=old_item.candidates AND child.text=old_item.text
     AND m.workspace_id=n.workspace_id AND m.id=n.map_id AND p.call_id=n.call_id AND p.run_id=n.run_id
       AND p.status=n.status AND p.probabilities=n.probabilities AND p.error_code IS NOT DISTINCT FROM n.error_code
       AND p.created_at=n.created_at
   )
 ) THEN RAISE EXCEPTION 'mass_labeling_result_lineage_invalid' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
-- Keep historical receipts like 0282. The exact key and digest must have
-- existed together in an immutable policy revision in this workspace. A
-- redefined interest cannot reuse the old receipt under its new digest.
CREATE FUNCTION validate_signal_inherited_interests_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT FROM incoming WHERE inherited) THEN RETURN NULL; END IF;
 IF EXISTS(
   WITH definitions AS MATERIALIZED (
     SELECT DISTINCT workspace_id,interest_key,definition_digest FROM incoming WHERE inherited
   )
   SELECT FROM definitions n WHERE NOT EXISTS(
     SELECT FROM signal_mass_labeling_study_policies policy
     CROSS JOIN LATERAL jsonb_array_elements(policy.interests) interest
     WHERE policy.workspace_id=n.workspace_id AND interest->>'key'=n.interest_key
       AND signal_labeling_digest_v1(jsonb_build_object('name',interest->>'name','definition',interest->>'definition'))=n.definition_digest)
 ) THEN RAISE EXCEPTION 'study_interest_receipt_invalid' USING ERRCODE='23514'; END IF;
 IF EXISTS(
   SELECT FROM incoming n WHERE n.inherited AND NOT EXISTS(
     SELECT FROM signal_mass_labeling_maps m
     JOIN signal_mass_labeling_study_interest_results p ON p.workspace_id=m.workspace_id AND p.map_id=m.extends_map_id
       AND p.root_id=n.root_id AND p.interest_key=n.interest_key AND p.definition_digest=n.definition_digest
     JOIN signal_mass_labeling_items child ON child.workspace_id=m.workspace_id AND child.map_id=m.id
       AND child.root_id=n.root_id AND child.input_digest=n.input_digest
     WHERE m.workspace_id=n.workspace_id AND m.id=n.map_id AND p.input_digest=n.input_digest
       AND p.probability=n.probability AND p.request_digest=n.request_digest AND p.response_digest=n.response_digest
       AND p.usage=n.usage AND p.created_by_user_id=n.created_by_user_id AND p.created_at=n.created_at
   )
 ) THEN RAISE EXCEPTION 'study_interest_receipt_invalid' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION validate_signal_inherited_results_v1(),validate_signal_inherited_interests_v1() FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION validate_signal_inherited_results_v1(),validate_signal_inherited_interests_v1() FROM %I',role_name);
  END IF;
 END LOOP;
END $$;
CREATE TRIGGER mass_labeling_inherited_result_check AFTER INSERT ON signal_mass_labeling_results
 REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION validate_signal_inherited_results_v1();
CREATE TRIGGER mass_labeling_inherited_interest_check AFTER INSERT ON signal_mass_labeling_study_interest_results
 REFERENCING NEW TABLE AS incoming FOR EACH STATEMENT EXECUTE FUNCTION validate_signal_inherited_interests_v1();
CREATE OR REPLACE TRIGGER mass_labeling_result_lineage BEFORE INSERT ON signal_mass_labeling_results
 FOR EACH ROW WHEN (NOT NEW.inherited) EXECUTE FUNCTION guard_signal_mass_labeling_result_v1();
CREATE TRIGGER mass_labeling_interest_immutable BEFORE UPDATE OR DELETE ON signal_mass_labeling_study_interest_results
 FOR EACH ROW EXECUTE FUNCTION guard_signal_mass_labeling_study_interest_v1();
CREATE OR REPLACE TRIGGER mass_labeling_study_interest BEFORE INSERT ON signal_mass_labeling_study_interest_results
 FOR EACH ROW WHEN (NOT NEW.inherited) EXECUTE FUNCTION guard_signal_mass_labeling_study_interest_v1();
RESET lock_timeout;
