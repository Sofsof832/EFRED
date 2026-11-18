-- supabase/sql/answer_translations_rollback.sql
-- "Übersetzen" removed from the app (14 Nov 2026). Only needed if
-- answer_translations.sql was already run in Supabase. Removes the cache
-- table (and every stored translation) and its helper function.
-- Nothing else uses them. Idempotent.
--
-- Also delete the deployed function in a terminal:
--   npx supabase functions delete translate-answer
-- Optional secrets TRANSLATE_USER_DAILY / TRANSLATE_MONTHLY_CAP /
-- TRANSLATE_MODEL can be removed with `npx supabase secrets unset <NAME>`
-- if you set them. CLAUDE_API_KEY stays (world-drafts and twin use it).

begin;
drop function if exists public.translation_month_count();
drop table if exists public.answer_translations;
commit;
