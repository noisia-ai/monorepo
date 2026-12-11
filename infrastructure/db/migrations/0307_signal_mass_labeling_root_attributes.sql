-- What a screen filters a mention by, kept per mention of a map: its country (with the step of the rule that gave it)
-- and whether it is about the category. They were worked out on every read, over the whole map; kept here, a filter is
-- one more condition on the mentions a screen already counts, as the conversation segment is.
-- One function writes both tables (`refreshSignalMentionAttributesV1`), with the same statement the reader uses: there
-- is no second rule. The second table holds one row per map: what the first was written from, and when.
-- Additive and re-runnable: two new tables and nothing else.
SET lock_timeout='5s';
CREATE TABLE IF NOT EXISTS signal_mass_labeling_root_attributes (
 workspace_id uuid NOT NULL,
 map_id uuid NOT NULL,
 root_id uuid NOT NULL,
 -- The country and the step that gave it: the brand's own market question, the provider, or the page.
 country text CHECK(country IS NULL OR country<>''),
 country_source text CHECK(country_source IS NULL OR country_source IN('brand','provider','page')),
 -- «trata» / «de paso» / the word in another sense, as the pass about the category stored it. A mention that pass
 -- never read is undetermined.
 category_focus text NOT NULL DEFAULT 'undetermined' CHECK(category_focus IN('about','passing','other_sense','undetermined')),
 category_focus_probability double precision CHECK(category_focus_probability IS NULL OR category_focus_probability BETWEEN 0 AND 1),
 PRIMARY KEY(map_id,root_id),
 FOREIGN KEY(workspace_id,map_id) REFERENCES signal_mass_labeling_maps(workspace_id,id),
 CHECK((country IS NULL)=(country_source IS NULL)),
 CHECK(category_focus<>'undetermined' OR category_focus_probability IS NULL)
);
CREATE TABLE IF NOT EXISTS signal_mass_labeling_attribute_states (
 map_id uuid PRIMARY KEY,
 workspace_id uuid NOT NULL,
 -- What the attributes were read from: the brand's market question and the country of its options, the study whose
 -- pages were used, and the question about the category.
 sources_digest text NOT NULL,
 pages_study_id uuid,
 -- What the map holds, for the controls of a screen: no count over the map is needed to offer them.
 mentions integer NOT NULL CHECK(mentions>=0),
 countries jsonb NOT NULL CHECK(jsonb_typeof(countries)='array'),
 country_sources jsonb NOT NULL CHECK(jsonb_typeof(country_sources)='object'),
 category_focus jsonb NOT NULL CHECK(jsonb_typeof(category_focus)='object'),
 focus_asked boolean NOT NULL,
 -- When the read that wrote them began: whatever changed after that moment makes them out of date.
 refreshed_at timestamptz NOT NULL,
 FOREIGN KEY(workspace_id,map_id) REFERENCES signal_mass_labeling_maps(workspace_id,id)
);
ALTER TABLE signal_mass_labeling_root_attributes ENABLE ROW LEVEL SECURITY;
ALTER TABLE signal_mass_labeling_attribute_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE signal_mass_labeling_root_attributes FROM PUBLIC;
REVOKE ALL ON TABLE signal_mass_labeling_attribute_states FROM PUBLIC;
DO $$ DECLARE role_name text;BEGIN
 FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
   EXECUTE format('REVOKE ALL ON TABLE signal_mass_labeling_root_attributes FROM %I',role_name);
   EXECUTE format('REVOKE ALL ON TABLE signal_mass_labeling_attribute_states FROM %I',role_name);
  END IF;
 END LOOP;
END $$;
RESET lock_timeout;
