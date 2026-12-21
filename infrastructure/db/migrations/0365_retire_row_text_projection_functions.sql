-- Replaced by the transition-table trigger in 0353. RESTRICT protects any remaining dependency.
SET lock_timeout='5s';
DROP FUNCTION IF EXISTS public.refresh_signal_mass_labeling_serving_text_v1() RESTRICT;
DROP FUNCTION IF EXISTS public.refresh_signal_mass_labeling_category_text_v1() RESTRICT;
RESET lock_timeout;
