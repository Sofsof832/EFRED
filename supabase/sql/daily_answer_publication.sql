-- daily_answer_publication.sql — at most ONE daily answer per
-- (user, question, concrete publication day).
-- DRAFT — NOT YET RUN IN PRODUCTION. Supersedes daily_answer_unique.sql
-- (obsolete: it keyed on (question, user) only, which would have blocked a
-- legitimately re-published question forever).
--
-- WHY
--   A guest draft restored after logging back into an account that had
--   already answered could be sent a second time. Nothing server-side
--   stopped it: answers.submit() (lib/supabase.ts) is a plain INSERT, RLS
--   "answers_insert_own" only checks the owner, and award_xp_event('answer')
--   pays +10 per persisted row. Production has 8 (user, question) pairs
--   with two daily answers: 7 within the same publication (real
--   duplicates), 1 for question aede6b73-0cc6-49d4-9731-2b08210e693e
--   answered on 2026-08-08 and 2026-09-09 — two separate publications
--   (both in daily_question_log), both legitimate.
--
-- THE KEY
--   answers.daily_date = the publication day (daily_question_log.daily_date)
--   an answer belongs to. answers had no such field: questions.daily_date
--   only holds the CURRENT publication and is cleared on demotion,
--   created_at::date is wrong for Weekly-Archive catch-ups (answered days
--   later). Unique: (user_id, question_id, daily_date) among daily answers.
--
-- SCOPE ("daily answer")
--     room_id IS NULL              not a Party/Couple/Impostor/Who-said-it/
--                                  Guess-me round (all of them set room_id)
--     is_profile_question = false  not a Profile Question answer (own RPC +
--                                  own unique index, untouched)
--     user_id IS NOT NULL          account answers (deleted accounts' rows
--                                  have user_id NULL and are left alone)
--   = Heute answers + Weekly-Archive catch-ups. Everything else always gets
--   daily_date = NULL and is outside the index.
--
-- WHO SETS daily_date — only the server (trigger set_answer_daily_date,
-- BEFORE INSERT, SECURITY DEFINER because daily_question_log has RLS with
-- no policies):
--   - client sends daily_date (current app: Heute = the question's
--     daily_date, Weekly Archive = the archived day) -> VALIDATED, never
--     trusted: it must be a real publication of THIS question
--     (daily_question_log row) inside the product window, else the insert
--     is rejected (SQLSTATE 22023);
--   - client sends nothing (older app versions) -> derived: the newest
--     publication of this question inside the product window. Correct for
--     Heute (today's publication) and for a catch-up unless the question
--     was re-published inside the window (then the newest one is used —
--     documented limit, only reachable via a manual admin pick: the
--     automatic picker blocks repeats for 30 days);
--   - no publication inside the window -> stays NULL (not a daily answer
--     the product can produce; allowed, outside the index).
-- PRODUCT WINDOW = what the app can actually show:
--   Heute: daily_date = current_date (questions.getDaily filters on today);
--   Weekly Archive: get_weekly_archive(p_days) returns
--     daily_date >= current_date - p_days AND daily_date < current_date,
--     called with p_days = 7 (components/WeeklyArchive.tsx).
--   => valid: current_date - 7 <= daily_date <= current_date.
--   Both use current_date (session time zone) like ensure_daily_questions,
--   which writes daily_question_log; Supabase runs in UTC.
--
-- CONCURRENCY: the partial UNIQUE index is the guarantee — PostgreSQL makes
-- a second concurrent insert of the same key wait for the first and then
-- fail with 23505. No advisory lock needed; the trigger only DERIVES the
-- date (both racing inserts derive the same one).
--
-- EXISTING ROWS (backfill, nothing deleted or replaced): every daily answer
-- gets the newest publication of its question on or before its own
-- created_at day. Several rows on the same (user, question, publication):
-- only the OLDEST (created_at, id) gets the date, the later ones stay
-- daily_date = NULL — kept with all reactions/comments/notifications/
-- reports/votes/impressions, just outside the uniqueness rule. Rows with no
-- publication on/before their day (answers older than daily_question_log,
-- created 2026-07-26) stay NULL. Re-running never re-dates a kept duplicate.
--
-- Also: get_weekly_archive's "my answer" lookup now matches the archived
-- publication (a.daily_date = l.daily_date) instead of any answer to the
-- question, so a re-published question's other day isn't shown as answered.
-- Everything else in that function is byte-for-byte the current definition
-- (question_attribution_display.sql).
--
-- Run as ONE transaction (SQL editor paste). The ALTER TABLE takes an
-- ACCESS EXCLUSIVE lock on answers until commit, so no insert can slip in
-- between backfill, guard and index. Idempotent.
-- Rollback: daily_answer_publication_rollback.sql (deletes no answers).
-- Local test: supabase/sql/tests/local/daily_answer_publication.test.mjs
-- Concurrency test (needs real Postgres, two sessions):
--   supabase/sql/tests/daily_answer_publication_concurrency.sql
--
-- ============================================================
-- PRECHECK (read-only, run first in production). STOP if any result
-- differs from the expectation written next to it.
-- a) What the backfill will do with the existing duplicate pairs — expect
--    EXACTLY 16 rows: 7 pairs with one 'dated' + one 'left_null' on the
--    same pub, and the aede6b73-0cc6-49d4-9731-2b08210e693e pair as two
--    'dated' rows with pub 2026-08-08 and 2026-09-09:
--      with scoped as (
--        select a.id, a.user_id, a.question_id, a.created_at,
--               (select max(l.daily_date) from public.daily_question_log l
--                 where l.question_id = a.question_id and l.daily_date <= a.created_at::date) as pub
--        from public.answers a
--        where a.room_id is null and a.is_profile_question = false and a.user_id is not null
--      ), ranked as (
--        select *, row_number() over (partition by user_id, question_id, pub order by created_at, id) as rn,
--               count(*) over (partition by user_id, question_id) as per_question
--        from scoped
--      )
--      select question_id, user_id, id, created_at, pub,
--             case when pub is null then 'unmapped' when rn = 1 then 'dated' else 'left_null' end as backfill
--      from ranked where per_question > 1
--      order by question_id, user_id, created_at;
-- b) No client UPDATE path on answers (expect no row with cmd UPDATE/ALL):
--      select policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename = 'answers';
-- c) Live triggers on answers (this one must sort after the enforce_* ones):
--      select tgname from pg_trigger where tgrelid = 'public.answers'::regclass and not tgisinternal order by tgname;
-- d) show timezone;   -- expect UTC
-- e) Every live publication has its daily_question_log row — the new app
--    sends daily_date = today and the trigger REJECTS a day without a log
--    row (22023), so a missing row would block every Today answer.
--    Expect the trigger present and ZERO rows from the second query:
--      select tgname from pg_trigger where tgname = 'trg_log_daily_question_use' and not tgisinternal;
--      select q.id, q.daily_date from public.questions q
--      where q.is_daily and q.daily_date is not null
--        and not exists (select 1 from public.daily_question_log l
--                        where l.question_id = q.id and l.daily_date = q.daily_date);
-- f) The live get_weekly_archive is the repo version this file (and the
--    rollback) overwrite — compare by eye with question_attribution_display.sql
--    (same columns, joins, filters; only `mine` changes here):
--      select pg_get_functiondef('public.get_weekly_archive(int)'::regprocedure);
-- g) The API role holds TABLE-level INSERT/SELECT on answers (then the new
--    column is covered automatically). Expect true, true. If false, answers
--    uses column-level grants: the new column would need
--    `grant insert (daily_date), select (daily_date) on public.answers to authenticated`,
--    otherwise new clients get 42501 on insert (no client fallback for that):
--      select has_table_privilege('authenticated', 'public.answers', 'INSERT'),
--             has_table_privilege('authenticated', 'public.answers', 'SELECT');
-- ============================================================

