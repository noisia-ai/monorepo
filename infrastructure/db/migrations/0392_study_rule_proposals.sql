SET lock_timeout = '5s';
CREATE TABLE study_rule_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  study_id uuid NOT NULL REFERENCES signal_studies(id),
  rule jsonb NOT NULL CHECK (jsonb_typeof(rule)='object'),
  corrections jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(corrections)='array'),
  status text NOT NULL DEFAULT 'propuesta' CHECK(status IN ('propuesta','aprobada','editada','descartada')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES users(id),
  CHECK ((status='propuesta')=(decided_by IS NULL))
);
CREATE UNIQUE INDEX study_rule_proposals_unique ON study_rule_proposals(study_id, md5(rule::text));
CREATE TABLE brand_logo_assets (
  brand_id uuid NOT NULL REFERENCES brands(id),
  name text NOT NULL,
  sha256 bytea NOT NULL CHECK(octet_length(sha256)=32),
  file bytea NOT NULL CHECK(octet_length(file) BETWEEN 1 AND 524288),
  step smallint NOT NULL CHECK(step BETWEEN 1 AND 3),
  source text NOT NULL,
  approved_by uuid NOT NULL REFERENCES users(id),
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(brand_id,name,sha256),
  CHECK (sha256=sha256(file))
);
-- Private study files and provenance stay together. No resource URL is a bearer token.
CREATE TABLE study_style_assets (
  study_id uuid NOT NULL REFERENCES signal_studies(id),
  key text NOT NULL CHECK (key ~ '^a_[0-9a-f]{12}$'),
  kind text NOT NULL CHECK (kind IN ('photo','upload','background','icon','candidate','proposal')),
  mime text NOT NULL,
  file bytea NOT NULL CHECK (octet_length(file) BETWEEN 1 AND 12582912),
  metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(study_id,key)
);
CREATE TABLE study_style_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES users(id),
  study_id uuid REFERENCES signal_studies(id),
  kind text NOT NULL CHECK(kind IN ('configuration','image','review','logo')),
  model text NOT NULL,
  scene text,
  reserved bigint NOT NULL CHECK(reserved>=0),
  spent bigint CHECK(spent>=0),
  settled_at timestamptz,
  organization_id uuid REFERENCES organizations(id),
  brand_id uuid REFERENCES brands(id),
  paused boolean NOT NULL DEFAULT false,
  pending jsonb CHECK (jsonb_typeof(pending)='object'),
  resumed_at timestamptz,
  continued_ceiling bigint CHECK(continued_ceiling>0),
  CHECK ((pending IS NOT NULL) = (paused AND resumed_at IS NULL)),
  CHECK (NOT paused OR (spent=0 AND settled_at IS NOT NULL)),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX study_style_calls_budget ON study_style_calls (study_id,actor_id,created_at);
CREATE TABLE study_rule_hits (
  layer_id uuid NOT NULL REFERENCES study_style_layers(id),
  rule_id text NOT NULL,
  last_hit timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(layer_id,rule_id)
);
ALTER TABLE study_rule_proposals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_rule_proposals FROM PUBLIC;
ALTER TABLE brand_logo_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE brand_logo_assets FROM PUBLIC;
ALTER TABLE study_style_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_style_assets FROM PUBLIC;
ALTER TABLE study_style_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_style_calls FROM PUBLIC;
ALTER TABLE study_rule_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_rule_hits FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_rule_proposals FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE brand_logo_assets FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_style_assets FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_style_calls FROM %I',r);
      EXECUTE format('REVOKE ALL ON TABLE study_rule_hits FROM %I',r);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
