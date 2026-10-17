-- today_approval_m1_rollback.sql — undoes today_approval_m1.sql.
-- DRAFT — run only if M1 has to be reverted. Must NOT be run after M3 (the
-- M3 picker would then reference a column whose guard is gone; roll back
-- M3 first).
--
-- Removes the guard trigger and its function, the admin RPC, the partial
-- index and the check constraint. KEEPS the today_* columns and their
-- values by default: they hold editorial decisions that would otherwise be
-- lost, and nothing reads them before M3. Uncomment the last block to drop
-- them too (irreversible loss of all approvals/rejections).
--
-- Touches no picker, ensure_daily_questions or admin daily function, and no
-- question content. Idempotent.

drop trigger if exists questions_today_status_guard on public.questions;
drop function if exists public.questions_today_status_guard();
drop function if exists public.admin_set_today_status(uuid, text, text);
drop index if exists public.idx_questions_today_approved;
alter table public.questions drop constraint if exists questions_today_status_check;

-- Optional, destructive for editorial data:
-- alter table public.questions
--   drop column if exists today_review_note,
--   drop column if exists today_reviewed_by,
--   drop column if exists today_reviewed_at,
--   drop column if exists today_status;
