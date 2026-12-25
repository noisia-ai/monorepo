-- Only a contiguous sequence of additions can leave an earlier sealed text
-- cut executable. A gap (including an older writer) fails closed.
SET lock_timeout='5s';
ALTER TABLE public.signal_corpus_preparation_input_state
  ADD COLUMN IF NOT EXISTS append_from bigint,
  ADD COLUMN IF NOT EXISTS append_through bigint;
ALTER TABLE public.signal_mass_labeling_attribute_states
  ADD COLUMN IF NOT EXISTS country_changed_at timestamptz;

-- The original statement triggers supply the predicates on transition tables.
-- Keep every one, except for the non-text display fields in a mention update.
CREATE OR REPLACE FUNCTION public.invalidate_signal_corpus_preparation_inputs_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE query_text text;
  append_only boolean := false;
BEGIN
  IF TG_OP='INSERT' THEN
    query_text := 'SELECT DISTINCT n.workspace_id FROM new_rows n WHERE '||TG_ARGV[0];
    append_only := TG_TABLE_NAME IN ('import_batches','mentions','signal_mention_import_memberships');
  ELSIF TG_OP='DELETE' THEN
    query_text := 'SELECT DISTINCT o.workspace_id FROM old_rows o WHERE '||TG_ARGV[1];
  ELSIF TG_TABLE_NAME='mentions' THEN
    UPDATE public.signal_mass_labeling_attribute_states s SET country_changed_at=clock_timestamp()
      WHERE s.workspace_id IN (SELECT n.workspace_id FROM new_rows n JOIN old_rows o USING(id)
        WHERE n.country IS DISTINCT FROM o.country);
    -- Existing topic facts, registry and Studio triggers still see all edits.
    query_text := 'SELECT DISTINCT unnest(ARRAY[n.workspace_id,o.workspace_id])
      FROM new_rows n FULL JOIN old_rows o USING(id)
      WHERE ROW(n.workspace_id,n.canonical_mention_id,n.text_clean,n.inclusion_status,n.exclusion_reason,n.published_at,n.platform,n.url)
        IS DISTINCT FROM ROW(o.workspace_id,o.canonical_mention_id,o.text_clean,o.inclusion_status,o.exclusion_reason,o.published_at,o.platform,o.url)';
  ELSE
    query_text := 'SELECT DISTINCT workspace_id FROM ('||
      'SELECT n.workspace_id FROM new_rows n FULL JOIN old_rows o ON n.id=o.id WHERE '||TG_ARGV[2]||
      ' UNION SELECT o.workspace_id FROM new_rows n FULL JOIN old_rows o ON n.id=o.id WHERE '||TG_ARGV[2]||') changed';
    IF TG_TABLE_NAME='import_batches' THEN
      -- A mixed statement that also revises an accepted batch is never additive.
      append_only := NOT EXISTS (SELECT FROM old_rows WHERE status='completed');
    END IF;
  END IF;
  EXECUTE 'UPDATE public.signal_corpus_preparation_input_state state SET
    append_from=CASE WHEN $1 THEN CASE WHEN append_through=input_revision THEN append_from ELSE input_revision END END,
    append_through=CASE WHEN $1 THEN input_revision+1 END,
    input_revision=input_revision+1,updated_at=clock_timestamp()
    WHERE state.workspace_id IN ('||query_text||')' USING append_only;
  RETURN NULL;
END; $$;

-- A warm embedding request stores only the positions missing at admission.
-- No text, vector or authority is copied. The sealed manifest and the immutable
-- cache remain authoritative. A cold request uses the original bounded cursor.
CREATE TABLE IF NOT EXISTS public.signal_embedding_gaps (
  workspace_id uuid NOT NULL,
  run_id uuid NOT NULL,
  asset_sha256 text NOT NULL,
  chunk_index integer NOT NULL CHECK(chunk_index>=0),
  root_count bigint NOT NULL CHECK(root_count>0),
  PRIMARY KEY(run_id,asset_sha256,chunk_index),
  FOREIGN KEY(workspace_id,run_id) REFERENCES public.signal_workspace_embedding_runs(workspace_id,id)
);
ALTER TABLE public.signal_embedding_gaps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.signal_embedding_gaps FROM PUBLIC;
REVOKE ALL ON FUNCTION public.invalidate_signal_corpus_preparation_inputs_v1() FROM PUBLIC;
DO $acl$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.signal_embedding_gaps FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.invalidate_signal_corpus_preparation_inputs_v1() FROM %I',r);
    END IF;
  END LOOP;
END $acl$;
RESET lock_timeout;
