-- Follow with each concurrent index in a separate autocommit statement.
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS btree_gin WITH SCHEMA extensions;
SET LOCAL search_path=pg_catalog,public,extensions;
-- The unaccent dictionary and normalization rule are part of the index contract.
-- Rebuild both text indexes before changing that dictionary.
CREATE OR REPLACE FUNCTION public.mention_fold(text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path=pg_catalog,public,extensions
  AS $$ SELECT lower(unaccent('unaccent'::regdictionary,$1)) $$;

CREATE TABLE IF NOT EXISTS public.mention_query_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  actor_id uuid NOT NULL REFERENCES public.users(id),
  model text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','done','unknown')),
  tokens integer CHECK (tokens>=0),
  micro_usd bigint CHECK (micro_usd>=0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Keep only the bounded, ordered candidate keys for pagination across replicas.
ALTER TABLE public.mention_query_receipts
  ADD COLUMN IF NOT EXISTS candidate_ids uuid[] CHECK (cardinality(candidate_ids)<=256),
  ADD COLUMN IF NOT EXISTS candidate_digest text;
CREATE INDEX IF NOT EXISTS mention_query_receipts_order
  ON public.mention_query_receipts(actor_id,workspace_id,candidate_digest) WHERE candidate_digest IS NOT NULL;
CREATE INDEX IF NOT EXISTS mention_query_receipts_actor_time
  ON public.mention_query_receipts(actor_id,created_at);
REVOKE EXECUTE ON FUNCTION public.mention_fold(text) FROM PUBLIC;
ALTER TABLE public.mention_query_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mention_query_receipts FROM PUBLIC;
DO $$ DECLARE r text; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
   EXECUTE format('REVOKE EXECUTE ON FUNCTION public.mention_fold(text) FROM %I',r);
   EXECUTE format('REVOKE ALL ON TABLE public.mention_query_receipts FROM %I',r);
  END IF;
 END LOOP;
END $$;
