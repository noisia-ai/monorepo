-- R18 · conversational brand onboarding (H1): where the conversation is kept.
--
-- Creating a brand becomes a conversation with an agent. This migration only keeps that conversation; no screen and no
-- agent reads it yet. Two tables:
--
-- * `brand_onboarding_conversations`: one row per conversation. It carries the brand's sheet as it stands (every value
--   known so far, who gave it and on what evidence) and what a person has typed into a form that was not sent yet, so
--   that closing the page loses nothing.
-- * `brand_onboarding_events`: what happened in it, in order: a message, a form the agent asked for, a form a person
--   sent, an attachment, a step of the agent with its state, a change of the sheet. The page is drawn from this log,
--   and so is the same page when the person comes back. An event is written once and never changed or removed.
--
-- A conversation starts before the brand exists, so it starts without one: until it is tied to a brand only the person
-- who opened it reads it, like a call transcript (0302). It is tied once, inside the transaction that creates the
-- brand, and stays with that brand. A closed conversation stays closed and is kept as the record of how the brand was
-- set up.
--
-- Additive and re-runnable: two new tables, their guards, and nothing else. Server-side only.
SET lock_timeout='5s';

CREATE TABLE IF NOT EXISTS brand_onboarding_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 opened_by_user_id uuid NOT NULL REFERENCES users(id),
 brand_id uuid REFERENCES brands(id),
 engagement_id uuid REFERENCES brand_engagements(id),
 locale text NOT NULL CHECK (locale IN ('en-US','es-MX')),
 status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','discarded')),
 -- The brand's sheet: field key -> { value, source, evidence?, seq }. Written only through the function that applies
 -- the rule "what a person wrote is not overwritten by anyone else".
 sheet jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(sheet)='object' AND octet_length(sheet::text) <= 1048576),
 -- What a person has typed into a form that was not sent yet: form id -> values.
 form_drafts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(form_drafts)='object' AND octet_length(form_drafts::text) <= 524288),
 last_seq integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 linked_at timestamptz,
 closed_at timestamptz,
 CHECK ((brand_id IS NULL) = (linked_at IS NULL)),
 CHECK (engagement_id IS NULL OR brand_id IS NOT NULL),
 CHECK ((status = 'open') = (closed_at IS NULL)),
 -- A conversation that ended well ended with its brand.
 CHECK (status <> 'completed' OR brand_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS brand_onboarding_conversations_open
 ON brand_onboarding_conversations (opened_by_user_id, updated_at DESC) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS brand_onboarding_conversations_brand
 ON brand_onboarding_conversations (brand_id, created_at DESC) WHERE brand_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS brand_onboarding_events (
 conversation_id uuid NOT NULL REFERENCES brand_onboarding_conversations(id),
 seq integer NOT NULL CHECK (seq >= 1),
 author text NOT NULL CHECK (author IN ('person','agent','system')),
 kind text NOT NULL CHECK (kind IN ('message','form','form_sent','attachment','step','sheet')),
 payload jsonb NOT NULL CHECK (jsonb_typeof(payload)='object' AND octet_length(payload::text) <= 262144),
 -- The person who wrote it, when a person did.
 actor_user_id uuid REFERENCES users(id),
 idempotency_key text CHECK (idempotency_key IS NULL OR char_length(idempotency_key) BETWEEN 8 AND 200),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (conversation_id, seq),
 CHECK ((author = 'person') = (actor_user_id IS NOT NULL)),
 -- A person sends a form and attaches; an agent or the system asks for a form and reports a step.
 CHECK (kind <> 'form_sent' OR author = 'person'),
 CHECK (kind NOT IN ('form','step') OR author <> 'person')
);
-- The same request sent twice is written once.
CREATE UNIQUE INDEX IF NOT EXISTS brand_onboarding_events_idempotency
 ON brand_onboarding_events (conversation_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
-- A form is sent once. What a person changes afterwards is a change of the sheet.
CREATE UNIQUE INDEX IF NOT EXISTS brand_onboarding_events_form_sent
 ON brand_onboarding_events (conversation_id, (payload->>'form_id')) WHERE kind = 'form_sent';

-- What a conversation is never changes: who opened it, when, in which language. Once tied to a brand it stays with
-- that brand, and once closed it stays as it was. Its log only grows. The row is never removed.
CREATE OR REPLACE FUNCTION guard_brand_onboarding_conversation() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 IF TG_OP <> 'UPDATE' THEN
  RAISE EXCEPTION 'brand_onboarding_conversation_immutable' USING ERRCODE = '23514';
 END IF;
 IF OLD.status <> 'open'
  OR NEW.id IS DISTINCT FROM OLD.id OR NEW.opened_by_user_id IS DISTINCT FROM OLD.opened_by_user_id
  OR NEW.locale IS DISTINCT FROM OLD.locale OR NEW.created_at IS DISTINCT FROM OLD.created_at
  OR NEW.last_seq < OLD.last_seq
  OR (OLD.brand_id IS NOT NULL AND NEW.brand_id IS DISTINCT FROM OLD.brand_id)
  OR (OLD.linked_at IS NOT NULL AND NEW.linked_at IS DISTINCT FROM OLD.linked_at)
  OR (OLD.engagement_id IS NOT NULL AND NEW.engagement_id IS DISTINCT FROM OLD.engagement_id) THEN
  RAISE EXCEPTION 'brand_onboarding_conversation_immutable' USING ERRCODE = '23514';
 END IF;
 IF NEW.engagement_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM brand_engagements engagement
  WHERE engagement.id = NEW.engagement_id AND engagement.brand_id = NEW.brand_id) THEN
  RAISE EXCEPTION 'brand_onboarding_conversation_brand_mismatch' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS brand_onboarding_conversations_guard ON brand_onboarding_conversations;
CREATE TRIGGER brand_onboarding_conversations_guard BEFORE UPDATE OR DELETE
 ON brand_onboarding_conversations FOR EACH ROW EXECUTE FUNCTION guard_brand_onboarding_conversation();
DROP TRIGGER IF EXISTS brand_onboarding_conversations_no_truncate ON brand_onboarding_conversations;
CREATE TRIGGER brand_onboarding_conversations_no_truncate BEFORE TRUNCATE
 ON brand_onboarding_conversations FOR EACH STATEMENT EXECUTE FUNCTION guard_brand_onboarding_conversation();

-- An event is written once, in order, into a conversation that is still open. It is never changed or removed.
CREATE OR REPLACE FUNCTION guard_brand_onboarding_event() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 IF TG_OP <> 'INSERT' THEN
  RAISE EXCEPTION 'brand_onboarding_event_immutable' USING ERRCODE = '23514';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM brand_onboarding_conversations conversation
  WHERE conversation.id = NEW.conversation_id AND conversation.status = 'open' AND conversation.last_seq + 1 = NEW.seq) THEN
  RAISE EXCEPTION 'brand_onboarding_event_out_of_order' USING ERRCODE = '23514';
 END IF;
 UPDATE brand_onboarding_conversations SET last_seq = NEW.seq, updated_at = clock_timestamp() WHERE id = NEW.conversation_id;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS brand_onboarding_events_guard ON brand_onboarding_events;
