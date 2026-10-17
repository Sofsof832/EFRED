-- QA fix (2026-09-22): reactions were vanishing right after being tapped
-- — count flips to 1, then reverts to 0/no pill a moment later, on every
-- emoji, every screen.
--
-- Root cause: award_xp_event_consolidated.sql (2026-09-20, commit
-- ae9dc5c) replaced award_xp_event(text, uuid)'s ENTIRE body with a copy
-- written from a version that pre-dates reaction_companion_migration.sql
-- (2026-08-23). That copy has no `event_type = 'reaction_received'`
-- branch — it falls through to `else raise exception 'Unknown XP event
-- type: %'`. toggle_reaction (reactions.sql, narrowed by
-- reaction_companion_migration.sql) calls
-- `perform public.award_xp_event('reaction_received', p_answer_id)` right
-- after inserting the reaction row, in the SAME transaction — so that
-- exception rolled the whole transaction back, undoing the insert. The
-- RPC then throws, and ReactionBar.tsx's optimistic tap handler catches
-- the failure and reverts the UI. Nothing wrong in the client or in
-- toggle_reaction itself; this file only fixes award_xp_event.
--
-- Fix: re-add the reaction_received branch (verbatim from
-- reaction_companion_migration.sql, including its own-recipient-is-the-
-- answer-author handling, the >10-live-reactions XP cap, and the
-- null-author/null-current_xp no-ops) as an early special case ahead of
-- the generic single-recipient (p_user_id = the caller) flow, on top of
-- award_xp_event_consolidated.sql's current body (which stays otherwise
-- untouched: win combo multiplier, xp_events logging, and the vote/answer
-- existence checks all carry forward unchanged).
--
-- This does NOT touch get_style_counts, dominantStyleFromCounts,
-- companionForStyle, or stageForStyleCount — the reaction -> style-count
-- -> companion chain reads get_style_counts, which reads public.reactions
-- directly and was never affected by this bug (the row that got rolled
-- back was the reactions row itself, so a dominant-style change from a
-- reaction that "stuck" was never actually corrupted — it just couldn't
-- happen at all while every reaction insert was being rolled back).
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent — safe to
-- re-run.

create or replace function public.award_xp_event(event_type text, p_answer_id uuid default null)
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
  v_target_user_id uuid;
  v_reaction_count bigint;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  -- reaction_received credits the ANSWER'S AUTHOR, not the caller (the
  -- reactor) — must be handled before the generic p_user_id lookup below,
  -- which resolves and pays the caller instead.
  if event_type = 'reaction_received' then
    if p_answer_id is null then
      raise exception 'reaction_received requires p_answer_id';
    end if;

    select a.user_id into v_target_user_id
    from public.answers a
    where a.id = p_answer_id;

    -- Guest answers / answers whose author account was later deleted
    -- have user_id = null — nobody to credit. Silent no-op: toggle_reaction
    -- calls this after the reaction row is already committed, and the
    -- reactor's own action must still succeed.
    if v_target_user_id is null then
      return;
    end if;

    -- Cap: 10 reactions x 2 XP = 20 XP per answer, counting LIVE reaction
    -- rows on this answer (toggle_reaction has already inserted the one
    -- that triggered this call, so this count includes it).
    select count(*) into v_reaction_count
    from public.reactions r
    where r.answer_id = p_answer_id;

    if v_reaction_count > 10 then
      return;
    end if;

    select u.xp into current_xp
    from public.users u
    where u.id = v_target_user_id;

    if current_xp is null then
      return;
    end if;

    p_xp := 2;
    new_xp := current_xp + p_xp;

    select lt.level into new_level
    from public.level_thresholds lt
    where lt.xp_required <= new_xp
    order by lt.xp_required desc
    limit 1;

    update public.users u set
      xp = new_xp,
      level = coalesce(new_level, 1),
      updated_at = now()
    where u.id = v_target_user_id;

    insert into public.xp_events (user_id, amount) values (v_target_user_id, p_xp);
    return;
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
    if p_answer_id is null or not exists (
      select 1 from public.answers
      where id = p_answer_id and user_id = p_user_id
    ) then
      raise exception 'No matching persisted answer found for this user';
    end if;
    p_xp := 10;
  elsif event_type = 'vote' then
    if p_answer_id is null or not exists (
      select 1 from public.votes
      where voter_id = p_user_id and answer_id = p_answer_id
    ) then
      raise exception 'No matching vote found for this user/answer';
    end if;
    p_xp := 25;
  elsif event_type = 'archive_answer' then
    p_xp := 5;
  else
    raise exception 'Unknown XP event type: %', event_type;
  end if;

  new_xp := current_xp + p_xp;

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

  insert into public.xp_events (user_id, amount) values (p_user_id, p_xp);
end;
$$;

revoke all on function public.award_xp_event(text, uuid) from public;
grant execute on function public.award_xp_event(text, uuid) to authenticated;

-- Verification — run after applying:
-- 1. select prosrc from pg_proc where proname = 'award_xp_event' and
--    pronargs = 2; -- should contain 'reaction_received'
-- 2. React to someone else's answer as an authenticated user: the
--    reactions row should persist (reload the screen / re-fetch
--    get_answer_reactions — the count should still be there), xp_events
--    should gain a row for the answer's author, and their users.xp should
--    be +2 (capped once the answer already has >10 live reactions).
-- 3. 'win'/'answer'/'vote'/'archive_answer' behavior is unchanged from
--    award_xp_event_consolidated.sql — re-run that file's own
--    verification steps 2-6 if in doubt.
