-- multiplayer_stall_hardening.sql
-- Hardening pass against the stalls documented in MULTIPLAYER_EDGE_CASES.md
-- for whosaidit/impostor/guessme. Two changes, deliberately not a timer
-- system (see that report's §6 and the brief that scoped this file):
--
--   1. Host force-advance for guessme's three target-gated transitions,
--      which — unlike whosaidit/impostor's phase closes, already host-only
--      with no separate blocking role — currently have NO fallback if the
--      target is gone:
--        - judging:    host_force_judge_predictions, reuses
--                       judge_predictions' existing "unmarked prediction
--                       defaults to miss" path (factored into a shared
--                       core, see _judge_predictions_core below) rather
--                       than a second scoring loop.
--        - predicting: handled in room-actions/index.ts
--                       (host_force_close_guessme_predicting) — same
--                       atomic 'predicting'->'judging' claim
--                       close_guessme_predicting already uses, just
--                       host-gated instead of target-gated.
--        - answering:  handled in room-actions/index.ts
--                       (host_force_skip_guessme_round) — no scoring
--                       exists to reuse here (the round never produced
--                       predictions to score), so this skips the round
--                       outright and advances to the next target, reusing
--                       advanceRoomRound with its claim source
--                       parametrized to 'playing' instead of 'scoring'.
--      whosaidit's close_guessing_round and impostor's close_impostor_round
--      are deliberately NOT touched here — both are already host-only with
--      no target/other-role gate (see whosaidit_mode.sql:289-291 and
--      impostor_mode.sql:774), so they already satisfy "the host can close
--      regardless of who was supposed to act." The stall documented for
--      those two (finding #4/#5: the HOST leaves) can't be fixed by a host
--      override, since the host is the very role that's gone — that needs
--      host reassignment, a materially bigger feature, out of scope here.
--
--   2. Prune departed participants from the impostor/target picks
--      (start_impostor_round, start_guessme_round) — the shared root cause
--      behind finding #9 (impostor can assign an absent player) and §4's
--      rotation compounding factor (guessme can re-target an absent
--      player). This app has no presence signal at all (verified: no
--      Realtime presence channel, no heartbeat, no last_seen column —
--      confirmed by grep before writing this file), so both picks use the
--      strongest per-mode signal already on hand instead of inventing one:
--        - impostor: prefer a participant who actually answered LAST round
--          (every player answers every round in this mode, so a missing
--          answer is a clean absence signal, not an optional action).
--        - guessme: exclude a candidate ONLY if their most recent PAST
--          turn as target in this room ended with target_answer_id still
--          null (a proven-unreachable track record) — not "didn't predict
--          last round," since predicting is optional for non-target
--          participants and would false-positive on a genuinely present,
--          just-not-predicting spectator.
--      Both fall back to the unfiltered pick if every candidate is
--      excluded, so neither pick can ever fail the round outright.
-- ============================================================

-- ============================================================
-- _judge_predictions_core — every bit of judge_predictions' original body
-- (guessme_mode.sql:396-543), unchanged in behavior, with the
-- caller-must-be-target check now conditional on p_require_target and the
-- caller identity passed in explicitly rather than read via auth.uid()
-- internally. Never granted to authenticated/anon — only reachable through
-- the two public wrappers below, same "internal helper" convention as
-- whosaidit_mode.sql's _apply_xp_award.
-- ============================================================
drop function if exists public._judge_predictions_core(uuid, integer, jsonb, uuid, boolean);
create or replace function public._judge_predictions_core(
  p_room_id uuid, p_round_number integer, p_results jsonb, p_caller uuid, p_require_target boolean
)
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
  if p_caller is null then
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
  if p_require_target and v_target_user_id is distinct from p_caller then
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

  -- Apply every hit/miss mark the caller sent. A bogus predictor_id in
  -- p_results just matches 0 rows in the UPDATE, harmless. The host-force
  -- path always calls this with p_results = '[]', so every prediction
  -- falls straight through to the unmarked-defaults-to-miss step below.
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

  -- Decision #7: any prediction never marked (left out of p_results
  -- entirely — the target force-quit judging early, or the host forced
  -- this closed with an empty result set) resolves to a miss, not an
  -- ambiguous NULL forever.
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

