// A matching name alone says nothing about the contents. Keep source and slot boundaries
// even when the list is paginated. A successful replacement can itself follow several retries.
export const RESOLVED_IMPORT_SQL=`EXISTS (
  WITH RECURSIVE replacements AS (
    SELECT later.id,later.status FROM import_batches later
    WHERE later.workspace_id=batch.workspace_id AND later.data_source_id=batch.data_source_id
      AND later.acquisition_slot_id IS NOT DISTINCT FROM batch.acquisition_slot_id
      AND later.connector_run_id IS NULL AND later.created_at>=batch.created_at AND later.id<>batch.id
      AND (later.supersedes_import_batch_id=batch.id OR
        (batch.source_file_hash IS NOT NULL AND later.source_file_hash=batch.source_file_hash))
    UNION
    SELECT later.id,later.status FROM replacements prev JOIN import_batches later ON later.supersedes_import_batch_id=prev.id
    WHERE later.workspace_id=batch.workspace_id AND later.data_source_id=batch.data_source_id
      AND later.acquisition_slot_id IS NOT DISTINCT FROM batch.acquisition_slot_id AND later.connector_run_id IS NULL
  ) SELECT 1 FROM replacements WHERE status='completed'
)`;
