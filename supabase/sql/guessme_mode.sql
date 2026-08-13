-- "Errate meine Antwort" ("Guess My Answer") — step 2 of 2. Run
-- guessme_mode_enum.sql FIRST, alone, then this file.
--
-- "How well do you know me": one rotating target answers a normal
-- question privately; everyone else predicts what they wrote; the target
-- marks each prediction hit/miss.
--
-- Phase machine for a guessme room (rooms.phase):
--   lobby -> playing (target answers — SAME answer-submission path as
--   Party/whosaidit, room_id set, nothing about answers.submit changes;
--   everyone else sees a waiting screen) -> predicting (new — see
--   close_guessme_answering in room-actions/index.ts, TARGET-only, atomic
--   'playing'->'predicting' claim; non-target participants submit
--   predictions via submit_prediction below) -> judging (new — see
--   close_guessme_predicting, TARGET-only, atomic 'predicting'->'judging'
--   claim; target fetches predictions, marks each hit/miss) -> scoring
--   (reveal — judge_predictions below claims 'judging'->'scoring',
--   applies the marks, awards XP, returns reveal data) -> playing (next
--   round, new target) or ended, both driven by the host's "Continue" tap
--   (room-actions/index.ts's advance_round, which calls start_guessme_round
--   for the next round BEFORE the shared advanceRoomRound() claim — see
--   that file's comments for why this ordering, unlike impostor's, has no
--   race window at all).
--
-- Deliberate scope decisions (flagged for review, not silently assumed):
--
--   1. THE TARGET-ANSWER-SECRECY GAP THIS FILE CANNOT FULLY CLOSE. The
--      task's core requirement is "the target's answer must not be
--      readable by other participants before the reveal phase... do not
--      rely on the client to hide anything." public.answers already has
--      an unconditional `answers_read_all using (true)` SELECT policy
--      (supabase/sql/feed_fix.sql), and public.rooms has an equally
--      unconditional `rooms_read_public using (true)` policy
--      (supabase/sql/party_rooms.sql) — confirmed via grep, both are the
--      sole live SELECT policy on their table. Since PostgREST/Postgres
--      RLS SELECT policies for the same command combine via OR (not AND),
--      no additional policy this file adds can claw back what those two
--      already grant to every authenticated caller — and closing that
--      would mean tightening policies Feed/Party/Couple/whosaidit/
--      impostor all depend on staying wide open, which the task
--      explicitly forbids touching. Concretely: any authenticated user who
--      already knows a room's id (any participant does) can read that
--      room's question_id, and from there query
--      `answers?room_id=eq.X&question_id=eq.Y` directly and see the
--      target's answer text during the 'playing'/'predicting'/'judging'
--      phases, bypassing the app's UI entirely. This is a PRE-EXISTING gap
--      shared by every mode that writes into public.answers (a
--      sophisticated whosaidit/impostor player could just as easily read
--      other players' answers before the intended reveal moment) — this
--      file does not introduce it and cannot close it without editing
--      feed_fix.sql/party_rooms.sql, which is out of scope here. What this
--      file DOES do, and fully controls: guessme_rounds.target_answer_id
--      (the one thing standing between "the answer exists in the DB" and
--      "the app's own reveal screen can find it") stays NULL until
--      judge_predictions sets it at the 'judging'->'scoring' claim — see
--      decision #3. The app's own client code never reads or exposes the
--      target's answer through any path it controls before that moment.
--      If closing the underlying gap for real ever matters, the fix is a
--      follow-up outside this file: replace `answers_read_all using
--      (true)` with `using (room_id is null or exists (select 1 from
--      room_participants rp where rp.room_id = answers.room_id and
--      rp.user_id = auth.uid()))` — participant-scoped for room answers,
--      still public for Feed's room_id IS NULL rows — reviewed and applied
--      separately, since it touches every existing mode's shared table.
--
--   2. guessme_predictions has NO such gap — it's a brand-new table this
--      file fully owns, so "predictions must not be readable by the
--      target before the prediction phase closes" IS fully enforced by
--      RLS below: a caller can always read their OWN prediction row (so
--      they can revise it before judging starts), but ALL predictions for
--      a round — including a non-author's — are only readable once the
--      room's phase is 'judging' or later. This also means fellow
--      predictors can't see each other's guesses mid-'predicting' either
--      (not required by the task, but prevents copying/collusion, which
--      would undermine the "guess independently" mechanic).
--
--   3. target_answer_id on guessme_rounds is populated ONLY by
--      judge_predictions, at the exact moment it claims
--      'judging'->'scoring' — never earlier (not by
--      close_guessme_answering, even though the target's answer already
--      exists in public.answers by then). guessme_rounds itself has no
--      phase gate on SELECT (target_user_id must stay visible the whole
--      round so non-target participants' waiting screen can show "who's
--      answering" — see decision #4), so if target_answer_id were set any
--      earlier, it would leak through this table's own read policy well
--      before the intended reveal. Keeping it NULL until reveal is the one
--      concrete, fully-enforceable half of decision #1's requirement.
--
--   4. guessme_rounds.target_user_id is NOT treated as a secret (unlike
--      impostor_rounds.impostor_user_id) — every participant needs to see
--      who's currently answering/being predicted for their own waiting
--      screen, at every phase. So guessme_rounds' SELECT policy is plain
--      participant-scoped, no phase gate — deliberately different from
--      impostor_rounds_select_revealed in supabase/sql/impostor_mode.sql,
--      which hides impostor_user_id until reveal because THAT identity is
--      the whole game's secret. Guessme has no equivalent secret at the
--      round-row level; only the answer TEXT and the predictions are
--      hidden, both handled separately (decisions #1-3, #2).
--
--   5. start_guessme_round is service_role-only, same grant shape as
--      impostor_mode.sql's start_impostor_round — but for a DIFFERENT
--      reason. Impostor's version had to be service-role-only to keep the
--      caller from learning a genuine secret (the impostor pick) before
--      anyone else. Guessme's target pick is never secret — any
--      client could safely compute or read it. It's kept server-role-only
--      purely to keep round setup and the room's phase-flip inside a
--      single edge-function invocation (two sequential awaits, same
--      process) rather than two separate client round-trips, which would
--      reopen a much wider version of the same race window impostor's
--      advance_round branch has to defensively retry around. See
--      room-actions/index.ts's advance_round comments for the ordering
--      that makes this race-free for guessme specifically.
--
--   6. Round 1's target is always rooms.host_id, set directly by
--      start_guessme_round rather than falling out of "the host is
--      row 0 in join order". A guest-name upsert's onConflict on
--      (room_id, user_id) could in principle rewrite the host's
--      room_participants.joined_at, and join order for round >= 2's
--      rotation isn't something round 1 should ever depend on implicitly.
--      Rounds >= 2 rotate through participants ordered by joined_at,
--      round N's target = participants[(N-1) mod participant_count].
--
--   7. Unjudged predictions (a target who leaves judge_predictions before
--      marking every row, or omits an entry from p_results) resolve to a
--      MISS, not an ambiguous NULL — see judge_predictions' cleanup
--      UPDATE after the main loop. A silently-unscored prediction would
--      otherwise sit at is_correct = NULL forever with no XP awarded and
--      no clear reveal-screen treatment; defaulting to miss keeps every
--      prediction in a definite, displayable state.
--
--   8. Scoring: +10 to a predictor per correct prediction (submit_prediction/
--      judge_predictions), +3 to the target per correct prediction they
--      received (judge_predictions only, summed into one _apply_xp_award
--      call — same "one XP event per player per round" convention as
--      whosaidit_mode.sql's close_guessing_round, not two). Both go
--      through _apply_xp_award (whosaidit_mode.sql) — no second copy of
--      the XP-award logic is written here.
--
-- Run this in the Supabase dashboard's SQL editor, then redeploy
-- supabase/functions/room-actions (create_room/join_room/start_game/
-- advance_round, plus the new close_guessme_answering/
-- close_guessme_predicting actions). Idempotent.

-- ============================================================
-- rooms.phase check constraint — add 'predicting' and 'judging' to the
-- live definition (supabase/sql/impostor_mode.sql, most recently
-- extended). Every other mode's phase values are unchanged; this purely
-- adds two more allowed values.
-- ============================================================
alter table public.rooms drop constraint if exists rooms_phase_check;
alter table public.rooms add constraint rooms_phase_check
  check (phase in ('lobby', 'playing', 'scoring', 'tie_pending', 'sudden_death', 'guessing', 'accusing', 'predicting', 'judging', 'ended'));

-- ============================================================
-- TABLES — both created before any RLS/policy below.
-- ============================================================

-- guessme_rounds — one row per (room, round): who's the target, and (only
-- once revealed — see decision #3 above) which answers row is theirs.
-- Unique on (room_id, round_number) so a retried/duplicate
-- start_guessme_round call for the same round is a harmless no-op (see
-- that function's `on conflict do nothing` below).
create table if not exists public.guessme_rounds (
  id                 uuid primary key default uuid_generate_v4(),
  room_id            uuid not null references public.rooms(id) on delete cascade,
  round_number       integer not null,
  target_user_id     uuid not null references public.users(id),
  target_answer_id   uuid references public.answers(id),
  created_at         timestamptz not null default now(),
  unique (room_id, round_number)
);

create index if not exists idx_guessme_rounds_room on public.guessme_rounds(room_id);

-- guessme_predictions — one row per (round, predictor): what they think
-- the target wrote, and (once judged) whether they were right. Unique on
-- (room_id, round_number, predictor_id) so resubmitting (editing your
-- guess before judging starts) overwrites rather than duplicates — same
-- convention as answer_guesses/impostor_votes.
create table if not exists public.guessme_predictions (
  id                uuid primary key default uuid_generate_v4(),
  room_id           uuid not null references public.rooms(id) on delete cascade,
  round_number      integer not null,
  predictor_id      uuid not null references public.users(id) on delete cascade,
  prediction_text   text not null,
  is_correct        boolean,
  created_at        timestamptz not null default now(),
  unique (room_id, round_number, predictor_id)
);

create index if not exists idx_guessme_predictions_room_round on public.guessme_predictions(room_id, round_number);

-- ============================================================
-- RLS
-- ============================================================

alter table public.guessme_rounds enable row level security;

-- Participant-scoped, no phase gate — see decision #4 above.
-- target_answer_id stays NULL until judge_predictions sets it at reveal
-- (decision #3), so exposing the whole row early never leaks the answer
-- text through this table.
drop policy if exists "guessme_rounds_select_participant" on public.guessme_rounds;
create policy "guessme_rounds_select_participant" on public.guessme_rounds
  for select using (
    exists (
      select 1 from public.room_participants rp
      where rp.room_id = guessme_rounds.room_id and rp.user_id = auth.uid()
    )
  );
-- No insert/update/delete policy for authenticated/anon — every write goes
-- through start_guessme_round (service_role-only) / judge_predictions
-- (SECURITY DEFINER) below.

alter table public.guessme_predictions enable row level security;

-- Own prediction always readable (so a predictor can see/revise their own
-- guess); every prediction for the round readable once the room has
-- reached 'judging' or later. See decision #2 above — this is the one
-- genuinely fully-enforced hiding requirement in this file, since this
-- table has no pre-existing permissive `using (true)` policy to fight.
drop policy if exists "guessme_predictions_select_own_or_revealed" on public.guessme_predictions;
create policy "guessme_predictions_select_own_or_revealed" on public.guessme_predictions
  for select using (
    predictor_id = auth.uid()
    or exists (
      select 1 from public.rooms r
      join public.room_participants rp on rp.room_id = r.id
      where r.id = guessme_predictions.room_id
        and rp.user_id = auth.uid()
        and r.phase in ('judging', 'scoring', 'ended')
    )
  );
-- No insert/update/delete policy for authenticated/anon — every write goes
-- through submit_prediction / judge_predictions (both SECURITY DEFINER)
-- below.

-- ============================================================
-- start_guessme_round — service_role-only (see decision #5 above). Round 1
-- always targets rooms.host_id directly (decision #6); round N >= 2
-- rotates through participants ordered by joined_at ascending, target =
-- participants[(N-1) mod count]. `on conflict do nothing` makes a
-- duplicate call for the same (room_id, round_number) — a retried
-- edge-function request, a host double-tap — a safe no-op.
-- ============================================================
drop function if exists public.start_guessme_round(uuid, integer);
create or replace function public.start_guessme_round(p_room_id uuid, p_round_number integer)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_room_mode public.game_mode;
  v_room_host_id uuid;
  v_target_user_id uuid;
  v_participant_count integer;
begin
  select rm.mode, rm.host_id into v_room_mode, v_room_host_id
  from public.rooms rm where rm.id = p_room_id;

  if v_room_mode is null then
    raise exception 'Room not found';
  end if;
  if v_room_mode is distinct from 'guessme' then
    raise exception 'Not a guessme room';
  end if;

  if exists (
    select 1 from public.guessme_rounds gr where gr.room_id = p_room_id and gr.round_number = p_round_number
  ) then
    return;
  end if;

  if p_round_number = 1 then
    v_target_user_id := v_room_host_id;
  else
    select count(*) into v_participant_count
    from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id is not null;

    if coalesce(v_participant_count, 0) = 0 then
      raise exception 'No eligible participant to assign as target';
    end if;

    select rp2.user_id into v_target_user_id
    from (
      select rp3.user_id, row_number() over (order by rp3.joined_at asc) - 1 as idx
      from public.room_participants rp3
      where rp3.room_id = p_room_id and rp3.user_id is not null
    ) rp2
    where rp2.idx = (p_round_number - 1) % v_participant_count;
  end if;

  if v_target_user_id is null then
    raise exception 'No eligible participant to assign as target';
  end if;

  insert into public.guessme_rounds (room_id, round_number, target_user_id)
  values (p_room_id, p_round_number, v_target_user_id)
  on conflict (room_id, round_number) do nothing;
end;
$$;

revoke all on function public.start_guessme_round(uuid, integer) from public;
grant execute on function public.start_guessme_round(uuid, integer) to service_role;

-- ============================================================
-- submit_prediction — authenticated, upsert. Blocks the target predicting
-- their own answer, requires the room to actually be in 'predicting' for
-- this exact round, and resets is_correct back to NULL on resubmit (a
-- revise-before-judging edit should never carry over a stale mark).
-- ============================================================
drop function if exists public.submit_prediction(uuid, integer, text);
create or replace function public.submit_prediction(p_room_id uuid, p_round_number integer, p_text text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_predictor_id uuid := auth.uid();
  v_room_mode public.game_mode;
  v_room_phase text;
  v_room_round_number integer;
  v_target_user_id uuid;
  v_is_participant boolean;
begin
  if v_predictor_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_text is null or btrim(p_text) = '' then
    raise exception 'Prediction text is required';
  end if;

  select rm.mode, rm.phase, rm.round_number into v_room_mode, v_room_phase, v_room_round_number
  from public.rooms rm where rm.id = p_room_id;

  if v_room_mode is null then
    raise exception 'Room not found';
  end if;
  if v_room_mode is distinct from 'guessme' then
    raise exception 'Not a guessme room';
  end if;
  if v_room_phase is distinct from 'predicting' then
    raise exception 'Room is not in the predicting phase';
  end if;
  if v_room_round_number is distinct from p_round_number then
    raise exception 'Round mismatch: room is on round %, not %', v_room_round_number, p_round_number;
  end if;

  select gr.target_user_id into v_target_user_id
  from public.guessme_rounds gr
  where gr.room_id = p_room_id and gr.round_number = p_round_number;

  if v_target_user_id is null then
    raise exception 'Round not ready yet';
  end if;
  if v_predictor_id = v_target_user_id then
    raise exception 'The target cannot predict their own answer';
  end if;

  select exists (
    select 1 from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id = v_predictor_id
  ) into v_is_participant;
  if not v_is_participant then
    raise exception 'Not a participant of this room';
  end if;

  insert into public.guessme_predictions (room_id, round_number, predictor_id, prediction_text)
  values (p_room_id, p_round_number, v_predictor_id, btrim(p_text))
  on conflict (room_id, round_number, predictor_id)
  do update set prediction_text = excluded.prediction_text, is_correct = null, created_at = now();
end;
$$;

revoke all on function public.submit_prediction(uuid, integer, text) from public;
grant execute on function public.submit_prediction(uuid, integer, text) to authenticated;

-- ============================================================
-- judge_predictions — target-only. Atomically claims 'judging'->'scoring'
-- (same idiom as close_guessing_round's 'guessing'->'scoring' claim in
-- whosaidit_mode.sql — a retry/double-tap gets zero rows back and this
-- function returns no rows at all, harmless). Applies every hit/miss mark
-- in p_results, defaults any prediction NOT covered by p_results to a
-- miss (see decision #7), resolves and stores the target's real answer
-- (decision #3), awards +10 per correct predictor and +3-per-correct to
-- the target (decision #8), and returns one row per predictor for the
-- reveal screen.
--
-- RETURNS TABLE note: every column reference below is qualified with a
-- table alias, and every local variable is v_-prefixed — same 42702-
-- avoidance convention as whosaidit_mode.sql's close_guessing_round and
-- impostor_mode.sql's close_impostor_round. Loop variable is a single
-- `record` (v_row), never destructured into bare scalars.
-- ============================================================
drop function if exists public.judge_predictions(uuid, integer, jsonb);
create or replace function public.judge_predictions(p_room_id uuid, p_round_number integer, p_results jsonb)
returns table (
  predictor_id        uuid,
  predictor_username   text,
  prediction_text      text,
  correct              boolean,
  xp_awarded            integer,
  target_user_id        uuid,
  target_username       text,
  target_answer_id      uuid,
  target_xp_awarded     integer,
  correct_count         integer
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_room_mode public.game_mode;
  v_room_round_number integer;
  v_room_question_id uuid;
  v_claimed_id uuid;
  v_target_user_id uuid;
  v_target_username text;
  v_target_answer_id uuid;
  v_correct_count integer := 0;
  v_target_xp integer := 0;
  v_item jsonb;
  v_item_predictor_id uuid;
  v_item_is_correct boolean;
  v_row record;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  select rm.mode, rm.round_number, rm.question_id
    into v_room_mode, v_room_round_number, v_room_question_id
  from public.rooms rm
  where rm.id = p_room_id;

  if v_room_mode is null then
    raise exception 'Room not found';
  end if;
  if v_room_mode is distinct from 'guessme' then
    raise exception 'Not a guessme room';
  end if;
  if v_room_round_number is distinct from p_round_number then
    raise exception 'Round mismatch: room is on round %, not %', v_room_round_number, p_round_number;
  end if;

  select gr.target_user_id into v_target_user_id
  from public.guessme_rounds gr
  where gr.room_id = p_room_id and gr.round_number = p_round_number;

  if v_target_user_id is null then
    raise exception 'Round not found';
  end if;
  if v_target_user_id is distinct from v_caller then
    raise exception 'Forbidden: target only';
  end if;

  update public.rooms rm2
  set phase = 'scoring'
  where rm2.id = p_room_id and rm2.phase = 'judging'
  returning rm2.id into v_claimed_id;

  -- Already scored (or not in 'judging') — nothing to do, return no rows.
  if v_claimed_id is null then
    return;
  end if;

  -- Apply every hit/miss mark the target sent. A bogus predictor_id in
  -- p_results just matches 0 rows in the UPDATE, harmless.
  for v_item in select * from jsonb_array_elements(p_results) loop
    v_item_predictor_id := nullif(v_item ->> 'predictor_id', '')::uuid;
    v_item_is_correct := (v_item ->> 'is_correct')::boolean;
    if v_item_predictor_id is null then
      continue;
    end if;

    update public.guessme_predictions gp
    set is_correct = coalesce(v_item_is_correct, false)
    where gp.room_id = p_room_id and gp.round_number = p_round_number and gp.predictor_id = v_item_predictor_id;
  end loop;

  -- Decision #7: any prediction the target never marked (left out of
  -- p_results entirely, e.g. they force-quit judging early) resolves to a
  -- miss, not an ambiguous NULL forever.
  update public.guessme_predictions gp2
  set is_correct = false
  where gp2.room_id = p_room_id and gp2.round_number = p_round_number and gp2.is_correct is null;

  -- Decision #3: resolve + store the target's real answer only now, at
  -- the moment reveal actually starts.
  select an.id into v_target_answer_id
  from public.answers an
  where an.room_id = p_room_id and an.question_id = v_room_question_id and an.user_id = v_target_user_id;

  update public.guessme_rounds gr2
  set target_answer_id = v_target_answer_id
  where gr2.room_id = p_room_id and gr2.round_number = p_round_number;

  select count(*)::integer into v_correct_count
  from public.guessme_predictions gp3
  where gp3.room_id = p_room_id and gp3.round_number = p_round_number and gp3.is_correct = true;

  v_target_xp := v_correct_count * 3;

  select us.username into v_target_username from public.users us where us.id = v_target_user_id;

  if v_target_xp > 0 then
    perform public._apply_xp_award(v_target_user_id, v_target_xp);
  end if;
  update public.room_participants rp
  set score = rp.score + v_target_xp
  where rp.room_id = p_room_id and rp.user_id = v_target_user_id;

  for v_row in
    select gp4.predictor_id as loop_predictor_id, us2.username as loop_username,
           gp4.prediction_text as loop_text, gp4.is_correct as loop_correct
    from public.guessme_predictions gp4
    join public.users us2 on us2.id = gp4.predictor_id
    where gp4.room_id = p_room_id and gp4.round_number = p_round_number
  loop
    if v_row.loop_correct then
      perform public._apply_xp_award(v_row.loop_predictor_id, 10);
      update public.room_participants rp2
      set score = rp2.score + 10
      where rp2.room_id = p_room_id and rp2.user_id = v_row.loop_predictor_id;
    end if;

    predictor_id := v_row.loop_predictor_id;
    predictor_username := v_row.loop_username;
    prediction_text := v_row.loop_text;
    correct := coalesce(v_row.loop_correct, false);
    xp_awarded := case when v_row.loop_correct then 10 else 0 end;
    target_user_id := v_target_user_id;
    target_username := v_target_username;
    target_answer_id := v_target_answer_id;
    target_xp_awarded := v_target_xp;
    correct_count := v_correct_count;
    return next;
  end loop;

  return;
end;
$$;

revoke all on function public.judge_predictions(uuid, integer, jsonb) from public;
grant execute on function public.judge_predictions(uuid, integer, jsonb) to authenticated;
