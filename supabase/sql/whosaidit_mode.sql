-- "Wer hat das gesagt?" ("Who said it?") — step 2 of 2. Run
-- whosaidit_mode_enum.sql FIRST, alone, then this file.
--
-- Social-deduction Party variant: same answer-submission path as regular
-- Party (answers get room_id set, so they stay out of the Feed — nothing
-- about answers.submit changes), but instead of voting for the best
-- answer, every player guesses who wrote each anonymous answer.
--
-- Phase machine for a whosaidit room (rooms.phase):
--   lobby -> playing (answering, identical to Party) -> guessing (new —
--   see close_answering in room-actions/index.ts, host-only, atomic
--   'playing'->'guessing' claim) -> scoring (reveal — close_guessing_round
--   below claims 'guessing'->'scoring', computes points, awards XP) ->
--   playing (next round) or ended, both driven by the host's "Continue"
--   tap (room-actions/index.ts's advance_round, which now also calls the
--   shared advanceRoomRound() for a whosaidit room sitting at 'scoring' —
--   see that file's comments for why the round-advance itself was placed
--   there rather than in close_guessing_round).
--
-- Deliberate scope decisions (flagged for review, not silently assumed):
--   1. Guests are blocked from JOINING a whosaidit room entirely (see
--      join_room's new check in room-actions/index.ts). A guest answer has
--      user_id = null — nobody could ever be credited for writing it, and
--      a guest guesser has no auth.uid() for submit_guesses to identify.
--      Every whosaidit participant is therefore a real, logged-in user,
--      and answer_guesses.guessed_user_id can safely be a plain
--      `references public.users(id)`, not null.
--   2. Min 3 players can't be enforced at join time (a room always starts
--      at 1 participant) — moved to start_game instead (see
--      room-actions/index.ts), plus the client-side disabled Start button.
--   3. XP: award_xp_event is hardcoded to auth.uid() (the CALLER), but
--      close_guessing_round is a single host call crediting MANY different
--      players — literal reuse of award_xp_event is not possible without
--      either exposing an arbitrary "credit any user" RPC (exactly what
--      supabase/sql/security_fix_xp_votes.sql closed) or a fragile
--      auth.uid()-spoofing hack. Added a narrow, never-client-callable
--      _apply_xp_award(user, amount) helper instead, which mirrors
--      award_xp_event's xp/level/xp_events tail exactly. award_xp_event
--      itself is untouched.
--   4. Both scoring rules (+10 correct guess, +5 per wrong guess against
--      an author) are summed into ONE 'whosaidit_round' xp_events row per
--      player per round, not two separate event types — xp_events has no
--      event_type column to begin with (see leaderboard.sql), so nothing
--      is lost by combining them.
--
-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- supabase/functions/room-actions (create_room/join_room/start_game/
-- advance_round, plus the new close_answering action). Idempotent.

-- ============================================================
-- rooms.phase check constraint — add 'guessing' to the live definition
-- (supabase/sql/sudden_death.sql). Every other mode's phase values are
-- unchanged; this purely adds one more allowed value.
-- ============================================================
alter table public.rooms drop constraint if exists rooms_phase_check;
alter table public.rooms add constraint rooms_phase_check
  check (phase in ('lobby', 'playing', 'scoring', 'tie_pending', 'sudden_death', 'guessing', 'ended'));

