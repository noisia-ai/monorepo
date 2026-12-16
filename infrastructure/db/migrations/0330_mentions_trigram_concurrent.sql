CREATE INDEX CONCURRENTLY IF NOT EXISTS mentions_trigram ON public.mentions USING gin (workspace_id,public.mention_fold(text_clean) gin_trgm_ops);
