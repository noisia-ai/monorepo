SET lock_timeout = '5s';
-- Match only verified terminal states of the eight source tables.
CREATE OR REPLACE FUNCTION public.signal_pipeline_closed_v1(stage_name text, state_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog AS $$
  SELECT coalesce(CASE stage_name
    WHEN 'import' THEN state_name IN ('completed','failed') -- 0080
    WHEN 'preparation' THEN state_name IN ('completed','failed','canceled','superseded') -- 0132
    WHEN 'vectors' THEN state_name IN ('completed','failed','stale','outcome_unknown','canceled') -- 0133
    WHEN 'map' THEN state_name IN ('ready','completed','failed') -- 0127, ready writes completed_at
    WHEN 'extension' THEN state_name IN ('completed','failed') -- 0306
    WHEN 'classification' THEN state_name IN ('completed','failed','canceled') -- 0221
    WHEN 'listening' THEN state_name IN ('completed','failed','cap_reached','canceled') -- 0295
    WHEN 'study' THEN state_name IN ('completed','failed','canceled') -- 0297
    ELSE false END,false)
$$;
REVOKE ALL ON FUNCTION public.signal_pipeline_closed_v1(text,text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.signal_pipeline_clock_v1() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  moment timestamptz:=clock_timestamp();
  step text:=TG_ARGV[0];
  done_count bigint:=0;
  expected bigint;
  provider_time bigint;
  db_time bigint;
  raw_time bigint;
  active boolean:=NEW.status IN ('running','processing');
  -- 0080 uses processing. 0127, 0132-33, 0221, 0295, 0297 and 0306 use running.
  closed boolean:=public.signal_pipeline_closed_v1(step,NEW.status::text);
BEGIN
  IF NEW.workspace_id IS NULL THEN RETURN NEW; END IF;
  CASE step
    WHEN 'import' THEN
      done_count:=NEW.progress_record_count;
      -- No estimate until a row denominator exists. File bytes are a different unit.
      expected:=nullif(NEW.record_count,0);
    WHEN 'preparation' THEN
      done_count:=(NEW.counts->>'processed_roots')::bigint;
      expected:=(NEW.counts->>'total_roots')::bigint;
    WHEN 'vectors' THEN
      IF NEW.input_contract IS DISTINCT FROM 'corpus' THEN RETURN NEW; END IF;
      done_count:=(NEW.counts->>'completed_roots')::bigint;
      expected:=(NEW.counts->>'eligible_roots')::bigint;
      IF closed THEN
        SELECT sum(extract(epoch FROM upper(span)-lower(span))*1000)::bigint INTO provider_time
        FROM unnest((SELECT range_agg(tstzrange(sent_at,response_at,'[)')) FROM public.signal_workspace_embedding_calls
          WHERE run_id=NEW.id AND response_at>=sent_at)) AS spans(span);
      END IF;
    WHEN 'map' THEN
      IF NEW.input_contract IS DISTINCT FROM 'workspace-topic-engine-v1' THEN RETURN NEW; END IF;
      done_count:=NEW.processed_roots;
      expected:=NEW.denominator;
      IF closed THEN
        SELECT sum(extract(epoch FROM upper(span)-lower(span))*1000)::bigint INTO provider_time
        FROM unnest((SELECT range_agg(tstzrange(sent_at,response_received_at,'[)')) FROM public.engine_cost_events
          WHERE catalog_execution_id=NEW.id AND response_received_at>=sent_at)) AS spans(span);
      END IF;
    WHEN 'classification' THEN
      IF NEW.kind<>'mass_labeling' THEN RETURN NEW; END IF;
      expected:=(NEW.counts->>'pending')::bigint;
    WHEN 'listening' THEN
      IF NEW.kind<>'listening' THEN RETURN NEW; END IF;
      done_count:=NEW.roots_done;
      IF TG_OP='INSERT' THEN
        SELECT root_count INTO expected FROM public.signal_mass_labeling_maps
          WHERE workspace_id=NEW.workspace_id AND id=(NEW.plan->>'map_id')::uuid;
      END IF;
      db_time:=coalesce((NEW.receipt#>>'{stream,load_ms}')::bigint,0)+(NEW.receipt->>'database_write_ms')::bigint;
      raw_time:=(NEW.receipt->>'raw_upload_ms')::bigint;
    ELSE NULL;
  END CASE;
  INSERT INTO public.signal_pipeline_stage_timings AS t
    (workspace_id,stage,run_id,status,queued_at,started_at,finished_at,items,total,database_ms,storage_ms,provider_ms)
    VALUES(NEW.workspace_id,step,NEW.id,NEW.status,moment,
      CASE WHEN active OR closed THEN moment END,CASE WHEN closed THEN moment END,
      coalesce(done_count,0),expected,db_time,raw_time,provider_time)
  ON CONFLICT(workspace_id,stage,run_id) DO UPDATE SET
    status=excluded.status, started_at=coalesce(t.started_at,excluded.started_at),
    finished_at=CASE WHEN closed THEN coalesce(t.finished_at,moment) END,
    waiting_ms=CASE WHEN t.started_at IS NULL AND excluded.started_at IS NOT NULL
      THEN greatest(0,extract(epoch FROM moment-t.queued_at)*1000)::bigint ELSE t.waiting_ms END,
    total=greatest(t.total,expected), items=CASE
      WHEN step='classification' THEN greatest(t.items,t.total-expected)
      WHEN closed AND NEW.status IN ('completed','ready') THEN
      greatest(t.items,done_count,t.total,expected) ELSE greatest(t.items,done_count) END,
    provider_ms=coalesce(provider_time,t.provider_ms),database_ms=coalesce(db_time,t.database_ms),storage_ms=coalesce(raw_time,t.storage_ms),
    idle_reported=CASE WHEN active THEN false ELSE t.idle_reported END;
  RETURN NEW;
EXCEPTION WHEN data_exception THEN
  -- Optional measurements must not undo a worker's commit.
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.signal_pipeline_clock_v1() FROM PUBLIC;

CREATE OR REPLACE TRIGGER signal_pipeline_clock AFTER INSERT OR UPDATE OF status,record_count
ON public.import_batches FOR EACH ROW EXECUTE FUNCTION public.signal_pipeline_clock_v1('import');

-- Close old clocks and invalidate only spurious streaks left by 0354.
UPDATE public.signal_pipeline_stage_timings SET finished_at=clock_timestamp(),slow_samples=0
WHERE finished_at IS NULL AND public.signal_pipeline_closed_v1(stage,status);
UPDATE public.signal_pipeline_stage_timings t SET items=b.progress_record_count,total=nullif(b.record_count,0),slow_samples=0
FROM public.import_batches b WHERE t.stage='import' AND t.finished_at IS NULL
  AND t.workspace_id=b.workspace_id AND t.run_id=b.id;
UPDATE public.signal_pipeline_stage_timings SET slow_samples=0
WHERE finished_at IS NULL AND (items=0 OR total IS NULL OR stage IN ('study','extension'));
DELETE FROM public.signal_pipeline_stage_events
WHERE event='pipeline_stage_behind_budget' AND (items=0 OR total IS NULL OR stage IN ('study','extension'));

CREATE OR REPLACE FUNCTION public.signal_pipeline_sample_v1() RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE r public.signal_pipeline_stage_timings%ROWTYPE;
  moment timestamptz:=clock_timestamp();
  elapsed bigint; eta numeric; budget numeric; cause_name text; streak int;
  stage_order text[]:=ARRAY['import','preparation','vectors','map','extension','classification','listening','study'];
BEGIN
  FOR r IN SELECT * FROM public.signal_pipeline_stage_timings
    WHERE finished_at IS NULL AND next_sample<=moment ORDER BY next_sample LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
    elapsed:=greatest(1,extract(epoch FROM moment-coalesce(r.started_at,r.queued_at))*1000)::bigint;
    IF r.started_at IS NULL THEN r.waiting_ms:=elapsed; END IF;
    IF r.stage='import' THEN
      -- Sample once a minute instead of rewriting the clock on every CSV tick.
      r.items:=greatest(r.items,(SELECT progress_record_count FROM public.import_batches
        WHERE workspace_id=r.workspace_id AND id=r.run_id));
    ELSIF r.stage='map' THEN
      SELECT sum(extract(epoch FROM upper(span)-lower(span))*1000)::bigint INTO r.provider_ms
      FROM unnest((SELECT range_agg(tstzrange(sent_at,coalesce(response_received_at,moment),'[)'))
        FROM public.engine_cost_events WHERE catalog_execution_id=r.run_id AND sent_at IS NOT NULL
        AND coalesce(response_received_at,moment)>=sent_at)) AS spans(span);
    ELSIF r.stage='classification' AND r.started_at IS NOT NULL THEN
      SELECT greatest(r.items,count(*)) INTO r.items FROM public.signal_labeling_calls WHERE run_id=r.run_id AND status='settled';
    END IF;
    budget:=60000*CASE r.stage WHEN 'import' THEN 3 WHEN 'preparation' THEN 1 WHEN 'vectors' THEN 8
      WHEN 'map' THEN 12 WHEN 'extension' THEN 3 WHEN 'classification' THEN 25 WHEN 'listening' THEN 25 ELSE 10 END
      *greatest(1,coalesce(r.total,0)/100000.0);
    eta:=CASE WHEN r.status IN ('running','processing') AND r.started_at IS NOT NULL
      AND r.stage NOT IN ('study','extension') AND r.items>0 AND r.total>r.items THEN elapsed::numeric*(r.total-r.items)/r.items END;
    streak:=CASE WHEN eta>1.5*budget THEN r.slow_samples+1 ELSE 0 END;
    cause_name:=CASE greatest(r.provider_ms,r.database_ms,r.storage_ms,r.waiting_ms)
      WHEN r.provider_ms THEN 'provider' WHEN r.database_ms THEN 'database'
      WHEN r.storage_ms THEN 'storage' ELSE 'waiting' END;
    UPDATE public.signal_pipeline_stage_timings SET next_sample=moment+interval '60 seconds',
      slow_samples=streak, waiting_ms=r.waiting_ms,items=greatest(items,r.items),provider_ms=r.provider_ms
      WHERE workspace_id=r.workspace_id AND stage=r.stage AND run_id=r.run_id;
    INSERT INTO public.signal_pipeline_stage_events(workspace_id,stage,run_id,event,items,total,elapsed_ms,waiting_ms,cause)
    SELECT r.workspace_id,r.stage,r.run_id,e,r.items,r.total,elapsed,r.waiting_ms,cause_name
      FROM unnest(CASE WHEN streak=3 THEN ARRAY['pipeline_stage_progress','pipeline_stage_behind_budget']
        ELSE ARRAY['pipeline_stage_progress'] END) e;
  END LOOP;
  FOR r IN SELECT * FROM public.signal_pipeline_stage_timings WHERE NOT idle_reported
    AND finished_at<=moment-interval '2 minutes' ORDER BY finished_at LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
    UPDATE public.signal_pipeline_stage_timings SET idle_reported=true
      WHERE workspace_id=r.workspace_id AND stage=r.stage AND run_id=r.run_id;
    IF r.stage<>'study' AND r.status IN ('completed','ready') AND NOT EXISTS(
      SELECT FROM public.signal_pipeline_stage_timings t WHERE t.workspace_id=r.workspace_id
      AND (t.queued_at>r.finished_at OR (array_position(stage_order,t.stage)>array_position(stage_order,r.stage)
        AND (t.finished_at IS NULL OR t.finished_at>=r.finished_at)))
      AND t.started_at IS NOT NULL) THEN
      INSERT INTO public.signal_pipeline_stage_events(workspace_id,stage,run_id,event,items,total,elapsed_ms,waiting_ms)
      VALUES(r.workspace_id,r.stage,r.run_id,'pipeline_stage_idle',r.items,r.total,0,
        (extract(epoch FROM moment-r.finished_at)*1000)::bigint);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.signal_pipeline_sample_v1() FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.signal_pipeline_closed_v1(text,text),public.signal_pipeline_clock_v1(),public.signal_pipeline_transition_v1(),public.signal_pipeline_sample_v1() FROM %I',role_name);
    END IF;
  END LOOP;
END $$;
RESET lock_timeout;
