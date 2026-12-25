-- A sealed import remains immutable. One continuation owns its remaining work,
-- independently of the next scheduled window. Preserve the old uniqueness
-- rule for ordinary jobs before retiring its narrower index.
SET lock_timeout='5s';
ALTER TABLE public.signal_connector_runs ADD COLUMN repair_of uuid,
 ADD FOREIGN KEY (workspace_id,repair_of) REFERENCES public.signal_connector_runs(workspace_id,id),
 ADD CHECK (repair_of IS DISTINCT FROM id);
CREATE UNIQUE INDEX signal_connector_one_repair ON public.signal_connector_runs(repair_of) WHERE repair_of IS NOT NULL;
CREATE UNIQUE INDEX signal_connector_busy_lane ON public.signal_connector_runs(workspace_id,query_id,mode,(repair_of IS NOT NULL))
 WHERE status NOT IN ('failed','accepted','empty','partial');
DROP INDEX public.signal_connector_busy;
CREATE INDEX signal_connector_gaps ON public.signal_connector_runs(due_at)
 WHERE status='partial' AND repair_of IS NULL;
RESET lock_timeout;
