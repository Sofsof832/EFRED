-- daily_confirm.sql: decouples "admin staged a candidate into slot N" from
-- "these 3 questions are published for today" — see app/(tabs)/admin/
-- index.tsx's new "✅ Heutige Fragen bestätigen" button and
-- app/(tabs)/index.tsx's questions.getDaily() (lib/supabase.ts), which is
-- what actually serves the Home/Heute screen.
--
-- Root cause of "admin's picked questions don't appear" (2026-07-22):
-- admin_set_daily_slot (supabase/sql/daily_slots.sql) stamped
-- daily_date = current_date on EACH slot individually, at pick time.
-- getDaily() only returns rows where daily_date = today — so unless the
-- admin happened to re-pick a brand-new question for every one of the 3
-- slots on the very same day, whichever slot(s) they left untouched kept
-- an older daily_date. getDaily() then saw 3 rows with 3 different dates
-- (or fewer than 3 rows dated today) and typically returned nothing.
--
-- Fix: admin_set_daily_slot below now only stages the question into the
-- slot (is_daily = true, daily_date = null) — it no longer stamps a date.
-- Only the new admin_confirm_daily_questions(), fired by the admin's
-- explicit "Heutige Fragen bestätigen" tap, stamps daily_date =
-- current_date on all 3 slots AT ONCE. That confirm step is now the one
-- and only thing that makes a day's questions actually appear to players.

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
      daily_slot = null
  where is_daily = true and daily_slot = p_slot;

  -- Staged only — daily_date stays null until admin_confirm_daily_questions
  -- publishes it, so picking slot 2 today never accidentally makes slot 2
  -- alone appear to players while slots 1/3 still show an older date.
  update public.questions
  set is_daily = true,
      daily_date = null,
      daily_slot = p_slot
  where id = question_id;
end;
$$;

revoke all on function public.admin_set_daily_slot(smallint, uuid) from public;
grant execute on function public.admin_set_daily_slot(smallint, uuid) to authenticated;

-- admin_confirm_daily_questions: the one action that actually publishes
-- today's 3 daily questions to players — stamps daily_date = current_date
-- on whichever 3 rows currently occupy daily_slot 1/2/3, all in the same
-- statement so getDaily() (is_daily=true AND daily_date=today) either
-- sees all 3 or none, never a partial set. Requires all 3 slots to
-- already be staged (admin_set_daily_slot above); raises otherwise, so
-- the admin can't publish an incomplete day. Returns the published date
-- so the client can show it back without a second round trip. Safe to
-- call again later the same day (e.g. after swapping one slot) or on a
-- later day to republish the same 3 questions — always just re-stamps
-- whichever 3 rows currently hold the slots.
create or replace function public.admin_confirm_daily_questions()
returns date language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  filled_slots int;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  select count(*) into filled_slots
  from public.questions
  where is_daily = true and daily_slot in (1, 2, 3);

  if filled_slots < 3 then
    raise exception 'All 3 daily slots must be picked before confirming (found %)', filled_slots;
  end if;

  update public.questions
  set daily_date = current_date
  where is_daily = true and daily_slot in (1, 2, 3);

  return current_date;
end;
$$;

revoke all on function public.admin_confirm_daily_questions() from public;
grant execute on function public.admin_confirm_daily_questions() to authenticated;