-- 1. Column (nullable, no default: metadata-only, instant).
alter table public.answers add column if not exists daily_date date;

-- 2. Server-side derivation/validation.
create or replace function public.set_answer_daily_date()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_today        date := current_date;
  -- Weekly Archive window (get_weekly_archive, p_days = 7) — see header.
  v_window_start date := current_date - 7;
  v_pub          date;
begin
  -- Party / Profile Question / ownerless rows never carry a publication.
  if new.room_id is not null or new.is_profile_question or new.user_id is null then
    new.daily_date := null;
    return new;
  end if;

  if new.daily_date is not null then
    if new.daily_date < v_window_start
       or new.daily_date > v_today
       or not exists (
         select 1 from public.daily_question_log l
         where l.question_id = new.question_id and l.daily_date = new.daily_date
       ) then
      raise exception 'Invalid daily_date % for question %: not a publication inside the answer window', new.daily_date, new.question_id
        using errcode = '22023';
    end if;
    return new;
  end if;

  -- Older clients: newest publication inside the window.
  select max(l.daily_date) into v_pub
  from public.daily_question_log l
  where l.question_id = new.question_id
    and l.daily_date between v_window_start and v_today;
  new.daily_date := v_pub;
  return new;
end;
$$;

revoke all on function public.set_answer_daily_date() from public;

