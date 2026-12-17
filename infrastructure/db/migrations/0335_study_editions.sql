-- After 0334, before rolling out guided publication. No backfill of demo editions.
SET lock_timeout = '5s';
CREATE TABLE study_writing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES signal_workspaces(id),
  study_id uuid NOT NULL REFERENCES signal_studies(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  source_digest text NOT NULL CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  language text NOT NULL CHECK (language IN ('en-US','es-MX')),
  model text NOT NULL,
  pricing jsonb NOT NULL,
  reserved_micro_usd bigint NOT NULL CHECK (reserved_micro_usd>0),
  cap_micro_usd bigint NOT NULL CHECK (cap_micro_usd BETWEEN reserved_micro_usd AND 200000000),
  status text NOT NULL DEFAULT 'dispatched' CHECK(status IN ('dispatched','written','rejected','unknown')),
  spent_micro_usd bigint CHECK(spent_micro_usd>=0),
  receipt jsonb,
  dispatched_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  settled_at timestamptz,
  attempt integer NOT NULL CHECK(attempt>0),
  UNIQUE(workspace_id,study_id,attempt),
  UNIQUE(workspace_id,study_id,id),
  CHECK ((status IN ('written','rejected'))=(receipt IS NOT NULL AND spent_micro_usd IS NOT NULL))
);
CREATE UNIQUE INDEX study_writing_open ON study_writing_jobs(workspace_id,study_id)
  WHERE status IN ('dispatched','unknown');
CREATE TABLE study_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  study_id uuid NOT NULL,
  job_id uuid NOT NULL,
  revision integer NOT NULL CHECK(revision>0),
  parent integer,
  editor uuid NOT NULL REFERENCES users(id),
  document jsonb NOT NULL,
  manifest jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(workspace_id,study_id,revision),
  UNIQUE(workspace_id,id),
  CHECK ((revision=1 AND parent IS NULL) OR (revision>1 AND parent IS NOT NULL AND parent=revision-1)),
  FOREIGN KEY(workspace_id,study_id,job_id) REFERENCES study_writing_jobs(workspace_id,study_id,id),
  FOREIGN KEY(workspace_id,study_id,parent) REFERENCES study_revisions(workspace_id,study_id,revision)
);
ALTER TABLE study_example_publications
  ADD COLUMN revision_id uuid,
  ADD COLUMN pdf bytea,
  ADD COLUMN pdf_sha256 text,
  ADD FOREIGN KEY(workspace_id,revision_id) REFERENCES study_revisions(workspace_id,id),
  ADD CONSTRAINT study_edition_pdf CHECK (
    (revision_id IS NULL AND pdf IS NULL AND pdf_sha256 IS NULL) OR
    (revision_id IS NOT NULL AND pdf_sha256 IS NOT NULL AND pdf_sha256 ~ '^[a-f0-9]{64}$' AND (
      (withdrawn_at IS NULL AND pdf IS NOT NULL AND pdf_sha256=encode(sha256(pdf),'hex'))
      OR (withdrawn_at IS NOT NULL AND pdf IS NULL)
    ))
  );

ALTER TABLE study_writing_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_writing_jobs FROM PUBLIC;
REVOKE ALL ON TABLE study_revisions FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_writing_jobs FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_revisions FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
