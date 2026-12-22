-- Keep the visible transcript on approval. Retire the private provider state
-- for every participant and advance the revision to fence late writers.
SET lock_timeout = '5s';

ALTER TABLE public.brief_chat_sessions
  ADD CONSTRAINT brief_chat_message_limit CHECK (
    jsonb_array_length(messages) <= 200 AND octet_length(messages::text) <= 2097152
  );
CREATE INDEX brief_chat_expiry ON public.brief_chat_sessions(updated_at)
  WHERE remote_id IS NOT NULL OR journal <> '{}' OR messages <> '[]';

CREATE FUNCTION public.retire_brief_chat() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  WITH closing AS (
    SELECT actor_id, remote_id FROM public.brief_chat_sessions
    WHERE engagement_id=NEW.id FOR UPDATE
  ), retired AS (
    UPDATE public.brief_chat_sessions j
    SET remote_id=NULL, journal='{}', revision=j.revision+1
    FROM closing c WHERE j.engagement_id=NEW.id AND j.actor_id=c.actor_id
    RETURNING c.remote_id
  )
  INSERT INTO public.onboarding_agent_deletions(remote_id)
  SELECT remote_id FROM retired WHERE remote_id IS NOT NULL ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;

CREATE TRIGGER brief_chat_closed AFTER UPDATE OF status, approved_revision ON public.brand_engagements
  FOR EACH ROW WHEN (NEW.status IN ('approved','archived'))
  EXECUTE FUNCTION public.retire_brief_chat();

-- Include briefs already closed when this migration runs. A newer draft may
-- exist while the previous approved revision remains usable for studies.
WITH closing AS (
  SELECT j.engagement_id,j.actor_id,j.remote_id FROM public.brief_chat_sessions j
  JOIN public.brand_engagements e ON e.id=j.engagement_id
  WHERE e.status='archived' OR (e.status='approved' AND NOT EXISTS (
    SELECT FROM public.brand_engagement_brief_revisions r
    WHERE r.engagement_id=e.id AND r.revision>e.approved_revision
  )) FOR UPDATE OF j
), retired AS (
  UPDATE public.brief_chat_sessions j SET remote_id=NULL,journal='{}',revision=j.revision+1
  FROM closing c WHERE j.engagement_id=c.engagement_id AND j.actor_id=c.actor_id
  RETURNING c.remote_id
)
INSERT INTO public.onboarding_agent_deletions(remote_id)
SELECT remote_id FROM retired WHERE remote_id IS NOT NULL ON CONFLICT DO NOTHING;

ALTER TABLE public.brief_chat_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.brief_chat_sessions FROM PUBLIC;
REVOKE ALL ON FUNCTION public.retire_brief_chat() FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.brief_chat_sessions FROM %I',r);
      EXECUTE format('REVOKE ALL ON FUNCTION public.retire_brief_chat() FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
