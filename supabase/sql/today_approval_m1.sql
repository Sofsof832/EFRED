-- today_approval_m1.sql — M1 of the editorial Today approval (Block 3).
-- DRAFT — NOT YET RUN IN PRODUCTION. Run today_approval_m1_precheck.sql
-- first and review it.
--
-- WHAT M1 DOES (additive only):
--   - questions.today_status  'unreviewed' | 'approved' | 'rejected'
--     (NOT NULL, default 'unreviewed'), plus today_reviewed_at,
--     today_reviewed_by, today_review_note — editorial suitability for
--     Today, deliberately separate from:
--       is_new      rotation priority (cleared on publish),
--       is_active   usable anywhere in the app (Party, archive, …),
--       is_reviewed "an admin touched/checked the text" — it is set to true
--                   automatically by every admin_update_question save, so
--                   it cannot mean "approved for Today".
--   - check constraint + partial index for the later picker filter;
--   - trigger questions_today_status_guard:
--       * a CONTENT change (text_de, text_en, text_ar, question_type)
--         resets an approval/rejection to 'unreviewed' — on every write
--         path (admin_update_question in any signature, one-off fixes,
--         future RPCs), because it lives on the table, not in one RPC;
--         metadata changes (category, tier, is_active, is_new, is_daily,
--         daily_date, daily_slot, source, updated_at, …) keep it;
--         a statement that changes content AND sets a status gets
--         'unreviewed' — content wins; approve in a separate step;
--       * the app roles anon/authenticated can never write today_* columns
--         directly (insert or update), even if an UPDATE/INSERT policy is
--         ever added to questions; editorial changes go through
--         admin_set_today_status (SECURITY DEFINER, runs as the owner) or
--         a reviewed SQL file run by the owner/service role.
--   - admin_set_today_status(p_question_id, p_status, p_note): is_admin()
--     only; records who/when.
--
-- WHAT M1 DOES NOT DO: no change to _pick_daily_fallback_candidate,
-- ensure_daily_questions, admin_set_daily_slot, admin_confirm_daily_questions,
-- admin_set_daily_question or get_random_question. The live Today selection
-- is unchanged until M3. No question data is changed: every row starts as
-- 'unreviewed'. The three staged rows with daily_slot = NULL are not touched.
--
-- Requires: public.is_admin() (admin_setup.sql), auth.uid(). Guard below.
-- Idempotent. Rollback: today_approval_m1_rollback.sql.
-- Local test: supabase/sql/tests/local/today_approval_m1.test.mjs

-- 0. Preconditions (read-only; abort before any change).
do $$
begin
  if to_regprocedure('public.is_admin()') is null then
    raise exception 'today_approval_m1: public.is_admin() not found — nothing changed';
  end if;
  if to_regprocedure('auth.uid()') is null then
    raise exception 'today_approval_m1: auth.uid() not found — nothing changed';
  end if;
  if exists (
    select 1 from (values ('text_de'), ('text_ar'), ('text_en'), ('question_type'), ('is_active')) need(col)
    where not exists (select 1 from pg_attribute a
                      where a.attrelid = 'public.questions'::regclass and a.attname = need.col and not a.attisdropped)
  ) then
    raise exception 'today_approval_m1: public.questions lacks text_de/text_ar/text_en/question_type/is_active — nothing changed';
  end if;
end;
$$;

-- 1. Columns (NOT NULL + constant default: metadata-only, no table rewrite).
alter table public.questions add column if not exists today_status text not null default 'unreviewed';
alter table public.questions add column if not exists today_reviewed_at timestamptz;
alter table public.questions add column if not exists today_reviewed_by uuid;
alter table public.questions add column if not exists today_review_note text;

-- 2. Allowed values.
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conrelid = 'public.questions'::regclass and conname = 'questions_today_status_check') then
    alter table public.questions
      add constraint questions_today_status_check
      check (today_status in ('unreviewed', 'approved', 'rejected'));
  end if;
end;
$$;

-- 3. For the later (M3) picker filter and the editorial counts.
create index if not exists idx_questions_today_approved
  on public.questions (question_type)
  where today_status = 'approved' and is_active;

-- 4. Guard trigger. SECURITY INVOKER on purpose: current_user is then the
--    role running the statement — anon/authenticated for a direct client
--    write, the function owner inside a SECURITY DEFINER RPC.
create or replace function public.questions_today_status_guard()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_client boolean := current_user in ('anon', 'authenticated');
  v_content_changed boolean;
  v_status_written boolean;
begin
  if tg_op = 'INSERT' then
    if v_client and (new.today_status is distinct from 'unreviewed'
                     or new.today_reviewed_at is not null
                     or new.today_reviewed_by is not null
                     or new.today_review_note is not null) then
      raise exception 'today_status can only be set by an admin (admin_set_today_status)'
        using errcode = '42501';
    end if;
    return new;
  end if;

  v_status_written := new.today_status is distinct from old.today_status
                   or new.today_reviewed_at is distinct from old.today_reviewed_at
                   or new.today_reviewed_by is distinct from old.today_reviewed_by
                   or new.today_review_note is distinct from old.today_review_note;
  if v_client and v_status_written then
    raise exception 'today_status can only be changed by an admin (admin_set_today_status)'
      using errcode = '42501';
  end if;

  v_content_changed := new.text_de is distinct from old.text_de
                    or new.text_en is distinct from old.text_en
                    or new.text_ar is distinct from old.text_ar
                    or new.question_type is distinct from old.question_type;
  if v_content_changed then
    if old.today_status <> 'unreviewed' or new.today_status <> 'unreviewed' then
      new.today_review_note := 'auto: content changed ' || to_char(now() at time zone 'utc', 'YYYY-MM-DD')
        || ', was ' || old.today_status || ' — re-review required';
    end if;
    new.today_status := 'unreviewed';
    new.today_reviewed_at := null;
    new.today_reviewed_by := null;
  end if;
  return new;
end;
$$;

revoke all on function public.questions_today_status_guard() from public;

drop trigger if exists questions_today_status_guard on public.questions;
create trigger questions_today_status_guard
  before insert or update on public.questions
  for each row execute function public.questions_today_status_guard();

-- 5. Editorial status RPC (admin only).
create or replace function public.admin_set_today_status(
  p_question_id uuid,
  p_status text,
  p_note text default null
)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('unreviewed', 'approved', 'rejected') then
    raise exception 'Invalid today_status: %', p_status using errcode = '22023';
  end if;
  update public.questions
     set today_status = p_status,
         today_reviewed_at = now(),
         today_reviewed_by = auth.uid(),
         today_review_note = nullif(btrim(p_note), '')
   where id = p_question_id;
  if not found then
    raise exception 'Question % not found', p_question_id using errcode = 'P0002';
  end if;
end;
$$;

-- Supabase's default privileges grant EXECUTE on new functions to anon and
-- authenticated directly — revoking from PUBLIC alone would leave anon in.
revoke all on function public.admin_set_today_status(uuid, text, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.admin_set_today_status(uuid, text, text) from anon';
    execute 'revoke all on function public.questions_today_status_guard() from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.admin_set_today_status(uuid, text, text) to authenticated';
    execute 'revoke all on function public.questions_today_status_guard() from authenticated';
  end if;
end;
$$;

-- ============================================================
-- VERIFICATION (read-only, after running): re-run
-- today_approval_m1_precheck.sql — check 0 must then report M1 as fully
-- present, check 8 the picker/ensure fingerprints UNCHANGED.
-- ============================================================
