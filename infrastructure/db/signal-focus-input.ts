// Shared by the automatic pass, the standalone focus readers and studies.
export const SIGNAL_STUDY_PARENT_TEXT_SQL_V1 = "CASE WHEN mention.content_type IN('comment','comments','comentario','comentarios') THEN NULLIF(btrim(mention.raw_metadata#>>'{row,context}'),'') END";
export const SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1 = "COALESCE(NULLIF(mention.text_clean,''),NULLIF(mention.text_raw,''),item.text)";
