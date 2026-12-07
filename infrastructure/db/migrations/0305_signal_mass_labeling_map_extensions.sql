-- A map can be the next one of a family: the same topics, with the mentions a new load brought added to the ones the
-- family already held. The row says which map it extends, which map began the family, and what the extension did
-- (how many mentions it copied, how many are new, how many changed and how many left).
-- Additive and re-runnable: three nullable columns on a table whose rows are never updated, and one index.
-- Every lock it needs is asked for with a short wait: if a pass is writing, it stops at once instead of queueing
-- behind it and holding everybody else. Run it again in a quiet moment.
SET lock_timeout='5s';
ALTER TABLE signal_mass_labeling_maps ADD COLUMN IF NOT EXISTS extends_map_id uuid;
ALTER TABLE signal_mass_labeling_maps ADD COLUMN IF NOT EXISTS family_map_id uuid;
ALTER TABLE signal_mass_labeling_maps ADD COLUMN IF NOT EXISTS extension jsonb;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='signal_mass_labeling_maps_extension_whole') THEN
  ALTER TABLE signal_mass_labeling_maps ADD CONSTRAINT signal_mass_labeling_maps_extension_whole
   CHECK ((extends_map_id IS NULL AND family_map_id IS NULL AND extension IS NULL)
     OR (extends_map_id IS NOT NULL AND family_map_id IS NOT NULL AND extends_map_id<>id AND family_map_id<>id
       AND extension IS NOT NULL AND jsonb_typeof(extension)='object'));
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='signal_mass_labeling_maps_extends_fk') THEN
  ALTER TABLE signal_mass_labeling_maps ADD CONSTRAINT signal_mass_labeling_maps_extends_fk
   FOREIGN KEY (workspace_id,extends_map_id) REFERENCES signal_mass_labeling_maps(workspace_id,id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='signal_mass_labeling_maps_family_fk') THEN
  ALTER TABLE signal_mass_labeling_maps ADD CONSTRAINT signal_mass_labeling_maps_family_fk
   FOREIGN KEY (workspace_id,family_map_id) REFERENCES signal_mass_labeling_maps(workspace_id,id);
 END IF;
END $$;
-- One extension of a map per revision of the corpus: asking twice finds the first.
CREATE UNIQUE INDEX IF NOT EXISTS signal_mass_labeling_maps_extension_once
 ON signal_mass_labeling_maps (workspace_id, extends_map_id, input_revision) WHERE extends_map_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS signal_mass_labeling_maps_family
 ON signal_mass_labeling_maps (workspace_id, family_map_id) WHERE family_map_id IS NOT NULL;

-- The classification of a mention goes with it to the next map of its family: the same call backs its result there.
-- So a call is the only one of its map, not the only one of all. The new guarantee is in place before the old one goes.
CREATE UNIQUE INDEX IF NOT EXISTS signal_mass_labeling_results_map_call ON signal_mass_labeling_results (map_id, call_id);
CREATE INDEX IF NOT EXISTS signal_mass_labeling_results_call ON signal_mass_labeling_results (call_id);
ALTER TABLE signal_mass_labeling_results DROP CONSTRAINT IF EXISTS signal_mass_labeling_results_call_id_key;

-- The guard of a result, as it stands (0282), with one more case: a carried result. Everything else it checks is the
-- same: the mention, its digest, the status, the probabilities and the error are the ones the call stored, and the
-- answers are the ones its labeler asks. Only the two checks that tie a result to the map and the run of its call step
-- aside for a carried one, whose map is another.
CREATE OR REPLACE FUNCTION guard_signal_mass_labeling_result_v1() RETURNS trigger
 LANGUAGE plpgsql SET search_path=public,extensions,pg_temp AS $$
DECLARE call signal_labeling_calls%ROWTYPE; item signal_mass_labeling_items%ROWTYPE;
  stored jsonb; answer record; expected integer; identity jsonb; product boolean; topic_count integer; interest_count integer; carried boolean;