-- BEFORE INSERT triggers fire in name order: enforce_answer_content_filter,
-- enforce_block_on_profile_question_answer, enforce_not_suspended, then
-- this one — content/suspension/block errors still come first.
drop trigger if exists set_answer_daily_date on public.answers;
create trigger set_answer_daily_date
  before insert on public.answers
  for each row execute procedure public.set_answer_daily_date();

-- 3. Backfill (only rows still NULL; ranking includes already-dated rows so
--    a re-run never dates a kept duplicate).
do $$
declare
  v_dated int;
  v_dupes int;
  v_unmapped int;
begin
  with scoped as (
    select a.id, a.user_id, a.question_id, a.created_at, a.daily_date as current_pub,
           coalesce(a.daily_date,
             (select max(l.daily_date) from public.daily_question_log l
               where l.question_id = a.question_id
                 and l.daily_date <= a.created_at::date)) as pub
    from public.answers a
    where a.room_id is null and a.is_profile_question = false and a.user_id is not null
  ), ranked as (
    select id, current_pub, pub,
           row_number() over (partition by user_id, question_id, pub
                              order by (current_pub is null), created_at, id) as rn
    from scoped
    where pub is not null
  )
  update public.answers a
     set daily_date = r.pub
    from ranked r
   where a.id = r.id and r.rn = 1 and r.current_pub is null;
  get diagnostics v_dated = row_count;

  select count(*) into v_dupes from (
    select 1 from public.answers a
    where a.room_id is null and a.is_profile_question = false and a.user_id is not null
      and a.daily_date is null
      and exists (select 1 from public.daily_question_log l
                  where l.question_id = a.question_id and l.daily_date <= a.created_at::date)
  ) d;
  select count(*) into v_unmapped from public.answers a
  where a.room_id is null and a.is_profile_question = false and a.user_id is not null
    and a.daily_date is null
    and not exists (select 1 from public.daily_question_log l
                    where l.question_id = a.question_id and l.daily_date <= a.created_at::date);

  raise notice 'daily_answer_publication backfill: % dated now, % kept duplicates left NULL, % without a publication (older than daily_question_log) left NULL',
    v_dated, v_dupes, v_unmapped;
end;
$$;

-- 4. Guard: no conflicting dated rows before the index.
do $$
declare v_pairs int;
begin
  select count(*) into v_pairs from (
    select 1 from public.answers
    where room_id is null and is_profile_question = false and user_id is not null and daily_date is not null
    group by user_id, question_id, daily_date
    having count(*) > 1
  ) d;
  if v_pairs > 0 then
    raise exception 'daily_answer_publication: % (user, question, daily_date) keys still have more than one answer — nothing was changed (transaction aborts). Run PRECHECK a).', v_pairs;
  end if;
end;
$$;

