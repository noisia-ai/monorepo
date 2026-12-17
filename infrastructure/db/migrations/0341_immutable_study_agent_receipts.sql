SET lock_timeout='5s';

ALTER TABLE study_agent_sessions RENAME CONSTRAINT study_agent_sessions_feature_check TO study_session_feature_allowed;
ALTER TABLE study_agent_receipts RENAME CONSTRAINT study_agent_receipts_feature_check TO study_receipt_feature_allowed;
ALTER TABLE study_agent_receipts ADD CONSTRAINT study_receipt_digest_length
  CHECK (octet_length(session_digest) = 32);

CREATE FUNCTION reject_study_receipt_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'study_receipt_immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER study_receipt_immutable BEFORE UPDATE OR DELETE ON study_agent_receipts
  FOR EACH ROW EXECUTE FUNCTION reject_study_receipt_change();

RESET lock_timeout;
