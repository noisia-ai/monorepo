-- Whether the people who talk about a brand's subject are consumers of it or take a position on it. A study of
-- triggers and barriers was written for the first: a reason to buy, a barrier to buying. A subject of public debate (an
-- industry, a project, a policy) is talked about by people who support it or oppose it, and that question found one of
-- every twenty-four supports a person had coded by hand.
-- One row per brand, with the key of its study policy (the workspace). It is NOT a column of that policy on purpose:
-- every revision of the policy is the revision of the brand's lexicon, and a new one leaves behind what was counted
-- with the lexicon before it. Saying how a brand is talked about changes no lexicon.
-- A brand without a row is talked about by consumers, as every brand was. Who said otherwise, and when, is kept.
-- Additive and re-runnable: one new table and nothing else.
SET lock_timeout='5s';
CREATE TABLE IF NOT EXISTS signal_study_stances (
 workspace_id uuid PRIMARY KEY REFERENCES signal_workspaces(id),
 stance_kind text NOT NULL CHECK(stance_kind IN('consumption','position')),
 -- An agent proposes it from the brief; a person may set it, and then no agent changes it.
 provenance text NOT NULL CHECK(provenance IN('agent','human')),
 set_by_user_id uuid NOT NULL REFERENCES users(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Closed like every table of the product: read and written only by the server, never through the public API.
ALTER TABLE signal_study_stances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_study_stances FROM PUBLIC;
DO $$ DECLARE role_name text;BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON TABLE signal_study_stances FROM %I',role_name);
  END IF;
 END LOOP;
END $$;
RESET lock_timeout;
