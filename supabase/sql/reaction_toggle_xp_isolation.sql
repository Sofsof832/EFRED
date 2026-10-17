-- reaction_toggle_xp_isolation.sql
--
-- Fix (2026-09-26): answer reactions vanish again — count flips to 1, then
-- disappears.
--
-- Client side is not the cause: components/ReactionBar.tsx only rolls its
-- optimistic update back when supabase.rpc("toggle_reaction") returns an
-- error. So the RPC is raising, and because toggle_reaction does
--   insert into public.reactions ...;
--   perform public.award_xp_event('reaction_received', p_answer_id);
-- in ONE transaction, any exception in the XP call (or in a trigger on
-- public.reactions / public.users / public.xp_events) rolls the reaction
-- row back with it.
--
-- Known cause of exactly this symptom (2026-09-22): award_xp_event without a
-- 'reaction_received' branch -> "Unknown XP event type" -> rollback.
-- reaction_xp_regression_fix.sql restores that branch, but it is an
-- untracked, uncommitted file — nothing in the repo shows it was ever run
-- live, and re-running award_xp_event_consolidated.sql after it would undo it
-- again. Step 0 below checks the live state and refuses to continue if the
-- branch is still missing.
--
-- This file makes the reaction itself independent of the XP side-effect:
-- toggle_reaction's body is copied VERBATIM from
-- reaction_companion_migration.sql (the newest definition — no other file
-- redefines it), with one change: the award_xp_event call runs in its own
-- sub-block (savepoint). If XP ever fails again, the XP part is rolled back
-- and logged as a WARNING (Supabase -> Logs -> Postgres), the reaction stays.
-- The self-react / invalid-emoji / not-authenticated exceptions are NOT
-- wrapped — those must still reject the reaction.
--
-- Companion chain untouched: get_style_counts reads public.reactions
-- directly, so reaction -> get_style_counts -> dominantStyleFromCounts ->
-- companionForStyle -> stageForStyleCount works as soon as the reaction row
-- persists. on_reaction_insert_notify and on_reaction_change_check_evolution
-- (triggers on public.reactions) keep firing exactly as before.
--
-- RUN ORDER:
--   1. reaction_xp_regression_fix.sql (restores reaction_received XP)
--   2. this file
-- Run in the Supabase dashboard's SQL editor. Idempotent.

-- ============================================================
-- 0. Diagnose — read-only, run these first if you want to see the live
--    state (the guard below enforces the first one anyway):
--
--   select prosrc ilike '%reaction_received%' as has_reaction_branch
--   from pg_proc where proname = 'award_xp_event' and pronargs = 2;
--
--   select tgname, tgrelid::regclass from pg_trigger
--   where tgrelid in ('public.reactions'::regclass, 'public.users'::regclass,
--                     'public.xp_events'::regclass) and not tgisinternal;
--
--   Exact live error for one reaction (nothing is kept — rolled back):
--   begin;
--   select set_config('request.jwt.claims',
--     '{"sub":"<YOUR USER ID>","role":"authenticated"}', true);
--   set local role authenticated;
--   select public.toggle_reaction('<ANSWER ID OF ANOTHER USER>', '😂');
--   rollback;
-- ============================================================

do $$
begin
  if not exists (
    select 1 from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'award_xp_event'
      and pronargs = 2
      and prosrc ilike '%reaction_received%'
  ) then
    raise exception 'award_xp_event has no reaction_received branch live — run reaction_xp_regression_fix.sql first, then this file.';
  end if;
end $$;

create or replace function public.toggle_reaction(p_answer_id uuid, p_emoji text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  existing_emoji text;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_emoji not in ('😂', '🔥', '💯', '🤝') then
    raise exception 'Invalid emoji: %', p_emoji;
  end if;

  select r.emoji into existing_emoji
  from public.reactions r
  where r.answer_id = p_answer_id and r.user_id = p_user_id;

  if existing_emoji is null then
    if exists (select 1 from public.answers a where a.id = p_answer_id and a.user_id = p_user_id) then
      raise exception 'Cannot react to your own answer';
    end if;
    insert into public.reactions (answer_id, user_id, emoji) values (p_answer_id, p_user_id, p_emoji);
    -- XP for the answer's author is a side-effect of the reaction, never a
    -- precondition: its own savepoint, so a failure here can't roll back
    -- the reaction row above.
    begin
      perform public.award_xp_event('reaction_received', p_answer_id);
    exception when others then
      raise warning 'toggle_reaction: award_xp_event(reaction_received, %) failed: % (%)',
        p_answer_id, sqlerrm, sqlstate;
    end;
    return true;
  elsif existing_emoji = p_emoji then
    delete from public.reactions where answer_id = p_answer_id and user_id = p_user_id;
    return false;
  else
    if exists (select 1 from public.answers a where a.id = p_answer_id and a.user_id = p_user_id) then
      raise exception 'Cannot react to your own answer';
    end if;
    update public.reactions set emoji = p_emoji
    where answer_id = p_answer_id and user_id = p_user_id;
    return true;
  end if;
end;
$$;

revoke all on function public.toggle_reaction(uuid, text) from public;
grant execute on function public.toggle_reaction(uuid, text) to authenticated;

-- ============================================================
-- Verification — run after applying:
-- 1. select prosrc ilike '%exception when others%' from pg_proc
--    where proname = 'toggle_reaction';                       -- expect true
-- 2. React to another user's answer, reload the screen: count stays.
--      select * from public.reactions order by created_at desc limit 5;
--      select * from public.xp_events order by created_at desc limit 5;
--    xp_events must have a +2 row for the answer's author (while the answer
--    has <= 10 live reactions). If the reaction persists but no XP row
--    appears, check Postgres logs for the 'toggle_reaction:' WARNING.
-- 3. Companion: select * from public.get_style_counts('<author id>');
--    the emoji's style count must include the new reaction.
-- ============================================================
