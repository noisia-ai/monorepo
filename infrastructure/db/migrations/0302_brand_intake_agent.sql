-- R18 (NOI-113, NOI-114): what the intake agent reads and what it costs.
-- Two tables. A call transcript a person uploads when creating a brand, and a
-- receipt for every paid call the agent makes for a brand's intake: reserved
-- before the provider is called, completed with its usage and cost in one
-- write, and only then shown. The same request is never paid twice.
-- Additive: no existing table is altered. Safe to re-run. Server-side only.

-- The PDF and its extracted text live in private storage; this row is their
-- record. A transcript is uploaded before the brand exists, so it starts
-- without one and is tied to the brand when the brand is created. It is kept:
-- nothing here expires. If a client asks for it to be removed, the files are
-- deleted and the row stays to say what it was, when, and who asked.
CREATE TABLE IF NOT EXISTS brand_call_transcripts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 uploaded_by_user_id uuid NOT NULL REFERENCES users(id),
 brand_id uuid REFERENCES brands(id),
 file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 200),
 storage_key text NOT NULL UNIQUE CHECK (char_length(storage_key) BETWEEN 1 AND 500),
 text_storage_key text CHECK (text_storage_key IS NULL OR char_length(text_storage_key) BETWEEN 1 AND 500),
 sha256 text NOT NULL CHECK (sha256 ~ '^sha256:[0-9a-f]{64}$'),
 size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 20971520),
 page_count integer CHECK (page_count IS NULL OR page_count > 0),
 text_chars integer CHECK (text_chars IS NULL OR text_chars >= 0),
 status text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('uploaded', 'text_ready', 'no_text', 'deleted')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 linked_at timestamptz,
 deleted_at timestamptz,
 deleted_by_user_id uuid REFERENCES users(id),
 deletion_requested_by text CHECK (deletion_requested_by IS NULL OR char_length(deletion_requested_by) BETWEEN 1 AND 200),
 CHECK ((brand_id IS NULL) = (linked_at IS NULL)),
 CHECK ((status = 'deleted') = (deleted_at IS NOT NULL)),
 CHECK ((deleted_at IS NULL) = (deleted_by_user_id IS NULL)),
 CHECK ((deleted_at IS NULL) = (deletion_requested_by IS NULL)),
 CHECK (status <> 'text_ready' OR (text_storage_key IS NOT NULL AND text_chars IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS brand_call_transcripts_brand
 ON brand_call_transcripts (brand_id, created_at DESC) WHERE brand_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS brand_call_transcripts_uploader
 ON brand_call_transcripts (uploaded_by_user_id, created_at DESC);

-- What a transcript is never changes: who uploaded it, the file, its hash and
-- size. Once tied to a brand it stays with that brand, and once deleted it
-- stays deleted. The row itself is never removed.
CREATE OR REPLACE FUNCTION guard_brand_call_transcript() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 IF TG_OP <> 'UPDATE' THEN
  RAISE EXCEPTION 'brand_call_transcript_immutable' USING ERRCODE = '23514';
 END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.uploaded_by_user_id IS DISTINCT FROM OLD.uploaded_by_user_id
  OR NEW.file_name IS DISTINCT FROM OLD.file_name OR NEW.storage_key IS DISTINCT FROM OLD.storage_key
  OR NEW.sha256 IS DISTINCT FROM OLD.sha256 OR NEW.size_bytes IS DISTINCT FROM OLD.size_bytes
  OR NEW.created_at IS DISTINCT FROM OLD.created_at
  OR (OLD.brand_id IS NOT NULL AND NEW.brand_id IS DISTINCT FROM OLD.brand_id)
  OR (OLD.linked_at IS NOT NULL AND NEW.linked_at IS DISTINCT FROM OLD.linked_at)
  OR OLD.status = 'deleted' THEN
  RAISE EXCEPTION 'brand_call_transcript_immutable' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS brand_call_transcripts_guard ON brand_call_transcripts;
CREATE TRIGGER brand_call_transcripts_guard BEFORE UPDATE OR DELETE
 ON brand_call_transcripts FOR EACH ROW EXECUTE FUNCTION guard_brand_call_transcript();
DROP TRIGGER IF EXISTS brand_call_transcripts_no_truncate ON brand_call_transcripts;
CREATE TRIGGER brand_call_transcripts_no_truncate BEFORE TRUNCATE
 ON brand_call_transcripts FOR EACH STATEMENT EXECUTE FUNCTION guard_brand_call_transcript();

-- One row per paid call. `idempotency_key` comes from the screen that asked:
-- asking again with the same key returns this row instead of paying again.
-- `cap_micro_usd` is the most the call may cost, fixed before it is made, and
-- no call may be allowed more than half a dollar. `result` is what the agent
-- proposed; nothing in it is applied to the brand until a person accepts it.
--
-- A call ends in one of three ways. `completed`: it answered, and the usage
-- the provider reported is its cost. `failed`: it is known how it ended; it
-- cost what the provider reported, or nothing if the provider never took it.
-- `outcome_unknown`: the request went out and no readable answer came back
-- (a timeout, a cut connection, a receipt nobody settled). Nobody can say it
-- was free, so it is counted at its cap.
CREATE TABLE IF NOT EXISTS brand_intake_agent_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_user_id uuid NOT NULL REFERENCES users(id),
 kind text NOT NULL CHECK (kind IN ('brief_to_brand_os', 'transcript_to_intake', 'brand_research')),
 idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 8 AND 200),
 brand_id uuid REFERENCES brands(id),
 engagement_id uuid REFERENCES brand_engagements(id),
 transcript_id uuid REFERENCES brand_call_transcripts(id),
 request_digest text NOT NULL CHECK (request_digest ~ '^sha256:[0-9a-f]{64}$'),
 -- Sonnet only: this table cannot hold a receipt for another family of models.
 model text NOT NULL CHECK (model ~ '^claude-sonnet-[0-9a-z-]{1,40}$'),
 estimated_input_tokens integer NOT NULL CHECK (estimated_input_tokens >= 0),
 max_output_tokens integer NOT NULL CHECK (max_output_tokens > 0),
 cap_micro_usd bigint NOT NULL CHECK (cap_micro_usd BETWEEN 1 AND 500000),
 status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'completed', 'failed', 'outcome_unknown')),
 input_tokens integer CHECK (input_tokens IS NULL OR input_tokens >= 0),
 output_tokens integer CHECK (output_tokens IS NULL OR output_tokens >= 0),
 web_searches integer CHECK (web_searches IS NULL OR web_searches >= 0),
 cost_micro_usd bigint CHECK (cost_micro_usd IS NULL OR cost_micro_usd >= 0),
 -- The provider reported more than the cap allowed for. It is recorded, never hidden.
 exceeded_cap boolean NOT NULL DEFAULT false,
 result jsonb CHECK (result IS NULL OR jsonb_typeof(result) = 'object'),
 error_code text CHECK (error_code IS NULL OR error_code ~ '^[a-z][a-z0-9_]{0,63}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 completed_at timestamptz,
 UNIQUE (actor_user_id, kind, idempotency_key),
 CHECK ((status = 'reserved') = (completed_at IS NULL)),
 CHECK (status <> 'reserved' OR (input_tokens IS NULL AND output_tokens IS NULL AND cost_micro_usd IS NULL AND result IS NULL AND error_code IS NULL)),
 CHECK (status <> 'completed' OR (result IS NOT NULL AND input_tokens IS NOT NULL AND output_tokens IS NOT NULL AND cost_micro_usd IS NOT NULL AND error_code IS NULL)),
 -- A call that failed may still have been charged: it keeps its usage, and never a result.
 CHECK (status <> 'failed' OR (error_code IS NOT NULL AND result IS NULL)),
 -- An unknown outcome has no usage to report and costs exactly its cap.
 CHECK (status <> 'outcome_unknown' OR (error_code IS NOT NULL AND result IS NULL AND input_tokens IS NULL
   AND output_tokens IS NULL AND cost_micro_usd = cap_micro_usd)),
 CHECK ((input_tokens IS NULL) = (output_tokens IS NULL)),
 CHECK (status = 'outcome_unknown' OR (input_tokens IS NULL) = (cost_micro_usd IS NULL)),
 CHECK (NOT exceeded_cap OR cost_micro_usd > cap_micro_usd)
);
CREATE INDEX IF NOT EXISTS brand_intake_agent_runs_brand
 ON brand_intake_agent_runs (brand_id, created_at DESC) WHERE brand_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS brand_intake_agent_runs_engagement
 ON brand_intake_agent_runs (engagement_id, created_at DESC) WHERE engagement_id IS NOT NULL;
