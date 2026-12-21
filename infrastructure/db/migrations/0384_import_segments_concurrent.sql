CREATE INDEX CONCURRENTLY IF NOT EXISTS signal_import_segments_by_root ON public.signal_mass_labeling_root_segments (workspace_id, root_id);
