CREATE INDEX CONCURRENTLY IF NOT EXISTS signal_labeling_progress_v1 ON public.signal_mass_labeling_results(workspace_id,map_id,run_id,created_at) WHERE status IN ('labeled','abstained');
