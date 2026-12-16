CREATE INDEX CONCURRENTLY IF NOT EXISTS mention_neighbors ON public.signal_workspace_chunk_embeddings USING hnsw (embedding vector_cosine_ops);
