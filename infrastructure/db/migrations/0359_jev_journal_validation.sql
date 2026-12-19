SET lock_timeout = '5s';
ALTER TABLE signal_labeling_calls VALIDATE CONSTRAINT jev_journal_bounds;
RESET lock_timeout;
