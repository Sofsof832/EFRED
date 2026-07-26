-- daily_fallback.sql: guarantees the Home/Heute screen always has exactly
-- 3 daily questions, even if the admin never touches the Tagesfragen panel
-- that day. Layers on top of supabase/sql/daily_confirm.sql the same way
-- that file layered on daily_slots.sql — admin_set_daily_slot is
-- redefined again below (adds `source = 'admin'`), everything else here
-- is new.
--
-- Why a fallback is needed: questions.getDaily() (lib/supabase.ts) only
-- ever serves rows where daily_date = current_date. Nothing rolls that
-- forward automatically — if the admin picked/confirmed yesterday's 3
-- questions and does nothing today, today's Home screen sees 0 rows, not
-- yesterday's leftovers (daily_date is still stamped yesterday). The old
-- behavior required an admin to open the panel and confirm every single
-- day for the core loop to work at all.
--
-- questions.source distinguishes how a slot's current occupant got there:
--   'admin' — explicitly picked via admin_set_daily_slot (🎲 button or the
--             inline editor), regardless of whether it's been confirmed.
--   'auto'  — picked by ensure_daily_questions() below because the slot
--             had no admin pick to fall back to.
-- Null for every non-daily question (the vast majority of the catalog).

alter table public.questions add column if not exists source text;

alter table public.questions drop constraint if exists questions_source_check;
alter table public.questions
  add constraint questions_source_check check (source is null or source in ('admin', 'auto'));

-- admin_set_daily_slot (redefined from daily_confirm.sql): identical
-- behavior, plus stamping source so the admin panel can tell its own
-- picks apart from ensure_daily_questions()'s auto-fills. Demoting a
-- slot's old occupant now also clears source, matching how it already
-- clears is_daily/daily_date/daily_slot.
create or replace function public.admin_set_daily_slot(p_slot smallint, question_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  if p_slot not in (1, 2, 3) then
    raise exception 'Invalid daily slot: %', p_slot;
  end if;

  update public.questions
  set is_daily = false,
      daily_date = null,
      daily_slot = null,
      source = null
  where is_daily = true and daily_slot = p_slot;

  update public.questions
  set is_daily = true,
      daily_date = null,
      daily_slot = p_slot,
      source = 'admin'
  where id = question_id;
end;
$$;

revoke all on function public.admin_set_daily_slot(smallint, uuid) from public;
grant execute on function public.admin_set_daily_slot(smallint, uuid) to authenticated;

-- daily_question_log: a real history of which question served which
-- calendar day, so ensure_daily_questions() can avoid repeats within the
-- last 30 days. questions.daily_date alone can't do this — it only ever
-- holds the CURRENT occupant's date and gets nulled out the moment a slot
-- is reused (see admin_set_daily_slot above), so any older date is lost.
-- Populated by a trigger rather than by each RPC individually, so every
-- current and future path that stamps daily_date (admin_set_daily_slot,
-- admin_confirm_daily_questions, ensure_daily_questions) is covered
-- automatically, with nothing to keep in sync by hand.
create table if not exists public.daily_question_log (
  question_id uuid not null references public.questions(id) on delete cascade,
  daily_date date not null,
  primary key (question_id, daily_date)
);

create index if not exists daily_question_log_date_idx
  on public.daily_question_log (daily_date);

alter table public.daily_question_log enable row level security;
-- No policies: only ever written/read by security definer functions
-- (which bypass RLS), never queried directly by anon/authenticated.

create or replace function public.log_daily_question_use()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.daily_date is not null and new.daily_date is distinct from old.daily_date then
    insert into public.daily_question_log (question_id, daily_date)
    values (new.id, new.daily_date)
    on conflict (question_id, daily_date) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_log_daily_question_use on public.questions;
create trigger trg_log_daily_question_use
after update of daily_date on public.questions
for each row
execute function public.log_daily_question_use();

-- _pick_daily_fallback_candidate: one random active, non-couple question
-- not currently occupying any daily slot, preferring one not used as a
-- daily question in the last 30 days (per daily_question_log). Falls back
-- to ignoring the 30-day window if that leaves no candidates at all — a
-- repeat is better than leaving a slot empty. Not granted to anon/
-- authenticated: only called internally by ensure_daily_questions.
create or replace function public._pick_daily_fallback_candidate(p_today date)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  result uuid;
begin
  select id into result
  from public.questions
  where is_active = true
    and is_daily = false
    and (category is null or category not like 'couple_%')
    and id not in (
      select question_id from public.daily_question_log
      where daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if result is null then
    select id into result
    from public.questions
    where is_active = true
      and is_daily = false
      and (category is null or category not like 'couple_%')
    order by random()
    limit 1;
  end if;

  return result;
end;
$$;

revoke all on function public._pick_daily_fallback_candidate(date) from public;

-- ensure_daily_questions: called from questions.getDaily() (lib/
-- supabase.ts) before every fetch, so the first player to open the app
-- each day silently triggers whatever fill-in is needed. Idempotent and
-- safe to call repeatedly/concurrently:
--   - A slot already published today (daily_date = today) is left alone —
--     covers both admin-confirmed picks and a previous fallback run today.
--   - A slot the admin has staged but not yet confirmed (daily_date is
--     null) is published as-is, keeping source = 'admin'. This is the
--     "admin picks always take priority" rule — never overwritten by
--     the fallback, at most auto-confirmed for them.
--   - A slot with no admin pick at all, or one still holding a stale date
--     from a previous day nobody re-picked, is (re)filled with a random
--     candidate and marked source = 'auto'. Stale rather than reusing
--     forever is deliberate — otherwise a single old admin pick would
--     repeat every day indefinitely, defeating the 30-day-no-repeat goal.
create or replace function public.ensure_daily_questions()
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  today date := current_date;
  published_count int;
  slot smallint;
  occupant record;
  candidate_id uuid;
begin
  select count(*) into published_count
  from public.questions
  where is_daily = true and daily_slot in (1, 2, 3) and daily_date = today;

  if published_count = 3 then
    return;
  end if;

  -- Serialize concurrent callers (e.g. two guests opening a fresh Home at
  -- once) so two callers can never both try to fill the same empty slot
  -- and collide on questions_one_per_daily_slot.
  perform pg_advisory_xact_lock(hashtext('ensure_daily_questions'));

  for slot in 1..3 loop
    select id, daily_date into occupant
    from public.questions
    where is_daily = true and daily_slot = slot
    limit 1;

    if not found then
      candidate_id := public._pick_daily_fallback_candidate(today);
      if candidate_id is not null then
        update public.questions
        set is_daily = true, daily_slot = slot, daily_date = today, source = 'auto'
        where id = candidate_id;
      end if;

    elsif occupant.daily_date = today then
      continue;

    elsif occupant.daily_date is null then
      update public.questions set daily_date = today where id = occupant.id;

    else
      update public.questions
      set is_daily = false, daily_date = null, daily_slot = null, source = null
      where id = occupant.id;

      candidate_id := public._pick_daily_fallback_candidate(today);
      if candidate_id is not null then
        update public.questions
        set is_daily = true, daily_slot = slot, daily_date = today, source = 'auto'
        where id = candidate_id;
      end if;
    end if;
  end loop;
end;
$$;

revoke all on function public.ensure_daily_questions() from public;
grant execute on function public.ensure_daily_questions() to anon, authenticated;
