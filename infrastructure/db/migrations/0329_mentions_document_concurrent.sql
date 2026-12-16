CREATE INDEX CONCURRENTLY IF NOT EXISTS mentions_document ON public.mentions USING gin (workspace_id,to_tsvector('simple'::regconfig,public.mention_fold(text_clean)));