revoke all on function public._judge_predictions_core(uuid, integer, jsonb, uuid, boolean) from public;

-- ============================================================
-- judge_predictions — same signature and behavior as before, now a thin
-- target-gated wrapper around the shared core. Existing callers
-- (guessme.tsx's handleFinishJudging) are unaffected.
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
begin
  return query
  select * from public._judge_predictions_core(p_room_id, p_round_number, p_results, auth.uid(), true);
end;
$$;

revoke all on function public.judge_predictions(uuid, integer, jsonb) from public;
grant execute on function public.judge_predictions(uuid, integer, jsonb) to authenticated;

-- ============================================================
-- host_force_judge_predictions — the host-only escape hatch for a
-- judging phase stuck because the target is gone (MULTIPLAYER_EDGE_CASES.md
-- §4, the worst finding in that review). Host-gated directly against
-- rooms.host_id (guessme has no guest hosts — see join_room's
-- account-required check — so no host_token fallback is needed, same
-- reasoning whosaidit_mode.sql's close_guessing_round already applies).
-- Always calls the core with p_results = '[]' and p_require_target = false
-- — every prediction falls through to the unmarked-defaults-to-miss path,
-- which is the literal "unanswered entries count as wrong" behavior the
-- client warns about before this is ever callable.
-- ============================================================
drop function if exists public.host_force_judge_predictions(uuid, integer);
create or replace function public.host_force_judge_predictions(p_room_id uuid, p_round_number integer)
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
  v_host_id uuid;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  select rm.host_id into v_host_id from public.rooms rm where rm.id = p_room_id;
  if v_host_id is null or v_host_id is distinct from v_caller then
    raise exception 'Forbidden: host only';
  end if;

  return query
  select * from public._judge_predictions_core(p_room_id, p_round_number, '[]'::jsonb, v_caller, false);
end;
$$;

revoke all on function public.host_force_judge_predictions(uuid, integer) from public;
grant execute on function public.host_force_judge_predictions(uuid, integer) to authenticated;

-- ============================================================
-- start_impostor_round — re-pointed to prefer a participant who answered
-- LAST round over a blind random pick across every room_participants row
-- (the original had no liveness filter at all — MULTIPLAYER_EDGE_CASES.md
-- finding #9). Every impostor player answers every round regardless of
-- variant, so "no answers row for the previous round's pair" is a clean,
-- always-available absence signal here — unlike guessme, nothing optional
-- is being used as a proxy. Round 1 has no previous round to check, so
-- tier 1 naturally yields nothing and falls through to tier 2 (everyone),
-- same as before this change for that round specifically. Same
-- fallback-never-blocks-the-round posture as the pair-picking's existing
-- 3-tier fallback just above this function in impostor_mode.sql.
-- ============================================================
drop function if exists public.start_impostor_round(uuid, integer);
create or replace function public.start_impostor_round(p_room_id uuid, p_round_number integer)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_room_mode public.game_mode;
  v_room_category text;
  v_pair_id uuid;
  v_impostor_user_id uuid;
begin
  select rm.mode, rm.category into v_room_mode, v_room_category
  from public.rooms rm where rm.id = p_room_id;

  if v_room_mode is null then
    raise exception 'Room not found';
  end if;
  if v_room_mode is distinct from 'impostor' then
    raise exception 'Not an impostor room';
  end if;

  if exists (
    select 1 from public.impostor_rounds ir
    where ir.room_id = p_room_id and ir.round_number = p_round_number
  ) then
    return;
  end if;

  -- Tier 1: category-matched, not yet used in this room.
  select qp.id into v_pair_id
  from public.question_pairs qp
  where qp.is_active = true
    and (v_room_category is null or qp.category = v_room_category)
    and qp.id not in (
      select ir2.pair_id from public.impostor_rounds ir2 where ir2.room_id = p_room_id
    )
  order by random()
  limit 1;

  -- Tier 2: any category, not yet used in this room.
  if v_pair_id is null then
    select qp.id into v_pair_id
    from public.question_pairs qp
    where qp.is_active = true
      and qp.id not in (
        select ir3.pair_id from public.impostor_rounds ir3 where ir3.room_id = p_room_id
      )
    order by random()
    limit 1;
  end if;

  -- Tier 3: total fallback — a repeat pair is preferred over a broken
  -- round (only reachable once a room's rounds outlast all 20 pairs).
  if v_pair_id is null then
    select qp.id into v_pair_id
    from public.question_pairs qp
    where qp.is_active = true
    order by random()
    limit 1;
  end if;

  if v_pair_id is null then
    raise exception 'No active question pairs available';
  end if;

  -- Impostor pick, tier 1: prefer someone who answered LAST round (see
  -- header comment above for why this signal is reliable here).
  select rp.user_id into v_impostor_user_id
  from public.room_participants rp
  where rp.room_id = p_room_id and rp.user_id is not null
    and exists (
      select 1
      from public.impostor_rounds ir_prev
      join public.question_pairs qp_prev on qp_prev.id = ir_prev.pair_id
      join public.answers an on an.room_id = p_room_id and an.user_id = rp.user_id
        and an.question_id in (qp_prev.question_a_id, qp_prev.question_b_id)
      where ir_prev.room_id = p_room_id and ir_prev.round_number = p_round_number - 1
    )
  order by random()
  limit 1;

  -- Impostor pick, tier 2: round 1 (no previous round to check), or every
  -- participant went quiet last round — fall back to the full list rather
  -- than failing the round.
  if v_impostor_user_id is null then
    select rp.user_id into v_impostor_user_id
    from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id is not null
    order by random()
    limit 1;
  end if;

  if v_impostor_user_id is null then
    raise exception 'No eligible participant to assign as impostor';
  end if;

  insert into public.impostor_rounds (room_id, round_number, pair_id, impostor_user_id)
  values (p_room_id, p_round_number, v_pair_id, v_impostor_user_id)
  on conflict (room_id, round_number) do nothing;
end;
$$;

revoke all on function public.start_impostor_round(uuid, integer) from public;
grant execute on function public.start_impostor_round(uuid, integer) to service_role;

-- ============================================================
-- start_guessme_round — round >= 2's modular rotation now walks forward
-- from the modular index, skipping any candidate whose most recent PAST
-- turn as target in this room ended with target_answer_id still null (a
-- proven-unreachable track record — see MULTIPLAYER_EDGE_CASES.md §4's
-- rotation compounding factor). Deliberately NOT "didn't predict last
-- round" — predicting is optional for non-target participants, so that
-- signal would wrongly exclude a genuinely present player who simply
-- hasn't had a reason to write anything recently. A participant who has
-- never been target yet has no track record and is always eligible. Walks
-- at most v_participant_count steps, so a room where every candidate has
-- a bad track record still terminates (falls back to the plain modular
-- pick) rather than looping forever. Round 1 is untouched — always
-- rooms.host_id directly, same as before.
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
  v_candidate_id uuid;
  v_offset integer;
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

    for v_offset in 0..(v_participant_count - 1) loop
      select rp2.user_id into v_candidate_id
      from (
        select rp3.user_id, row_number() over (order by rp3.joined_at asc) - 1 as idx
        from public.room_participants rp3
        where rp3.room_id = p_room_id and rp3.user_id is not null
      ) rp2
      where rp2.idx = (p_round_number - 1 + v_offset) % v_participant_count;

      if not exists (
        select 1 from public.guessme_rounds gr_prev
        where gr_prev.room_id = p_room_id
          and gr_prev.target_user_id = v_candidate_id
          and gr_prev.round_number < p_round_number
          and gr_prev.target_answer_id is null
      ) then
        v_target_user_id := v_candidate_id;
        exit;
      end if;
    end loop;

    -- Every candidate in the rotation has a proven-gone track record —
    -- fall back to the plain modular pick rather than failing the round.
    if v_target_user_id is null then
      select rp2.user_id into v_target_user_id
      from (
        select rp3.user_id, row_number() over (order by rp3.joined_at asc) - 1 as idx
        from public.room_participants rp3
        where rp3.room_id = p_room_id and rp3.user_id is not null
      ) rp2
      where rp2.idx = (p_round_number - 1) % v_participant_count;
    end if;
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
