-- A person can mark a topic of the reviewed map as outside the brand's subject, or take the mark back. The mark is one
-- more appended correction: the latest one for a topic wins, nothing is rewritten and nothing leaves the map.
-- Additive and re-runnable: the list of operations gains one value.
ALTER TABLE signal_listening_human_edits DROP CONSTRAINT IF EXISTS signal_listening_human_edits_operation_check;
ALTER TABLE signal_listening_human_edits ADD CONSTRAINT signal_listening_human_edits_operation_check
 CHECK (operation IN ('remove_label', 'add_label', 'merge_topics', 'rename_topic', 'set_topic_scope'));
