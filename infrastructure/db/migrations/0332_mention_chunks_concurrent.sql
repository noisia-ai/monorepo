CREATE INDEX CONCURRENTLY IF NOT EXISTS mention_chunks ON public.signal_corpus_text_assets USING gin (workspace_id,(chunks->'chunks') jsonb_path_ops);
