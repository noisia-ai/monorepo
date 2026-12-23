-- Only server-side, scoped readers may use saved queries.
CREATE TABLE public.analyst_boards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  public_key text NOT NULL UNIQUE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  brand_id uuid NOT NULL REFERENCES public.brands(id),
  workspace_id uuid NOT NULL REFERENCES public.signal_workspaces(id),
  owner_id uuid NOT NULL REFERENCES public.users(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  visibility text NOT NULL DEFAULT 'team' CHECK (visibility IN ('team','brand')),
  period_days integer NOT NULL DEFAULT 30 CHECK (period_days IN (0,7,30,90)),
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX analyst_boards_owner ON public.analyst_boards(owner_id);
CREATE INDEX analyst_boards_scope ON public.analyst_boards(workspace_id,brand_id,organization_id,updated_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE public.analyst_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id uuid NOT NULL REFERENCES public.analyst_boards(id),
  position integer CHECK (position >= 0),
  wide boolean NOT NULL DEFAULT false,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  definition jsonb NOT NULL CHECK (octet_length(definition::text) <= 32768 AND jsonb_typeof(definition)='object' AND definition ?& ARRAY['plan','filters']
    AND definition - 'plan' - 'filters' = '{}'::jsonb),
  deleted_at timestamptz,
  CHECK ((deleted_at IS NULL) = (position IS NOT NULL)),
  -- A swap is a single UPDATE. Check uniqueness after the statement.
  CONSTRAINT analyst_cards_order UNIQUE (board_id, position) DEFERRABLE INITIALLY IMMEDIATE
);
ALTER TABLE public.analyst_boards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analyst_cards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.analyst_boards FROM PUBLIC;
REVOKE ALL ON TABLE public.analyst_cards FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.analyst_boards FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE public.analyst_cards FROM %I',r);
    END IF;
  END LOOP;
END $$;
