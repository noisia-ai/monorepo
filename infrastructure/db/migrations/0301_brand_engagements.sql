-- R18 (NOI-115): the engagement and its versioned brief.
-- A brand has several engagements (a study, a recurring report). Each one has
-- a brief: what the client asked for plus what the team fills in to start
-- without asking again. A change to the brief is a new revision; history is
-- never rewritten, so "who changed what" is the difference between two rows.
-- Additive: three tables, their indexes and their guards. No existing table is
-- altered. Safe to re-run. Server-side access only.

-- The client of an engagement is the client of its brand: it is read through
-- `brands`, never stored here, so the two cannot disagree.
CREATE TABLE IF NOT EXISTS brand_engagements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 brand_id uuid NOT NULL REFERENCES brands(id),
 kind text NOT NULL CHECK (kind IN ('brand_study', 'brand_report', 'political_study', 'political_report')),
 title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'archived')),
 -- The revision a person marked as good. Later revisions leave it in place
 -- until someone marks a newer one.
 approved_revision integer CHECK (approved_revision > 0),
 approved_by_user_id uuid REFERENCES users(id),
 approved_at timestamptz,
 created_by_user_id uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK ((approved_revision IS NULL) = (approved_at IS NULL)),
 CHECK ((approved_revision IS NULL) = (approved_by_user_id IS NULL)),
 CHECK (status <> 'approved' OR approved_revision IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS brand_engagements_brand
 ON brand_engagements (brand_id, created_at DESC);

-- `answers` holds every field of the brief by its key in the template, the
-- client's and the team's alike. `field_sources` says where each filled field
-- came from: a person, or an agent with the passage it quoted.
-- `content_digest` covers the template, the answers and the sources.
CREATE TABLE IF NOT EXISTS brand_engagement_brief_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 engagement_id uuid NOT NULL REFERENCES brand_engagements(id),
 revision integer NOT NULL CHECK (revision > 0),
 template_key text NOT NULL CHECK (template_key ~ '^[a-z][a-z0-9_]{0,63}$'),
 template_version integer NOT NULL CHECK (template_version > 0),
 answers jsonb NOT NULL CHECK (jsonb_typeof(answers) = 'object'),
 field_sources jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(field_sources) = 'object'),
 content_digest text NOT NULL CHECK (content_digest ~ '^sha256:[0-9a-f]{64}$'),
 provenance text NOT NULL CHECK (provenance IN ('human', 'agent')),
 note text CHECK (note IS NULL OR char_length(note) <= 500),
 created_by_user_id uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE (engagement_id, revision)
);

-- The approved revision must be a revision of this engagement. While it is
-- null nothing is checked, so the order is: engagement, revision, approval.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_engagements_approved_revision_fk') THEN
  ALTER TABLE brand_engagements ADD CONSTRAINT brand_engagements_approved_revision_fk
   FOREIGN KEY (id, approved_revision) REFERENCES brand_engagement_brief_revisions (engagement_id, revision);
 END IF;
END $$;

-- The history is what people read to know who changed what, so a revision can
-- only be added: never changed, never removed.
CREATE OR REPLACE FUNCTION reject_brand_engagement_brief_revision_change() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 RAISE EXCEPTION 'brand_engagement_brief_revision_immutable' USING ERRCODE = '23514';
END $$;
DROP TRIGGER IF EXISTS brand_engagement_brief_revisions_append_only ON brand_engagement_brief_revisions;
CREATE TRIGGER brand_engagement_brief_revisions_append_only BEFORE UPDATE OR DELETE
 ON brand_engagement_brief_revisions FOR EACH ROW EXECUTE FUNCTION reject_brand_engagement_brief_revision_change();
DROP TRIGGER IF EXISTS brand_engagement_brief_revisions_no_truncate ON brand_engagement_brief_revisions;
CREATE TRIGGER brand_engagement_brief_revisions_no_truncate BEFORE TRUNCATE
 ON brand_engagement_brief_revisions FOR EACH STATEMENT EXECUTE FUNCTION reject_brand_engagement_brief_revision_change();

-- A study that started from a brief names the engagement and the exact
-- revision it read. Kept apart from `signal_studies` so that table is untouched.
CREATE TABLE IF NOT EXISTS brand_engagement_studies (
 study_id uuid PRIMARY KEY REFERENCES signal_studies(id),
 engagement_id uuid NOT NULL,
 brief_revision integer NOT NULL,
 created_by_user_id uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY (engagement_id, brief_revision)
   REFERENCES brand_engagement_brief_revisions (engagement_id, revision)
);
CREATE INDEX IF NOT EXISTS brand_engagement_studies_engagement
 ON brand_engagement_studies (engagement_id);

-- A study belongs to a workspace and a workspace to a brand. It can only be
-- tied to an engagement of that same brand, whatever the caller checked.
CREATE OR REPLACE FUNCTION guard_brand_engagement_study_brand() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM brand_engagements engagement
  JOIN signal_studies study ON study.id = NEW.study_id
  JOIN signal_workspaces workspace ON workspace.id = study.workspace_id
  WHERE engagement.id = NEW.engagement_id AND workspace.brand_id = engagement.brand_id
 ) THEN
  RAISE EXCEPTION 'brand_engagement_study_brand_mismatch' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS brand_engagement_studies_same_brand ON brand_engagement_studies;
CREATE TRIGGER brand_engagement_studies_same_brand BEFORE INSERT OR UPDATE
 ON brand_engagement_studies FOR EACH ROW EXECUTE FUNCTION guard_brand_engagement_study_brand();

DO $$ DECLARE table_name text; role_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['brand_engagements', 'brand_engagement_brief_revisions',
   'brand_engagement_studies'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
  EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', table_name);
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', table_name, role_name);
   END IF;
  END LOOP;
 END LOOP;
 -- The guard functions are only for the triggers above.
 REVOKE ALL ON FUNCTION reject_brand_engagement_brief_revision_change() FROM PUBLIC;
 REVOKE ALL ON FUNCTION guard_brand_engagement_study_brand() FROM PUBLIC;
 FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION reject_brand_engagement_brief_revision_change() FROM %I', role_name);
   EXECUTE format('REVOKE ALL ON FUNCTION guard_brand_engagement_study_brand() FROM %I', role_name);
  END IF;
 END LOOP;
END $$;
