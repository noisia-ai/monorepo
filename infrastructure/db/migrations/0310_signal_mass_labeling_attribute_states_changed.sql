-- Two things the state of a map's kept attributes did not say.
--
-- `changed_at`: when what is kept for the mentions of the map last changed. The country and the label of every mention
-- are read again after each pass of the classifier, and most of the time nothing changes: the read writes no row. The
-- state only said when it was last read (`refreshed_at`), and whoever keeps something computed from those attributes
-- (the default view of the Monitoring page) had to take every read for a change: four views computed again, about a
-- minute each on a large brand, for nothing. This says when a row was last written, or the sources they are read from
-- became others. Null until the first read after this migration: it is then taken to be `refreshed_at`.
--
-- `focus_base`: what the base of the category came to the last time it was resolved for this map, and what it was
-- resolved from. Resolving it reads the label and the text of every mention of the category; when none of that has
-- changed, the reader of the attributes can take what is kept instead of reading it all again. Null: not kept yet.
--
-- Additive and re-runnable: two columns that may be null on one table, no table, and nothing else.
SET lock_timeout='5s';
ALTER TABLE signal_mass_labeling_attribute_states ADD COLUMN IF NOT EXISTS changed_at timestamptz;
ALTER TABLE signal_mass_labeling_attribute_states ADD COLUMN IF NOT EXISTS focus_base jsonb;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='signal_mass_labeling_attribute_states_focus_base_object') THEN
  ALTER TABLE signal_mass_labeling_attribute_states ADD CONSTRAINT signal_mass_labeling_attribute_states_focus_base_object
   CHECK(focus_base IS NULL OR jsonb_typeof(focus_base)='object');
 END IF;
END $$;
RESET lock_timeout;
