CREATE INDEX CONCURRENTLY IF NOT EXISTS signal_registry_keys_v1 ON public.mentions(workspace_id,published_at DESC,id DESC) WHERE canonical_mention_id=id;
