-- R18 (NOI-163): who of the client has access to a brand.
-- A client person reaches a brand through a row of `user_brand_access` that
-- has not been revoked. Until now nothing gave that row to someone who was
-- invited: an invitation carried a role and an organization, and no brand.
-- This adds the brands an invitation carries, and a log of every change to
-- who can see a brand.
-- Additive: two tables, their indexes and their guards. No existing table is
-- altered. Safe to re-run. Server-side access only.

-- The brands a pending invitation opens. When the invited person signs in for
-- the first time, each of these becomes a row of `user_brand_access`.
-- Taking a brand back from an invitation is recorded here, not erased.
CREATE TABLE IF NOT EXISTS invitation_brand_grants (
 invitation_id uuid NOT NULL REFERENCES invitations(id),
 brand_id uuid NOT NULL REFERENCES brands(id),
 access_level text NOT NULL CHECK (access_level IN ('read', 'comment')),
 granted_by_user_id uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 revoked_at timestamptz,
 revoked_by_user_id uuid REFERENCES users(id),
 PRIMARY KEY (invitation_id, brand_id),
 CHECK ((revoked_at IS NULL) = (revoked_by_user_id IS NULL))
);
CREATE INDEX IF NOT EXISTS invitation_brand_grants_brand
 ON invitation_brand_grants (brand_id) WHERE revoked_at IS NULL;

-- An invitation opens only brands of the organization it invites to, and only
-- for a client. Whatever the caller checked, a row that would open another
-- client's brand, or a brand for a member of the team, is refused here.
-- What a grant is never changes; it can be taken back and given again.
CREATE OR REPLACE FUNCTION guard_invitation_brand_grant() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 IF TG_OP NOT IN ('INSERT', 'UPDATE') THEN
  RAISE EXCEPTION 'invitation_brand_grant_immutable' USING ERRCODE = '23514';
 END IF;
 IF TG_OP = 'UPDATE' AND (NEW.invitation_id IS DISTINCT FROM OLD.invitation_id
  OR NEW.brand_id IS DISTINCT FROM OLD.brand_id OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
  RAISE EXCEPTION 'invitation_brand_grant_immutable' USING ERRCODE = '23514';
 END IF;
 IF NOT EXISTS (
  SELECT 1 FROM invitations invitation JOIN brands brand ON brand.id = NEW.brand_id
  WHERE invitation.id = NEW.invitation_id AND invitation.organization_id = brand.organization_id
   AND invitation.primary_role IN ('client_admin', 'client_viewer')
 ) THEN
  RAISE EXCEPTION 'invitation_brand_grant_scope_mismatch' USING ERRCODE = '23514';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS invitation_brand_grants_guard ON invitation_brand_grants;
CREATE TRIGGER invitation_brand_grants_guard BEFORE INSERT OR UPDATE OR DELETE
 ON invitation_brand_grants FOR EACH ROW EXECUTE FUNCTION guard_invitation_brand_grant();
DROP TRIGGER IF EXISTS invitation_brand_grants_no_truncate ON invitation_brand_grants;
CREATE TRIGGER invitation_brand_grants_no_truncate BEFORE TRUNCATE
 ON invitation_brand_grants FOR EACH STATEMENT EXECUTE FUNCTION guard_invitation_brand_grant();

-- One row per change to who can see a brand: an invitation sent or taken
-- back, an invitation accepted by a first sign-in, access given to someone who
-- already had an account, access removed, and an account that had signed up
-- alone being placed in the client by the team. The person is named by email, which
-- is what the team typed and what stays readable if the account changes.
-- `actor_user_id` is empty only when nobody acted: the invited person's own
-- first sign-in.
CREATE TABLE IF NOT EXISTS access_audit_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 brand_id uuid NOT NULL REFERENCES brands(id),
 event text NOT NULL CHECK (event IN ('invited', 'invitation_revoked', 'invitation_accepted', 'account_placed', 'access_granted', 'access_revoked')),
 subject_email text NOT NULL CHECK (char_length(subject_email) BETWEEN 3 AND 320 AND subject_email = lower(subject_email)),
 subject_user_id uuid REFERENCES users(id),
 invitation_id uuid REFERENCES invitations(id),
 role text CHECK (role IS NULL OR role IN ('client_admin', 'client_viewer')),
 access_level text CHECK (access_level IS NULL OR access_level IN ('read', 'comment', 'admin')),
 actor_user_id uuid REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK (actor_user_id IS NOT NULL OR event = 'invitation_accepted'),
 CHECK (subject_user_id IS NOT NULL OR invitation_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS access_audit_events_brand
 ON access_audit_events (brand_id, created_at DESC);

-- The log is what people read to know who changed what, so a row can only be
-- added: never changed, never removed.
CREATE OR REPLACE FUNCTION reject_access_audit_event_change() RETURNS trigger
 LANGUAGE plpgsql SET search_path = public, extensions, pg_temp AS $$
BEGIN
 RAISE EXCEPTION 'access_audit_event_immutable' USING ERRCODE = '23514';
END $$;
DROP TRIGGER IF EXISTS access_audit_events_append_only ON access_audit_events;
CREATE TRIGGER access_audit_events_append_only BEFORE UPDATE OR DELETE
 ON access_audit_events FOR EACH ROW EXECUTE FUNCTION reject_access_audit_event_change();
DROP TRIGGER IF EXISTS access_audit_events_no_truncate ON access_audit_events;
CREATE TRIGGER access_audit_events_no_truncate BEFORE TRUNCATE
 ON access_audit_events FOR EACH STATEMENT EXECUTE FUNCTION reject_access_audit_event_change();

DO $$ DECLARE table_name text; role_name text; BEGIN
 FOREACH table_name IN ARRAY ARRAY['invitation_brand_grants', 'access_audit_events'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
  EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', table_name);
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
    EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', table_name, role_name);
   END IF;
  END LOOP;
 END LOOP;
 -- The guard functions are only for the triggers above.
 REVOKE ALL ON FUNCTION guard_invitation_brand_grant() FROM PUBLIC;
 REVOKE ALL ON FUNCTION reject_access_audit_event_change() FROM PUBLIC;
 FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
   EXECUTE format('REVOKE ALL ON FUNCTION guard_invitation_brand_grant() FROM %I', role_name);
   EXECUTE format('REVOKE ALL ON FUNCTION reject_access_audit_event_change() FROM %I', role_name);
  END IF;
 END LOOP;
END $$;
