CREATE INDEX CONCURRENTLY IF NOT EXISTS mention_asset ON public.mentions USING btree (workspace_id,text_clean_sha256);
