-- Server only. No user question, mention, answer or provider payload.
CREATE TABLE IF NOT EXISTS brand_question_accounts (
 scope_hash text PRIMARY KEY,
 actor_id uuid NOT NULL REFERENCES users(id),
 workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
 spent_micro_usd bigint NOT NULL DEFAULT 0 CHECK (spent_micro_usd >= 0),
 ceiling_micro_usd bigint NOT NULL CHECK (ceiling_micro_usd > 0),
 last_activity timestamptz
);
CREATE TABLE IF NOT EXISTS brand_question_receipts (
 scope_hash text NOT NULL REFERENCES brand_question_accounts(scope_hash),
 request_key uuid NOT NULL,
 model text NOT NULL,
 fingerprint text NOT NULL,
 state text NOT NULL CHECK (state IN ('held','paused','done','invalid','unknown')),
 amount_micro_usd bigint NOT NULL CHECK (amount_micro_usd >= 0),
 provider_id text,
 input_tokens integer CHECK (input_tokens >= 0),
 output_tokens integer CHECK (output_tokens >= 0),
 plan jsonb,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(scope_hash,request_key)
);
ALTER TABLE brand_question_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_question_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE brand_question_accounts FROM PUBLIC;
REVOKE ALL ON TABLE brand_question_receipts FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE ALL ON TABLE brand_question_accounts FROM %I',r);
   EXECUTE format('REVOKE ALL ON TABLE brand_question_receipts FROM %I',r);
  END IF;
 END LOOP;
END $$;
