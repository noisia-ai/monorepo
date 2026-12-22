-- An engagement owns its conversation. Keep remote state separate from
-- source preparation, human revisions and shared review links.
SET lock_timeout='5s';
CREATE TABLE public.brief_chat_sessions (
  engagement_id uuid NOT NULL REFERENCES public.brand_engagements(id),
  actor_id uuid NOT NULL REFERENCES public.users(id),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  brand_id uuid NOT NULL REFERENCES public.brands(id),
  revision bigint NOT NULL DEFAULT 0,
  journal jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(journal)='object' AND octet_length(journal::text)<=8388608),
  remote_id text UNIQUE,
  messages jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(messages)='array'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(engagement_id,actor_id)
);
ALTER TABLE public.brief_chat_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.brief_chat_sessions FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.brief_chat_sessions FROM %I',r);
    END IF;
  END LOOP;
END $$;

-- Extend the existing profile vocabulary. Preserve every earlier receipt.
ALTER TABLE public.noisia_usage_events
  DROP CONSTRAINT noisia_usage_events_profile_check,
  ADD CONSTRAINT noisia_usage_events_profile_check CHECK(
    profile IN ('alta','brief','fuentes','analista','estudio','redactor','cliente'));
RESET lock_timeout;