-- One call at a time per engagement: a second tab or a second click cannot
-- open another while the first is still unsettled.
CREATE UNIQUE INDEX IF NOT EXISTS brand_intake_agent_runs_one_open_per_engagement
 ON brand_intake_agent_runs (engagement_id) WHERE status = 'reserved' AND engagement_id IS NOT NULL;
-- What a brand, or a person before the brand exists, spent lately.
CREATE INDEX IF NOT EXISTS brand_intake_agent_runs_actor
 ON brand_intake_agent_runs (actor_user_id, created_at DESC);

-- A receipt is written twice at most: reserved, then settled. What it was for
-- never changes, a settled receipt never changes at all, and none is removed.
-- The engagement and the transcript it names must be of the brand it names.
CREATE OR REPLACE FUNCTION guard_brand_intake_agent_run() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 IF TG_OP NOT IN ('INSERT', 'UPDATE') THEN
  RAISE EXCEPTION 'brand_intake_agent_run_immutable' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'INSERT' AND NEW.status <> 'reserved' THEN
  RAISE EXCEPTION 'brand_intake_agent_run_must_start_reserved' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'UPDATE' AND (OLD.status <> 'reserved' OR NEW.status = 'reserved'
  OR NEW.id IS DISTINCT FROM OLD.id OR NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id
  OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
  OR NEW.brand_id IS DISTINCT FROM OLD.brand_id OR NEW.engagement_id IS DISTINCT FROM OLD.engagement_id
  OR NEW.transcript_id IS DISTINCT FROM OLD.transcript_id OR NEW.request_digest IS DISTINCT FROM OLD.request_digest
  OR NEW.model IS DISTINCT FROM OLD.model OR NEW.estimated_input_tokens IS DISTINCT FROM OLD.estimated_input_tokens
  OR NEW.max_output_tokens IS DISTINCT FROM OLD.max_output_tokens OR NEW.cap_micro_usd IS DISTINCT FROM OLD.cap_micro_usd
  OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
  RAISE EXCEPTION 'brand_intake_agent_run_immutable' USING ERRCODE = '23514';
 END IF;
 IF NEW.engagement_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM brand_engagements engagement
  WHERE engagement.id = NEW.engagement_id AND engagement.brand_id = NEW.brand_id) THEN
  RAISE EXCEPTION 'brand_intake_agent_run_brand_mismatch' USING ERRCODE = '23514';
 END IF;
 IF NEW.transcript_id IS NOT NULL AND EXISTS (
  SELECT 1 FROM brand_call_transcripts transcript
  WHERE transcript.id = NEW.transcript_id AND transcript.brand_id IS NOT NULL
   AND transcript.brand_id IS DISTINCT FROM NEW.brand_id) THEN
  RAISE EXCEPTION 'brand_intake_agent_run_brand_mismatch' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS brand_intake_agent_runs_guard ON brand_intake_agent_runs;
CREATE TRIGGER brand_intake_agent_runs_guard BEFORE INSERT OR UPDATE OR DELETE
 ON brand_intake_agent_runs FOR EACH ROW EXECUTE FUNCTION guard_brand_intake_agent_run();
DROP TRIGGER IF EXISTS brand_intake_agent_runs_no_truncate ON brand_intake_agent_runs;
CREATE TRIGGER brand_intake_agent_runs_no_truncate BEFORE TRUNCATE
 ON brand_intake_agent_runs FOR EACH STATEMENT EXECUTE FUNCTION guard_brand_intake_agent_run();

DO $$ DECLARE table_name text; function_name text; role_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['brand_call_transcripts', 'brand_intake_agent_runs'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
  EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', table_name);
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', table_name, role_name);
   END IF;
  END LOOP;
 END LOOP;
 FOREACH function_name IN ARRAY ARRAY['guard_brand_call_transcript', 'guard_brand_intake_agent_run'] LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %I() FROM PUBLIC', function_name);
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
    EXECUTE format('REVOKE ALL ON FUNCTION %I() FROM %I', function_name, role_name);
   END IF;
  END LOOP;
 END LOOP;
END $$;
