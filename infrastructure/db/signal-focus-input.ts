// Shared by the automatic pass, the standalone focus readers and studies.
export const SIGNAL_STUDY_PARENT_TEXT_SQL_V1 = "CASE WHEN mention.content_type IN('comment','comments','comentario','comentarios') THEN NULLIF(btrim(mention.raw_metadata#>>'{row,context}'),'') END";
const body = "COALESCE(NULLIF(mention.text_clean,''),NULLIF(mention.text_raw,''),item.text)";
// A place is evidence about the review itself, even when the review already
// matches the lexicon. It is not a social post or a reason to force "about".
export const SIGNAL_CATEGORY_FOCUS_TEXT_SQL_V1 = `CASE WHEN mention.content_type='review'
  AND NULLIF(btrim(mention.raw_metadata#>>'{row,context}'),'') IS NOT NULL
  THEN concat('Place: ',left(mention.raw_metadata#>>'{row,context}',740),chr(10),'Review: ',${body})
  ELSE ${body} END`.replace(/\s+/gu," ");
