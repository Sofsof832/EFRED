-- new_questions_priority.sql — gives freshly-added questions (is_new =
-- true, set by supabase/sql/new_questions_batch.sql) first crack at daily
-- rotation, ahead of the existing catalog, without ever getting stuck
-- permanently "new" or breaking the existing group/freshness rules.
--
-- RUN ORDER: supabase/sql/daily_slot_groups.sql MUST already be applied to
-- this database before this file runs — this file's Tier-0 addition
-- below is a CREATE OR REPLACE of _pick_daily_fallback_candidate(date,
-- question_type[]), which replaces BY EXACT SIGNATURE. If the live
-- function is still the 4-arg version from impostor_mode.sql (or older),
-- this file creates a SECOND overload alongside it instead of replacing
-- anything — no error, but ensure_daily_questions() keeps calling the old
-- signature and Tier 0 is silently never reached. Confirm first with:
--   select p.oid::regprocedure
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--   where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate';
-- Exactly one row reading _pick_daily_fallback_candidate(date,question_type[])
-- means it's safe to proceed. Anything else, run daily_slot_groups.sql
-- first (and everything ITS OWN header lists as a prerequisite).
--
-- Then: run THIS file, then supabase/sql/new_questions_batch.sql. The
-- batch insert sets is_new = true on all 900 rows it creates — running it
-- before this file adds the column would fail outright (unknown column),
-- and running it without this file at all leaves is_new sitting there
-- unused (default false, nothing reads it).
--
-- Idempotent throughout (ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE,
-- DROP TRIGGER IF EXISTS + CREATE), same convention as every other file
-- in this directory.
--
-- Three pieces:
--   1. is_new column (default false — every existing row is unaffected).
--   2. _pick_daily_fallback_candidate() gains a Tier 0, ahead of its
--      existing 3-tier cascade (daily_slot_groups.sql): is_new = true,
--      in the slot's allowed type group, not used as a daily question in
--      the last 30 days. Falls through to the existing Tier 1 (verbatim,
--      unchanged) the instant Tier 0 has no candidate — including once
--      every is_new row has either been published or aged past its own
--      freshness window, at which point Tier 0 permanently returns null
--      and this is a no-op forever, by design. ensure_daily_questions()
--      itself is untouched — it already calls
--      _pick_daily_fallback_candidate(v_today, v_allowed_types), so the
--      new tier is live the moment this function is replaced.
--   3. A trigger clears is_new the moment a question is actually
--      published to a daily slot (daily_date set to a real date, whether
--      via admin_confirm_daily_questions or ensure_daily_questions' auto-
--      fill) — so a question gets its one "new" priority pass and then
--      rejoins the regular pool exactly like everything else, never
--      staying artificially prioritized after it's already been shown.

-- ============================================================
-- 1. is_new column
-- ============================================================
alter table public.questions
  add column if not exists is_new boolean not null default false;

-- ============================================================
-- 2. _pick_daily_fallback_candidate: Tier 0 added ahead of the existing
-- 3-tier cascade from daily_slot_groups.sql. Tiers 1-3 below are copied
-- verbatim from that file, same signature/security/search_path — only
-- the new Tier 0 block and the renumbered comments are new.
-- ============================================================
create or replace function public._pick_daily_fallback_candidate(
  p_today date,
  p_allowed_types public.question_type[] default null
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_result uuid;
begin
  -- Tier 0: brand-new content (is_new = true) + slot's group + fresh.
  select q.id into v_result
  from public.questions q
  where q.is_new = true
    and q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 1: group-compliant + fresh.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 2: group-compliant, ignore the 30-day window.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 3: total fallback, ignoring the group entirely — never leave a
  -- slot empty.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
  order by random()
  limit 1;

  return v_result;
end;
$$;

revoke all on function public._pick_daily_fallback_candidate(date, public.question_type[]) from public;

-- ============================================================
-- 3. Clear is_new the moment a question is actually published to a daily
-- slot. BEFORE trigger (unlike trg_log_daily_question_use in
-- daily_fallback.sql, which is AFTER) so it mutates NEW directly instead
-- of issuing a second UPDATE that would re-fire triggers on this table.
-- "INSERT OR UPDATE OF daily_date" fires on every INSERT unconditionally
-- (in case a row is ever inserted with daily_date already set) and on
-- UPDATE only when daily_date is part of the statement's SET list —
-- matching every current call site: admin_confirm_daily_questions and
-- ensure_daily_questions' auto-fill/republish branches all explicitly
-- assign daily_date. Demotion (admin_set_daily_slot clearing a slot's old
-- occupant, or ensure_daily_questions doing the same for a stale
-- occupant) also sets daily_date — to null — so the trigger still fires,
-- but the `new.daily_date is not null` guard makes it a no-op there:
-- demoting a question must never resurrect its is_new flag.
-- ============================================================
create or replace function public.clear_is_new_on_daily_publish()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.daily_date is not null then
    new.is_new := false;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_clear_is_new_on_daily_publish on public.questions;
create trigger trg_clear_is_new_on_daily_publish
before insert or update of daily_date on public.questions
for each row
execute function public.clear_is_new_on_daily_publish();
