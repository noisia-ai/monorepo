// Legacy assets and reservations only recorded a key. Compare the complete scene
// (including ordered crop coordinates) against the revision in effect at creation.
// Both queries alias the scoped asset or reservation as entry.
export const scenesAtCreation = `
  SELECT jsonb_path_query((
    SELECT r.document FROM study_spec_revisions r
    WHERE r.study_id=entry.study_id AND r.created_at<=entry.created_at
    ORDER BY r.revision DESC LIMIT 1
  ), '$.plan.image_style.scenes[*]')`;

// The key is the first element in the compact JSON stored for versioned calls.
// Including the comma avoids matching keys that only share a prefix.
export const attemptPrefix = (key: string) => "[" + JSON.stringify(key) + ",";
export const scenePurchaseLimit = 3;
