CREATE INDEX CONCURRENTLY IF NOT EXISTS signal_listening_page_answers_v1 ON public.signal_listening_answers (workspace_id, root_id, question_id) INCLUDE (input_sha, probability, choice);