-- 5. The guarantee.
create unique index if not exists idx_answers_one_per_user_per_daily_publication
  on public.answers (user_id, question_id, daily_date)
  where room_id is null and is_profile_question = false
    and user_id is not null and daily_date is not null;

-- 6. Weekly Archive: "my answer" per archived publication. Same signature,
--    return type, security and grants as question_attribution_display.sql;
--    only the `mine` lookup gained `a.daily_date = l.daily_date`.
create or replace function public.get_weekly_archive(p_days int default 7)
returns table (
  question_id          uuid,
  text_de              text,
  text_ar              text,
  text_en              text,
  daily_date           date,
  daily_slot           smallint,
  answer_count         integer,
  comment_count        integer,
  top_answer_text      text,
  top_answer_username  text,
  top_answer_style     public.answer_style,
  top_answer_votes     integer,
  my_answer_id         uuid,
  my_answer_text       text,
  submitted_by_user_id uuid,
  show_author          boolean,
  submitter_username   text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    q.id,
    q.text_de,
    q.text_ar,
    q.text_en,
    l.daily_date,
    (row_number() over (partition by l.daily_date order by l.question_id))::smallint as daily_slot,
    coalesce(ac.answer_count, 0)::int as answer_count,
    coalesce(cc.comment_count, 0)::int as comment_count,
    top.text,
    top.username,
    top.style,
    top.vote_count,
    mine.id,
    mine.text,
    q.submitted_by_user_id,
    q.show_author,
    su.username as submitter_username
  from public.daily_question_log l
  join public.questions q on q.id = l.question_id
  left join public.users su on su.id = q.submitted_by_user_id
  left join lateral (
    select count(*) as answer_count
    from public.answers a
    where a.question_id = q.id and a.is_flagged = false and a.room_id is null
  ) ac on true
  left join lateral (
    select count(*) as comment_count
    from public.answers a
    join public.comments c on c.answer_id = a.id
    where a.question_id = q.id
      and a.is_flagged = false
      and a.room_id is null
      and c.is_flagged = false
  ) cc on true
  left join lateral (
    select a.text, a.style, a.vote_count, u.username
    from public.answers a
    left join public.users u on u.id = a.user_id
    where a.question_id = q.id and a.is_flagged = false and a.room_id is null
    order by a.vote_count desc, a.created_at asc
    limit 1
  ) top on true
  left join lateral (
    select a.id, a.text
    from public.answers a
    where a.question_id = q.id
      and a.user_id = auth.uid()
      and a.is_flagged = false
      and a.room_id is null
      and a.daily_date = l.daily_date
    order by a.created_at desc
    limit 1
  ) mine on true
  where l.daily_date >= current_date - p_days
    and l.daily_date < current_date
  order by l.daily_date desc, daily_slot asc;
$$;

revoke all on function public.get_weekly_archive(int) from public;
grant execute on function public.get_weekly_archive(int) to authenticated;
grant execute on function public.get_weekly_archive(int) to anon;

-- ============================================================
-- VERIFICATION (read-only, after running):
-- 1. select indexdef from pg_indexes where indexname = 'idx_answers_one_per_user_per_daily_publication';
-- 2. select tgname from pg_trigger where tgrelid = 'public.answers'::regclass and not tgisinternal order by tgname;
--    -> set_answer_daily_date listed after the enforce_* triggers.
-- 3. Re-run PRECHECK a): every 'dated' row now has answers.daily_date = pub,
--    every 'left_null' row has daily_date IS NULL, row count unchanged.
-- 4. Expect true, true:
--      select has_column_privilege('authenticated', 'public.answers', 'daily_date', 'INSERT'),
--             has_column_privilege('authenticated', 'public.answers', 'daily_date', 'SELECT');
-- 5. If a new app build still gets PGRST204 ("Could not find the
--    'daily_date' column") right after this ran, PostgREST's schema cache
--    hasn't reloaded yet (`notify pgrst, 'reload schema';` — not run here).
--    Not critical: the client then retries without the column and the
--    trigger derives the day.
-- ============================================================
