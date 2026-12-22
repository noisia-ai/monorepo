CREATE INDEX CONCURRENTLY IF NOT EXISTS agent_session_events_retention ON public.agent_session_events (received_at, event_id);