BEGIN
 SELECT * INTO call FROM signal_labeling_calls WHERE workspace_id=NEW.workspace_id AND id=NEW.call_id;
 SELECT * INTO item FROM signal_mass_labeling_items WHERE workspace_id=NEW.workspace_id AND map_id=NEW.map_id AND root_id=NEW.root_id;
 stored:=call.results->0;
 -- A result is carried when the map it is written on extends another map, and that map holds this very result (the
 -- same call, of the same run) for this mention. The map it extends may hold it carried too: a family goes on.
 carried:=call.inputs->0->>'map_id' IS DISTINCT FROM NEW.map_id::text AND EXISTS(
   SELECT 1 FROM signal_mass_labeling_maps map
   JOIN signal_mass_labeling_results prior ON prior.workspace_id=map.workspace_id AND prior.map_id=map.extends_map_id
     AND prior.root_id=NEW.root_id AND prior.call_id=NEW.call_id AND prior.run_id=NEW.run_id
   WHERE map.workspace_id=NEW.workspace_id AND map.id=NEW.map_id AND map.extends_map_id IS NOT NULL);
 SELECT labeler.identity INTO identity FROM signal_labeling_runs run
  JOIN signal_labeler_versions labeler ON labeler.id=run.labeler_version_id WHERE run.id=NEW.run_id;
 product:=COALESCE(identity#>>'{params,request_version}'='mass-labeling-jev-v2',false);
 topic_count:=CASE WHEN product THEN least(4,jsonb_array_length(item.candidates)) ELSE jsonb_array_length(item.candidates) END;
 interest_count:=CASE WHEN product THEN jsonb_array_length(identity#>'{params,interests}') ELSE 0 END;
 IF call.run_id IS DISTINCT FROM NEW.run_id OR NOT call.results_applied OR jsonb_array_length(call.inputs)<>1
   OR jsonb_array_length(call.results)<>1 OR (NOT carried AND call.inputs->0->>'map_id' IS DISTINCT FROM NEW.map_id::text)
   OR call.inputs->0->>'root_id' IS DISTINCT FROM NEW.root_id::text
   OR call.inputs->0->>'input_digest' IS DISTINCT FROM item.input_digest
   OR stored->>'root_id' IS DISTINCT FROM NEW.root_id::text
   OR stored->>'input_digest' IS DISTINCT FROM item.input_digest
   OR stored->>'status' IS DISTINCT FROM NEW.status
   OR COALESCE(stored->'probabilities','{}'::jsonb) IS DISTINCT FROM NEW.probabilities
   OR stored->>'error_code' IS DISTINCT FROM NEW.error_code
   OR (NOT carried AND NOT EXISTS(SELECT 1 FROM signal_mass_labeling_runs mass WHERE mass.workspace_id=NEW.workspace_id
     AND mass.map_id=NEW.map_id AND mass.run_id=NEW.run_id)) THEN
  RAISE EXCEPTION 'mass_labeling_result_lineage_invalid' USING ERRCODE='23514';
 END IF;
 IF NEW.status IN('labeled','abstained') THEN
  expected:=CASE WHEN product THEN 3+topic_count+interest_count ELSE 5+topic_count END;
  IF call.status<>'settled' OR call.raw_sha256 IS NULL OR call.settled_micro_usd IS NULL
    OR (SELECT count(*) FROM jsonb_object_keys(NEW.probabilities))<>expected THEN
   RAISE EXCEPTION 'mass_labeling_probabilities_incomplete' USING ERRCODE='23514';
  END IF;
  FOR answer IN SELECT * FROM jsonb_each(NEW.probabilities) LOOP
   IF answer.key='promotion' OR NOT product AND answer.key IN('relevance','spam')
     OR answer.key ~ '^topic_[0-7]$' OR product AND EXISTS(SELECT 1 FROM jsonb_array_elements(identity#>'{params,interests}') i WHERE answer.key='interest_'||(i->>'key')) THEN
    IF answer.value->>'type' IS DISTINCT FROM 'noul' OR jsonb_typeof(answer.value->'noul') IS DISTINCT FROM 'number'
      OR (answer.value->>'noul')::numeric NOT BETWEEN 0 AND 1 THEN
     RAISE EXCEPTION 'mass_labeling_probability_invalid' USING ERRCODE='23514';
    END IF;
   ELSIF answer.key IN('voice','trigger_barrier') THEN
    IF answer.value->>'type' IS DISTINCT FROM 'choice' OR jsonb_typeof(answer.value->'probabilities') IS DISTINCT FROM 'object' THEN
     RAISE EXCEPTION 'mass_labeling_choice_invalid' USING ERRCODE='23514';
    END IF;
   ELSE RAISE EXCEPTION 'mass_labeling_question_invalid' USING ERRCODE='23514';
   END IF;
  END LOOP;
  IF NOT (NEW.probabilities ?& (CASE WHEN product THEN ARRAY['promotion','voice','trigger_barrier']
      ELSE ARRAY['relevance','promotion','spam','voice','trigger_barrier'] END))
    OR EXISTS(SELECT 1 FROM generate_series(0,topic_count-1) ordinal WHERE NOT NEW.probabilities ? ('topic_'||ordinal::text))
    OR product AND EXISTS(SELECT 1 FROM jsonb_array_elements(identity#>'{params,interests}') i WHERE NOT NEW.probabilities ? ('interest_'||(i->>'key'))) THEN
   RAISE EXCEPTION 'mass_labeling_probabilities_incomplete' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
RESET lock_timeout;
