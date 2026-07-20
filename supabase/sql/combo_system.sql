-- Combo system: consecutive-win streak + XP multiplier.
--
-- users.win_streak tracks consecutive round wins, server-side, so it can't
-- be spoofed by a client posting an inflated XP amount (award_xp_event
-- already only ever awards a fixed, server-computed amount per event —
-- see supabase/sql/security_fix_xp_votes.sql — this extends that same
-- function rather than trusting a client-supplied streak/multiplier).
--
-- 2 consecutive wins -> 1.5x win XP, 3+ -> 2x. A loss or tie resets the
-- streak to 0. This only ever multiplies the 'win' event's 100 XP —
-- answer (10 XP) and vote (25 XP) are unaffected.
--
-- Two ways a round can end without a win, both needing to reset the streak:
--   1. Home/Solo (client-driven XP via award_xp_event): the client calls
--      the new reset_win_streak() RPC below whenever its own round
--      resolves as a loss (there's no "loss" XP event to piggyback on).
--   2. Party (XP awarded entirely server-side in the room-actions Edge
--      Function, which already bypasses award_xp_event and writes
--      users.xp/level directly): supabase/functions/room-actions/index.ts's
--      close_round was updated in the same pass as this file to apply the
--      identical win_streak+multiplier logic for a sole round winner, and
--      to reset win_streak=0 directly for every other participant in that
--      round (including tied "winners" — a tie is not a combo win).
--      Redeploy room-actions together with running this file.
--
-- Deployment: run this in the Supabase SQL editor, then redeploy
-- supabase/functions/room-actions (already updated to match).

alter table public.users add column if not exists win_streak integer not null default 0;

create or replace function public.award_xp_event(event_type text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  p_xp integer;
  current_xp integer;
  current_streak integer;
  new_streak integer;
  combo_multiplier numeric;
  new_xp integer;
  new_level integer;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select xp, win_streak into current_xp, current_streak
  from public.users where id = p_user_id;
  if current_xp is null then
    raise exception 'User not found';
  end if;

  if event_type = 'win' then
    new_streak := coalesce(current_streak, 0) + 1;
    combo_multiplier := case
      when new_streak >= 3 then 2.0
      when new_streak >= 2 then 1.5
      else 1.0
    end;
    p_xp := round(100 * combo_multiplier);
  elsif event_type = 'answer' then
    p_xp := 10;
  elsif event_type = 'vote' then
    p_xp := 25;
  else
    raise exception 'Unknown XP event type: %', event_type;
  end if;

  new_xp := current_xp + p_xp;

  -- Same lookup award_xp used: highest threshold row whose xp_required is
  -- still <= new_xp.
  select level into new_level
  from public.level_thresholds
  where xp_required <= new_xp
  order by xp_required desc
  limit 1;

  update public.users set
    xp = new_xp,
    level = coalesce(new_level, 1),
    win_streak = case when event_type = 'win' then new_streak else win_streak end,
    updated_at = now()
  where id = p_user_id;
end;
$$;

revoke all on function public.award_xp_event(text) from public;
grant execute on function public.award_xp_event(text) to authenticated;

create or replace function public.reset_win_streak()
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  update public.users set win_streak = 0, updated_at = now() where id = p_user_id;
end;
$$;

revoke all on function public.reset_win_streak() from public;
grant execute on function public.reset_win_streak() to authenticated;
