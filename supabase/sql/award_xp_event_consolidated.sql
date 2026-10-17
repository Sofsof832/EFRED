-- award_xp_event_consolidated.sql
--
-- SUPERSEDED by supabase/sql/reaction_xp_regression_fix.sql (2026-09-22)
-- — this file's award_xp_event body has no 'reaction_received' branch
-- (it predates reaction_companion_migration.sql's addition of one),
-- which broke every reaction tap (insert -> XP call -> "Unknown XP event
-- type" -> whole transaction rolled back). Re-running THIS file after
-- that fix reintroduces the bug. If you need to re-apply anything here,
-- re-apply reaction_xp_regression_fix.sql immediately after.
--
-- Two things in one file because both touch the exact same function:
--
-- 1. DRIFT FOUND, not introduced by this file: award_xp_event has been
--    redefined by CREATE OR REPLACE FUNCTION, whole-body, four separate
--    times, in commit order:
--      security_fix_xp_votes.sql (2026-07-16) — original: answer/vote/win,
--        fixed amounts, no win_streak, no event log.
--      combo_system.sql          (2026-07-20) — adds win_streak tracking
--        + a 1.5x/2x combo multiplier on the 'win' amount.
--      leaderboard.sql           (2026-07-22) — same body as
--        combo_system.sql's (says so in its own header), + logs every
--        award to a new xp_events table.
--      weekly_archive.sql        (2026-08-05) — adds 'archive_answer'
--        (half answer XP for catching up on a past question), but its
--        body is a whole-function replacement written from
--        security_fix_xp_votes.sql's ORIGINAL shape — it does not carry
--        forward combo_system.sql's win_streak/multiplier logic OR
--        leaderboard.sql's xp_events insert. Nothing in that file's own
--        comments acknowledges replacing those two features; reads as an
--        oversight, not an intentional rollback.
--    Net effect: whichever of the last two ran more recently against the
--    live database is currently live, and it silently dropped whatever
--    the other one added — either archive_answer credit doesn't exist, or
--    the combo multiplier/win_streak column stopped updating and
--    xp_events stopped receiving rows, sometime around 2026-08-05. Worth
--    checking live behavior (does a 2-3 win streak actually show 1.5x/2x
--    XP right now? does /leaderboard's activity read anything post that
--    date?) — this file doesn't attempt to detect which regression
--    actually happened, only to stop compounding it.
--
--    Fix: this file is now the single authoritative body, combining every
--    feature all four ever added (win_streak + combo multiplier,
--    xp_events logging, archive_answer) — nothing is removed relative to
--    the union of what's shipped before. Superseding claim is scoped
--    narrowly: only the award_xp_event FUNCTION BODY is superseded by
--    this file. Everything else in those four files (combo_system.sql's
--    win_streak column + reset_win_streak(), leaderboard.sql's xp_events
--    TABLE + get_friends_leaderboard(), weekly_archive.sql's actual
--    archive RPCs) is untouched and still needs to have been run once —
--    this only replaces their now-superseded copies of this one function.
--
-- 2. New, actually asked for: 'vote' XP had zero correlation to a real
--    vote — award_xp_event('vote') took no answer/question identifier at
--    all, so any authenticated caller could call it directly, any number
--    of times, with no vote ever having been cast. Fixed by adding an
--    optional p_answer_id parameter; for event_type = 'vote' specifically,
--    it's now required and must match a real row in public.votes for this
--    caller. 'answer'/'win'/'archive_answer' are unchanged — this task
--    only asked about the vote path, and none of those three currently
--    have an equivalent "prove it happened" table to check against
--    without a larger change.
--
--    Client-side companion change (app/(tabs)/index.tsx, lib/supabase.ts):
--    handleVote now awaits the votes-table insert (syncVoteToBackend)
--    before calling syncXPToBackend("vote", answerId) — previously both
--    fired in parallel with no ordering guarantee, which would have made
--    the new check below racy (asking for XP before the vote row it needs
--    to find necessarily existed yet). auth.awardXP gained a matching
--    optional answerId parameter, passed through as p_answer_id.
--
--    A new PostgreSQL function signature (event_type text, p_answer_id
--    uuid) is a DIFFERENT function from the existing (event_type text) as
--    far as Postgres is concerned — CREATE OR REPLACE cannot change an
--    argument list, so leaving the old 1-arg version in place would leave
--    it fully callable and this whole fix bypassable through it. Dropped
--    explicitly below, same as security_fix_xp_votes.sql dropped the
--    award_xp(uuid, integer) it replaced.
--
-- 3. C-2 from the Avatar/Companion audit (2026-09-19): 'answer' had
--    exactly the same class of gap the 'vote' fix above already closed —
--    it took no answer identifier and credited +10 XP unconditionally,
--    independent of whether the corresponding `answers` row was ever
--    actually persisted. app/(tabs)/index.tsx's syncXPToBackend and
--    syncAnswerToBackend fired as two independent, unawaited calls; if
--    the answers insert failed (network/server error — already handled
--    and alerted client-side), award_xp_event('answer') still ran and
--    still paid out, since it never checked for a matching row. Same fix
--    shape as 'vote': p_answer_id is now required for 'answer' too and
--    must match a real public.answers row owned by this caller. Client
--    ordering change (app/(tabs)/index.tsx): syncXPToBackend is no longer
--    called independently — it's now invoked from inside
--    syncAnswerToBackend, only after the answers insert has actually
--    succeeded and returned a real row id, and that id is what's passed
--    as p_answer_id. As with 'vote', this ordering is a courtesy that
--    avoids a pointless round trip, not what makes this safe — the
--    server-side existence check below is what actually closes the gap;
--    a client that skipped the ordering and called award_xp_event('answer')
--    with a fabricated or missing id is rejected regardless.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

drop function if exists public.award_xp_event(text);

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
    -- Same shape as the 'vote' check below: a real, persisted answers
    -- row — owned by this exact caller — must already exist. Closes the
    -- gap where 'answer' XP could be claimed with no answer ever saved
    -- (see header comment, item 3).
    if p_answer_id is null or not exists (
      select 1 from public.answers
      where id = p_answer_id and user_id = p_user_id
    ) then
      raise exception 'No matching persisted answer found for this user';
    end if;
    p_xp := 10;
  elsif event_type = 'vote' then
    -- The one new check this file adds: a real vote row, cast by this
    -- exact caller, for this exact answer, must already exist. Client
    -- sequencing (see header) ensures the votes-table insert has already
    -- been attempted by the time this runs.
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

  -- Highest threshold row whose xp_required is still <= new_xp.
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
-- 1. select proname, pronargs from pg_proc where proname = 'award_xp_event';
--    Expect exactly ONE row, pronargs = 2 (the old 1-arg version is gone).
-- 2. Calling award_xp_event('vote') with no p_answer_id, or a p_answer_id
--    the caller never voted for, should raise 'No matching vote found for
--    this user/answer' — not silently award XP.
-- 3. A real vote (votes row exists for caller + answer_id) should still
--    award 25 XP, log to xp_events, and leave win_streak/level untouched.
-- 4. A 'win' call after 2-3 consecutive round wins should still apply the
--    1.5x/2x multiplier and update win_streak (confirms combo logic
--    survived the consolidation).
-- 5. Calling award_xp_event('answer') with no p_answer_id, or a
--    p_answer_id that doesn't exist or belongs to a different user,
--    should raise 'No matching persisted answer found for this user' —
--    not silently award XP.
-- 6. A real answer (a public.answers row owned by the caller) should
--    still award 10 XP and log to xp_events.
