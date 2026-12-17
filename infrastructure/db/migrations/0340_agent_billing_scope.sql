-- Distinguish work performed by the same session runtime. Existing rows
-- were all study conversations. Keep the original constraints and grants.
ALTER TABLE study_agent_sessions ADD COLUMN feature text NOT NULL DEFAULT 'studies'
  CHECK(feature IN ('studies','questions','connectors'));
ALTER TABLE study_agent_receipts ADD COLUMN feature text NOT NULL DEFAULT 'studies'
  CHECK(feature IN ('studies','questions','connectors'));
