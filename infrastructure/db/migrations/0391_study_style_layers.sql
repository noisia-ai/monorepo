-- Immutable snapshots. NULL creator identifies the bootstrap and imported revisions.
SET lock_timeout = '5s';
CREATE TABLE study_style_layers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL CHECK (scope IN ('noisia','organization','brand','study')),
  organization_id uuid REFERENCES organizations(id),
  brand_id uuid REFERENCES brands(id),
  study_id uuid REFERENCES signal_studies(id),
  revision integer NOT NULL CHECK (revision > 0),
  tokens jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(tokens)='object'),
  rules jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(rules)='array'),
  locks text[] NOT NULL DEFAULT '{}',
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 500),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((organization_id IS NOT NULL) = (scope <> 'noisia')),
  CHECK ((brand_id IS NOT NULL) = (scope IN ('brand','study'))),
  CHECK ((study_id IS NOT NULL) = (scope = 'study')),
  UNIQUE NULLS NOT DISTINCT (scope, organization_id, brand_id, study_id, revision)
);
ALTER TABLE study_style_layers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE study_style_layers FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON TABLE study_style_layers FROM %I',r);
    END IF;
  END LOOP;
END $$;

INSERT INTO study_style_layers(scope,revision,reason,rules) VALUES
('noisia',1,'Study defaults','[
 {"id":"closing","layer":"noisia","status":"aprobada","text":"Close with recommendations backed by a precedent or marked open territory, a one-sentence answer and a signature.","check":{"kind":"gate","gate":"cierre_con_recomendaciones"}},
 {"id":"sources","layer":"noisia","status":"aprobada","text":"Start with search trends, then reviews.","check":{"kind":"prompt","params":{"order":["busquedas","resenas"]}}},
 {"id":"aprobacion","layer":"noisia","status":"aprobada","text":"Continue automatically through the plan, three statements and story list.","check":{"kind":"limit","gate":"aprobacion","params":{"plan":"automatico","tres_frases":"automatico","historias":"automatico"}}},
 {"id":"photo","layer":"noisia","status":"aprobada","text":"Use candid documentary photographs of everyday adults for covers and chapter dividers. Vary expressions, settings and framing.","check":{"kind":"prompt"}}
]');
-- Keep named accents and icon sets as tokens so the pinned edition can still render them.
-- The legacy alternate mark has no approved asset in the new system.
INSERT INTO study_style_layers(scope, organization_id, brand_id, revision, tokens, reason)
SELECT CASE WHEN brand_id IS NULL THEN 'organization' ELSE 'brand' END,
  organization_id, brand_id, revision,
  jsonb_strip_nulls(jsonb_build_object(
    'logo', CASE settings->>'logo' WHEN 'noisia' THEN 'noisia' WHEN 'faro' THEN 'ninguno' END,
    'firma', CASE WHEN settings->>'logo'='faro' THEN '' END,
    'accent', settings->>'accent', 'icons', settings->>'icons',
    'legacyLogo', settings->>'logo'
  )), 'Imported study theme'
FROM study_theme_layers;
RESET lock_timeout;