-- ============================================================
-- answer_guesses: one row per (round, guesser, answer) — who a player
-- thinks wrote a given answer this round. Unique on
-- (room_id, round_number, guesser_id, answer_id) so resubmitting (the
-- client's "submit all guesses in one call" button) overwrites rather
-- than duplicates.
-- ============================================================
create table if not exists public.answer_guesses (
  id               uuid primary key default uuid_generate_v4(),
  room_id          uuid not null references public.rooms(id) on delete cascade,
  round_number     integer not null,
  guesser_id       uuid not null references public.users(id) on delete cascade,
  answer_id        uuid not null references public.answers(id) on delete cascade,
  guessed_user_id  uuid not null references public.users(id) on delete cascade,
  created_at       timestamptz not null default now(),
  unique (room_id, round_number, guesser_id, answer_id)
);

create index if not exists idx_answer_guesses_room_round on public.answer_guesses(room_id, round_number);

alter table public.answer_guesses enable row level security;

-- Read: only participants of the room the guesses belong to. Matches the
-- reveal screen's need to show "who guessed correctly" for every answer.
drop policy if exists "answer_guesses_select_participant" on public.answer_guesses;
create policy "answer_guesses_select_participant" on public.answer_guesses
  for select using (
    exists (
      select 1 from public.room_participants rp
      where rp.room_id = answer_guesses.room_id and rp.user_id = auth.uid()
    )
  );

-- No insert/update/delete policy for authenticated/anon — every write goes
-- through submit_guesses (security definer) below, same pattern as
-- xp_events ("only ever written by award_xp_event", leaderboard.sql).

-- ============================================================
-- _apply_xp_award: internal xp/level/xp_events tail, shared by
-- close_guessing_round's per-player awards below. NOT the same function as
-- award_xp_event (that one is hardcoded to auth.uid() and is left
-- completely untouched by this file) — this is a narrower sibling that
-- can target an explicit p_user_id, which is why it is NEVER granted to
-- authenticated/anon (see the comment below the revoke). Only callable
-- from another security-definer function in this schema, which executes
-- with the function owner's own privileges regardless of this function's
-- own grants.
-- ============================================================
drop function if exists public._apply_xp_award(uuid, integer);
create or replace function public._apply_xp_award(p_user_id uuid, p_xp integer)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_current_xp integer;
  v_new_xp integer;
  v_new_level integer;
begin
  select us.xp into v_current_xp from public.users us where us.id = p_user_id;
  if v_current_xp is null then
    raise exception 'User not found: %', p_user_id;
  end if;

  v_new_xp := v_current_xp + p_xp;

  select lt.level into v_new_level
  from public.level_thresholds lt
  where lt.xp_required <= v_new_xp
  order by lt.xp_required desc
  limit 1;

  update public.users us2
  set xp = v_new_xp, level = coalesce(v_new_level, 1), updated_at = now()
  where us2.id = p_user_id;

  insert into public.xp_events (user_id, amount) values (p_user_id, p_xp);
end;
$$;

revoke all on function public._apply_xp_award(uuid, integer) from public;
-- Deliberately NOT granted to authenticated/anon. Granting this to any
-- client role would recreate exactly the hole
-- supabase/sql/security_fix_xp_votes.sql closed: "credit arbitrary XP to
-- an arbitrary user, amount chosen by the caller."

-- ============================================================
-- submit_guesses: one player's full set of guesses for a round, in a
-- single call. Silently skips (does not error on) any malformed/invalid
-- entry — an answer not in this room/round, a guess on your own answer,
-- or a guessed_user_id that isn't actually a participant — since the
-- client already excludes all three by construction; this is defense in
-- depth, not the primary UX gate.
-- ============================================================
drop function if exists public.submit_guesses(uuid, integer, jsonb);
create or replace function public.submit_guesses(p_room_id uuid, p_round_number integer, p_guesses jsonb)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_guesser_id uuid := auth.uid();
  v_room_mode public.game_mode;
  v_room_phase text;
  v_room_round_number integer;
  v_room_question_id uuid;
  v_is_participant boolean;
  v_item jsonb;
  v_answer_id uuid;
  v_guessed_user_id uuid;
  v_answer_room_id uuid;
  v_answer_question_id uuid;
  v_answer_user_id uuid;
  v_target_is_participant boolean;
begin
  if v_guesser_id is null then
    raise exception 'Not authenticated';
  end if;

  select rm.mode, rm.phase, rm.round_number, rm.question_id
    into v_room_mode, v_room_phase, v_room_round_number, v_room_question_id
  from public.rooms rm
  where rm.id = p_room_id;

  if v_room_mode is null then
    raise exception 'Room not found';
  end if;
  if v_room_mode is distinct from 'whosaidit' then
    raise exception 'Not a whosaidit room';
  end if;
  if v_room_phase is distinct from 'guessing' then
    raise exception 'Room is not in guessing phase';
  end if;
  if v_room_round_number is distinct from p_round_number then
    raise exception 'Round mismatch: room is on round %, not %', v_room_round_number, p_round_number;
  end if;

  select exists (
    select 1 from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id = v_guesser_id
  ) into v_is_participant;
  if not v_is_participant then
    raise exception 'Not a participant of this room';
  end if;

  for v_item in select * from jsonb_array_elements(p_guesses) loop
    v_answer_id := nullif(v_item ->> 'answer_id', '')::uuid;
    v_guessed_user_id := nullif(v_item ->> 'guessed_user_id', '')::uuid;

    if v_answer_id is null or v_guessed_user_id is null then
      continue;
    end if;

    select an.room_id, an.question_id, an.user_id
      into v_answer_room_id, v_answer_question_id, v_answer_user_id
    from public.answers an
    where an.id = v_answer_id;

    -- Not a genuine answer to this round's question in this room — skip.
    if v_answer_room_id is distinct from p_room_id or v_answer_question_id is distinct from v_room_question_id then
      continue;
    end if;
    -- Can't guess your own answer.
    if v_answer_user_id = v_guesser_id then
      continue;
    end if;

    select exists (
      select 1 from public.room_participants rp2
      where rp2.room_id = p_room_id and rp2.user_id = v_guessed_user_id
    ) into v_target_is_participant;
    if not v_target_is_participant then
      continue;
    end if;

    insert into public.answer_guesses (room_id, round_number, guesser_id, answer_id, guessed_user_id)
    values (p_room_id, p_round_number, v_guesser_id, v_answer_id, v_guessed_user_id)
    on conflict (room_id, round_number, guesser_id, answer_id)
    do update set guessed_user_id = excluded.guessed_user_id, created_at = now();
  end loop;
end;
$$;

revoke all on function public.submit_guesses(uuid, integer, jsonb) from public;
grant execute on function public.submit_guesses(uuid, integer, jsonb) to authenticated;

-- ============================================================
-- close_guessing_round: host-only. Atomically claims 'guessing'->'scoring'
-- (same idiom as room-actions/index.ts's close_round claiming
-- 'playing'->'scoring' — only the first call for a given round actually
-- scores it; a retry/double-tap gets zero rows back and this function
-- returns no rows at all, harmless). Computes +10 per correct attribution
-- and +5 to an answer's author per wrong guess against them, sums both
-- into one XP award per player via _apply_xp_award, and returns each
-- scored player's round totals for the client's reveal screen.
--
-- RETURNS TABLE note: every column reference below is qualified with a
-- table/CTE alias, and every local variable is v_-prefixed — this
-- codebase has repeatedly hit "column reference X is ambiguous" (42702)
-- from an out-parameter (here: user_id/username/correct_count/
-- fooled_count/xp_awarded) colliding with a same-named column in an
-- unqualified query. The loop variable is a single `record` (v_row),
-- never destructured into bare scalars, specifically to avoid that.
-- ============================================================
drop function if exists public.close_guessing_round(uuid, integer);
create or replace function public.close_guessing_round(p_room_id uuid, p_round_number integer)
returns table (
  user_id        uuid,
  username       text,
  correct_count  integer,
  fooled_count   integer,
  xp_awarded     integer
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_room_host_id uuid;
  v_room_mode public.game_mode;
  v_room_round_number integer;
  v_claimed_id uuid;
  v_row record;
  v_xp integer;
begin
  select rm.host_id, rm.mode, rm.round_number
    into v_room_host_id, v_room_mode, v_room_round_number
  from public.rooms rm
  where rm.id = p_room_id;

  if v_room_mode is null then
    raise exception 'Room not found';
  end if;
  if v_room_host_id is distinct from auth.uid() then
    raise exception 'Forbidden: host only';
  end if;
  if v_room_mode is distinct from 'whosaidit' then
    raise exception 'Not a whosaidit room';
  end if;
  if v_room_round_number is distinct from p_round_number then
    raise exception 'Round mismatch: room is on round %, not %', v_room_round_number, p_round_number;
  end if;

  update public.rooms rm2
  set phase = 'scoring'
  where rm2.id = p_room_id and rm2.phase = 'guessing'
  returning rm2.id into v_claimed_id;

  -- Already scored (or not in 'guessing') — nothing to do, return no rows.
  if v_claimed_id is null then
    return;
  end if;

  for v_row in
    select
      pid.user_id as loop_user_id,
      us.username as loop_username,
      coalesce(cc.cnt, 0)::integer as loop_correct,
      coalesce(fc.cnt, 0)::integer as loop_fooled
    from (
      select distinct rp.user_id as user_id
      from public.room_participants rp
      where rp.room_id = p_room_id and rp.user_id is not null
    ) pid
    join public.users us on us.id = pid.user_id
    left join (
      -- +10 per correct attribution: one row per (guesser, answer) where
      -- the guess matches the answer's real author.
      select ag.guesser_id as gid, count(*) as cnt
      from public.answer_guesses ag
      join public.answers an on an.id = ag.answer_id
      where ag.room_id = p_room_id and ag.round_number = p_round_number
        and ag.guessed_user_id = an.user_id
      group by ag.guesser_id
    ) cc on cc.gid = pid.user_id
    left join (
      -- +5 to an answer's author for each player who guessed them wrong.
      select an2.user_id as aid, count(*) as cnt
      from public.answer_guesses ag2
      join public.answers an2 on an2.id = ag2.answer_id
      where ag2.room_id = p_room_id and ag2.round_number = p_round_number
        and ag2.guessed_user_id is distinct from an2.user_id
      group by an2.user_id
    ) fc on fc.aid = pid.user_id
  loop
    v_xp := v_row.loop_correct * 10 + v_row.loop_fooled * 5;
    if v_xp > 0 then
      perform public._apply_xp_award(v_row.loop_user_id, v_xp);
    end if;

    update public.room_participants rp3
    set score = rp3.score + v_xp
    where rp3.room_id = p_room_id and rp3.user_id = v_row.loop_user_id;

    user_id := v_row.loop_user_id;
    username := v_row.loop_username;
    correct_count := v_row.loop_correct;
    fooled_count := v_row.loop_fooled;
    xp_awarded := v_xp;
    return next;
  end loop;

  return;
end;
$$;

revoke all on function public.close_guessing_round(uuid, integer) from public;
grant execute on function public.close_guessing_round(uuid, integer) to authenticated;
