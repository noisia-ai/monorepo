-- Existing grants remain document-only. No public object or storage credential.
SET lock_timeout = '5s';
ALTER TABLE study_example_links ADD COLUMN include_clip boolean NOT NULL DEFAULT false;

CREATE TABLE study_publication_clips (
  publication_id uuid PRIMARY KEY REFERENCES study_example_publications(id),
  source text NOT NULL CHECK (source ~ '^[a-f0-9]{64}$'),
  actor_id uuid NOT NULL REFERENCES users(id),
  lease uuid NOT NULL DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL CHECK (state IN ('rendering','ready','failed','withdrawn')),
  voice_receipt jsonb,
  mp4 bytea,
  checksum text,
  CHECK ((state='ready' AND mp4 IS NOT NULL AND octet_length(mp4) BETWEEN 12 AND 16777216
      AND checksum IS NOT NULL AND checksum=encode(sha256(mp4),'hex'))
    OR (state<>'ready' AND mp4 IS NULL AND checksum IS NULL))
);
CREATE FUNCTION withdraw_study_clip() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.withdrawn_at IS NOT NULL THEN
    UPDATE public.study_publication_clips SET state='withdrawn',mp4=NULL,checksum=NULL WHERE publication_id=NEW.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER withdraw_study_clip AFTER UPDATE OF withdrawn_at ON study_example_publications
  FOR EACH ROW EXECUTE FUNCTION withdraw_study_clip();
ALTER TABLE study_publication_clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE study_example_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_publication_clips FROM PUBLIC;
REVOKE ALL ON TABLE study_example_links FROM PUBLIC;
REVOKE ALL ON FUNCTION withdraw_study_clip() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_publication_clips FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_example_links FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION withdraw_study_clip() FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
