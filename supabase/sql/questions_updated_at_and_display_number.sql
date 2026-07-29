-- questions_updated_at_and_display_number.sql
-- Two admin-panel bulk-editing aids for app/(tabs)/admin/index.tsx's "Alle
-- Fragen" list and the "Tagesfragen" daily-slot picker:
--   1. updated_at, auto-maintained via trigger, so the admin can sort by
--      "what did I just edit" instead of only category/text.
--   2. display_number, a simple 1,2,3... running number across ALL
--      questions (not per-category), assigned once at creation and never
--      reused, so the admin can jump straight to a specific question by
--      number instead of scrolling/searching by text.
--
-- No tracked migration system in this project (see the note in
-- get_random_question_overload_fix.sql) — run this file once, by hand, in
-- the Supabase SQL editor.

-- ============================================================
-- 1. updated_at
-- ============================================================
-- Added nullable first and backfilled from created_at (not `default now()`
-- immediately) — a straight `add column ... not null default now()` would
-- stamp every EXISTING question with the current instant, making the
-- entire catalog appear to have just been edited, which defeats the whole
-- point of sorting by "most recently edited". Backfilling from created_at
-- instead means an untouched question sorts by when it was written, and
-- only genuinely-edited rows move to the top once the trigger below fires.
alter table public.questions add column if not exists updated_at timestamptz;
update public.questions set updated_at = created_at where updated_at is null;
alter table public.questions alter column updated_at set not null;
alter table public.questions alter column updated_at set default now();

-- handle_updated_at() already exists (database/schema.sql), currently only
-- wired to public.users — it's a generic `new.updated_at = now(); return
-- new;` trigger function, safe to reuse as-is for a second table. No
-- schema prefix on the call, matching how users_updated_at already invokes
-- it (the function lives in public, resolved via the default search_path).
drop trigger if exists questions_updated_at on public.questions;
create trigger questions_updated_at
  before update on public.questions
  for each row execute procedure handle_updated_at();

-- ============================================================
-- 2. display_number
-- ============================================================
alter table public.questions add column if not exists display_number integer;

-- Backfill in creation order — id as a tiebreaker for any exactly-equal
-- created_at from a bulk-inserted seed batch (same idiom already used by
-- couple_sublevels.sql's own backfill).
with numbered as (
  select id, row_number() over (order by created_at, id) as rn
  from public.questions
  where display_number is null
)
update public.questions q
set display_number = numbered.rn
from numbered
where numbered.id = q.id;

alter table public.questions alter column display_number set not null;

alter table public.questions drop constraint if exists questions_display_number_unique;
alter table public.questions add constraint questions_display_number_unique unique (display_number);

create index if not exists idx_questions_display_number on public.questions(display_number);

-- A plain sequence (not GENERATED ... AS IDENTITY) — simpler to fast-forward
-- past the backfilled numbers with a single setval, and matches this
-- project's existing "plain SQL, no ORM-managed columns" style. Every
-- question inserted from here on gets the next number automatically; the
-- admin-approved-submission path (admin_approve_submission,
-- question_submissions.sql) and every seed script alike just work with no
-- further change since none of them ever specify display_number explicitly.
create sequence if not exists public.questions_display_number_seq;
select setval('public.questions_display_number_seq', (select max(display_number) from public.questions));
alter table public.questions alter column display_number set default nextval('public.questions_display_number_seq');

-- Sanity check after running:
--   select count(*), count(distinct display_number), max(display_number) from public.questions;
-- The first two numbers should be equal (no duplicates/gaps-as-dupes) and
-- match the table's total row count.