CREATE TRIGGER brand_onboarding_events_guard BEFORE INSERT OR UPDATE OR DELETE
 ON brand_onboarding_events FOR EACH ROW EXECUTE FUNCTION guard_brand_onboarding_event();
DROP TRIGGER IF EXISTS brand_onboarding_events_no_truncate ON brand_onboarding_events;
CREATE TRIGGER brand_onboarding_events_no_truncate BEFORE TRUNCATE
 ON brand_onboarding_events FOR EACH STATEMENT EXECUTE FUNCTION guard_brand_onboarding_event();

-- Closed like every table of the product: read and written only by the server, never through the public API.
ALTER TABLE brand_onboarding_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_onboarding_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE brand_onboarding_conversations FROM PUBLIC;
REVOKE ALL ON TABLE brand_onboarding_events FROM PUBLIC;
REVOKE ALL ON FUNCTION guard_brand_onboarding_conversation() FROM PUBLIC;
REVOKE ALL ON FUNCTION guard_brand_onboarding_event() FROM PUBLIC;
DO $$ DECLARE role_name text;BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON TABLE brand_onboarding_conversations FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON TABLE brand_onboarding_events FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON FUNCTION guard_brand_onboarding_conversation() FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON FUNCTION guard_brand_onboarding_event() FROM %I',role_name);
  END IF;
 END LOOP;
END $$;
RESET lock_timeout;
