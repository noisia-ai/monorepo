-- Existing server-only table retains its RLS and grants. Cover page lookups
-- without copying the full probability distribution or raw question payload.
CREATE INDEX IF NOT EXISTS signal_listening_page_answers_v1
  ON signal_listening_answers (workspace_id, root_id, question_id)
  INCLUDE (input_sha, probability, choice);
