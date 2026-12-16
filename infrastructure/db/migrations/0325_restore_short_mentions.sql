-- Length is descriptive only. Do not rewrite import receipts, duplicate links,
-- manual exclusions for other reasons, licenses or any sealed classification.
-- The normal mention triggers invalidate the workspaces' reading projections.
UPDATE public.mentions
SET inclusion_status = CASE WHEN NULLIF(btrim(text_clean), '') IS NULL THEN 'excluded' ELSE 'included' END,
    exclusion_reason = CASE WHEN NULLIF(btrim(text_clean), '') IS NULL THEN 'missing_text' ELSE NULL END,
    quality_flags = CASE
      -- Legacy arrays carry flag names. Preserve that shape for policy checks.
      WHEN jsonb_typeof(quality_flags) = 'array' THEN
        CASE WHEN quality_flags ? exclusion_reason THEN quality_flags
          ELSE quality_flags || jsonb_build_array(exclusion_reason) END
      ELSE (CASE WHEN jsonb_typeof(quality_flags) = 'object' THEN quality_flags
        WHEN quality_flags IS NULL OR quality_flags = 'null'::jsonb THEN '{}'::jsonb
        ELSE jsonb_build_object('previous_quality_flags', quality_flags) END) || jsonb_build_object(
      'previous_exclusion_reason', exclusion_reason,
      'short_text', NULLIF(btrim(text_clean), '') IS NOT NULL AND char_length(text_clean) < 30
    ) END
WHERE inclusion_status = 'excluded'
  AND exclusion_reason = 'text_under_30_chars';
