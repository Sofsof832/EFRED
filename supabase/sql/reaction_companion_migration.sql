-- Phase 1 of the reaction-driven companion mechanic: companions now
-- develop from RECEIVED reactions instead of self-selected answer style.
-- This file only changes the data layer — the style picker UI, the
-- voting phase UI, and WorldEmotionBar are untouched (Phase 2). New
-- daily answers are saved with style = null (see app/(tabs)/index.tsx's
-- syncAnswerToBackend + lib/supabase.ts's answers.submit()); every other
-- mode (Party, Solo, Whosaidit, Impostor, Guessme) keeps self-selecting
-- style exactly as before and is not touched by anything below.
--
-- Run this in the Supabase dashboard's SQL editor — see
-- supabase/sql/users_public_read_policy.sql for why (no migration runner
-- wired up). Idempotent: safe to re-run in full.

-- ============================================================
-- 1. Drop the two emojis with no companion-style mapping.
--    Confirmed test data only (13 rows total) — safe to delete outright
--    rather than remap.
-- ============================================================
delete from public.reactions where emoji in ('🥺', '👏');

-- ============================================================
-- 2. Tighten reactions.emoji to the four companion-style emojis.
--    The original check constraint's name isn't recorded anywhere in
--    this repo's SQL history, so this looks it up by definition instead
--    of guessing a name — safe to re-run (finds and replaces whatever
--    constraint is currently on the column, including one this same
--    block created on a prior run).
-- ============================================================
do $$
declare
  v_constraint_name text;
begin
  select con.conname into v_constraint_name
  from pg_constraint con
  join pg_class rel on rel.oid = con.conrelid
  join pg_namespace nsp on nsp.oid = rel.relnamespace
  where nsp.nspname = 'public'
    and rel.relname = 'reactions'
    and con.contype = 'c'
    and pg_get_constraintdef(con.oid) ilike '%emoji%';

  if v_constraint_name is not null then
    execute format('alter table public.reactions drop constraint %I', v_constraint_name);
  end if;
end $$;

alter table public.reactions
  add constraint reactions_emoji_check check (emoji in ('😂', '🔥', '💯', '🤝'));

-- ============================================================
-- 3. award_xp_event: add reaction_received.
--    Current signature confirmed from award_xp_event_consolidated.sql —
--    award_xp_event(event_type text, p_answer_id uuid default null),
--    which itself superseded every older award_xp_event(text) — drop
--    that exact two-arg signature before recreating (its return type
--    isn't changing, but the body's branch logic is enough of a shift to
--    warrant a clean drop rather than CREATE OR REPLACE).
--
--    Every existing branch (answer/vote/win/archive_answer) credits
--    auth.uid() — the caller pays themselves. reaction_received is the
--    first branch where the recipient is a DIFFERENT person than the
--    caller: the answer's author, not the reactor. auth.uid() is still
--    required (the reactor must be authenticated — enforced already by
--    toggle_reaction below, which is this branch's only caller), but the
--    XP recipient is resolved from answers.user_id instead.
-- ============================================================
drop function if exists public.award_xp_event(text, uuid);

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

  if event_type = 'reaction_received' then
    if p_answer_id is null then
      raise exception 'reaction_received requires p_answer_id';
    end if;

    select a.user_id into v_target_user_id
    from public.answers a
    where a.id = p_answer_id;

    -- Guest answers and answers whose author account was later deleted
    -- have user_id = null (see account_deletion_fk_hardening.sql) —
    -- nobody to credit. This must be a silent no-op, not an exception:
    -- toggle_reaction calls this after the reaction row is already
    -- committed, and the reactor's own action must still succeed.
    if v_target_user_id is null then
      return;
    end if;

    -- Cap: 10 reactions x 2 XP = 20 XP per answer, counting LIVE reaction
    -- rows on this answer (toggle_reaction has already inserted the one
    -- that triggered this call, so this count includes it — the 10th
    -- reaction still pays, the 11th does not). This caps concurrent
    -- reactions, not lifetime awards: xp_events only stores (user_id,
    -- amount), no answer_id or event_type, so a reactor removing and
    -- re-adding a reaction while the live count stays <= 10 can re-earn
    -- the author XP. Acceptable for Phase 1; a true lifetime cap needs an
    -- xp_events schema change, out of scope here.
    select count(*) into v_reaction_count
    from public.reactions r
    where r.answer_id = p_answer_id;

    if v_reaction_count > 10 then
      return;
    end if;

    select u.xp into current_xp
    from public.users u
    where u.id = v_target_user_id;

    -- Same "nobody to credit" reasoning as the null-author guard above —
    -- shouldn't happen (v_target_user_id came from a real answers row),
    -- but no-op rather than raise, consistent with it.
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

-- ============================================================
-- 4. toggle_reaction: four-emoji guard + fire reaction_received XP on a
--    genuine new add only (not on switch, not on remove) — same
--    first-time-only boundary ReactionBar.tsx already draws for the push
--    notification (`nowReacted && !previous`), so a rapid emoji-switch
--    can't farm XP for the author any more than it can spam their push
--    notifications today.
-- ============================================================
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
    perform public.award_xp_event('reaction_received', p_answer_id);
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
-- 5. get_style_counts: read RECEIVED reactions instead of self-selected
--    style. Return shape (style, count) is unchanged on purpose — every
--    TS consumer (lib/useOwnCompanion.ts, components/CompanionShowcase.tsx,
--    app/player/[id].tsx, lib/supabase.ts's getStyleCounts) keeps working
--    unmodified; only where the numbers come from changes. Return type
--    is the same as before, but dropped first anyway per the instruction
--    to treat it as changing.
-- ============================================================
drop function if exists public.get_style_counts(uuid);

create or replace function public.get_style_counts(p_user_id uuid)
returns table (style public.answer_style, count bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    case r.emoji
      when '😂' then 'funny'::public.answer_style
      when '🔥' then 'brave'::public.answer_style
      when '💯' then 'honest'::public.answer_style
      when '🤝' then 'empathy'::public.answer_style
    end as style,
    count(*) as count
  from public.reactions r
  join public.answers a on a.id = r.answer_id
  where a.user_id = p_user_id
    and a.is_flagged = false
    and r.emoji in ('😂', '🔥', '💯', '🤝')
  group by r.emoji;
$$;

-- DROP FUNCTION wipes grants — the original had no explicit grant/revoke
-- lines and relied on Postgres's default PUBLIC execute grant, which
-- both `authenticated` and `anon` inherit. player/[id].tsx (public
-- profiles) has no auth guard, so guests reach this today — replace that
-- default explicitly instead of leaving it to chance post-drop, same
-- pattern get_answer_reactions already uses.
revoke all on function public.get_style_counts(uuid) from public;
grant execute on function public.get_style_counts(uuid) to authenticated;
grant execute on function public.get_style_counts(uuid) to anon;
