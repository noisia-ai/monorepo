-- What the Monitoring page shows of a brand when nobody chose a period or a filter, kept as it was computed: one row
-- per map and conversation segment. The page read it with one very large statement on every visit, over the whole map;
-- on a large brand that is about a minute. Kept here, the visit reads a row.
--
-- A row is only ever served for exactly what it was computed from. It says so itself: the kind of brand (a subject that
-- is consumed, or a matter of position) and the rule its trigger and barrier counts were read with, the sources a
-- reader may see (`rights_digest`), and a digest of everything else the page depends on (`state_key`: the map, its
-- topics and their selection, the brand's settings, the labels kept per mention, the answers of position). When any of
-- them is another one today, the row is not served and the page is computed as before.
--
-- One function writes it (`refreshSignalWorkspaceMonitoringAggregateV1`), with the statement the page itself reads
-- with: there is no second rule. Additive and re-runnable: one new table and nothing else.
SET lock_timeout='5s';
CREATE TABLE IF NOT EXISTS signal_workspace_monitoring_aggregates (
 workspace_id uuid NOT NULL,
 map_id uuid NOT NULL,
 conversation_segment text NOT NULL CHECK(conversation_segment IN('all','conversation','advertising','hashtags')),
 -- How the brand's subject is talked about, and the rule that read trigger and barrier, when the row was computed.
 stance_kind text NOT NULL CHECK(stance_kind IN('consumption','position')),
 direction_rule text NOT NULL CHECK(direction_rule<>''),
 state_key text NOT NULL CHECK(state_key ~ '^sha256:[0-9a-f]{64}$'),
 rights_digest text NOT NULL CHECK(rights_digest ~ '^sha256:[0-9a-f]{64}$'),
 -- The whole answer of the page for the default view, without what belongs to one reader (the digest of their scope).
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 computed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 compute_ms integer NOT NULL CHECK(compute_ms>=0),
 PRIMARY KEY(map_id,conversation_segment),
 FOREIGN KEY(workspace_id,map_id) REFERENCES signal_mass_labeling_maps(workspace_id,id)
);
-- Closed like every table of the product: read and written only by the server, never through the public API.
ALTER TABLE signal_workspace_monitoring_aggregates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_workspace_monitoring_aggregates FROM PUBLIC;
DO $$ DECLARE role_name text;BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON TABLE signal_workspace_monitoring_aggregates FROM %I',role_name);
  END IF;
 END LOOP;
END $$;
RESET lock_timeout;
