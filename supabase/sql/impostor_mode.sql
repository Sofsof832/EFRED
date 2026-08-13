-- "Der Hochstapler" ("The Impostor") — step 2 of 2. Run
-- impostor_mode_enum.sql FIRST, alone, then this file, then
-- impostor_pairs.sql.
--
-- Hidden-role deduction Party variant: every player gets question variant
-- A of a curated pair; one randomly chosen player (never told) gets
-- variant B instead. Everyone answers (same submission path as Party/
-- whosaidit — unchanged), then everyone sees every answer with its
-- author's name attached and votes for whoever they suspect got the odd
-- question out.
--
-- Phase machine for an impostor room (rooms.phase):
--   lobby -> playing (answering — each player fetches THEIR OWN assigned
--   variant via get_my_question, never the other) -> accusing (host-only
--   close_impostor_answering in room-actions/index.ts claims
--   'playing'->'accusing') -> scoring (close_impostor_round below claims
--   'accusing'->'scoring', tallies votes, awards XP) -> playing (next
--   round) or ended, both driven by the host's "Continue" tap
--   (room-actions/index.ts's advance_round).
--
-- STATEMENT ORDER in this file (fixed after a first-pass run failed with
-- 42P01 "relation impostor_rounds does not exist"): the original draft
-- interleaved each table with its own RLS section immediately below it —
-- question_pairs's policy USING clause joins against impostor_rounds,
-- which hadn't been created yet at that point in the file. Postgres
-- resolves every table a CREATE POLICY's USING expression touches at
-- CREATE POLICY time, not lazily at first use, so table order matters
-- here in a way it wouldn't for, say, two independent tables. Fixed
-- structure, walked against every cross-reference below:
--   1. rooms.phase check constraint (only touches the pre-existing rooms
--      table).
--   2. All three CREATE TABLE statements, in FK dependency order:
--      question_pairs (FKs only to the pre-existing questions table) ->
--      impostor_rounds (FKs to question_pairs.id and users.id, so must
--      follow question_pairs) -> impostor_votes (FKs only to the
--      pre-existing users/rooms tables, no ordering constraint against
--      the other two, kept last for narrative grouping). Each table's
--      own index immediately follows its CREATE TABLE.
--   3. All three RLS enable + policy statements, only now that every
--      table they can possibly reference exists: question_pairs's policy
--      needs impostor_rounds (step 2 above); impostor_rounds's policy
--      needs only rooms/room_participants (pre-existing) plus itself;
--      impostor_votes's policy needs only room_participants (pre-existing)
--      plus itself. No policy here references a table created after it.
--   4. Functions, in the order they're first needed by the app (not that
--      it matters for correctness — every one of them only references
--      objects from steps 1-3 above, which are already committed by the
--      time any function is defined, let alone called): the two shared
--      redefinitions (get_random_question, _pick_daily_fallback_candidate,
--      neither of which touches any table from step 2/3) first, then
--      start_impostor_round -> get_my_question -> get_round_answers ->
--      submit_impostor_vote -> close_impostor_round, each of which
--      references impostor_rounds/question_pairs/impostor_votes — all
--      already created above.
--
-- Deliberate scope decisions (flagged for review, not silently assumed —
-- same convention as whosaidit_mode.sql's header):
--
--   1. Guests are blocked from JOINING an impostor room entirely (see
--      join_room's check in room-actions/index.ts, mirroring whosaidit's
--      identical guard) — a guest has no auth.uid() for get_my_question/
--      submit_impostor_vote to identify, and impostor_rounds.
--      impostor_user_id needs a real users.id to assign. Every impostor
--      participant is therefore a real, logged-in user.
--
--   2. Min 4 / max 8 players — max is enforced the same way whosaidit's is
--      (max_players forced to 8 at create_room regardless of client input);
--      min 4 can't be enforced at join time (a room always starts at 1
--      participant), so it lives in start_game instead, plus the
--      client-side disabled Start button + hint.
--
--   3. start_impostor_round is granted to service_role ONLY, never to
--      authenticated/anon — same pattern as couple_mode.sql's
--      couple_love_answer, and for the identical reason: this function
--      picks the room's next round AND the impostor, so if it were
--      callable directly by any client the host would learn who the
--      impostor is (the return value would have to be void anyway, but a
--      malicious/curious client could still trigger it repeatedly to probe
--      timing, or worse, a compromised host client could call it early to
--      manipulate the pick). "Host-only" is therefore enforced up in
--      room-actions/index.ts's start_game and advance_round handlers (the
--      same isRoomHost() check every other host action already uses)
--      BEFORE they call this RPC under the service role — the RPC itself
--      is simply unreachable by any client, the same trust boundary
--      couple_love_answer already established. auth.uid() resolves to
--      NULL under the service role (see the "Admin bypass" comment in
--      room-actions/index.ts for why), so an auth.uid()-based check here
--      would actively reject the one caller that's supposed to use it.
--
--   4. get_round_answers is a 5th RPC, not in the original 4-RPC brief —
--      added because it's structurally required for the accusing phase to
--      work at all. Every other mode's "this round's answers" query keys
--      on (room_id, question_id), because question_id is the same for
--      every player in a round. Here it ISN'T (that's the entire
--      mechanic) — the two variant question_ids for the current round can
--      only be resolved by looking up impostor_rounds -> question_pairs,
--      both of which are RLS-locked to nobody pre-reveal (see #5 below).
--      Rather than relaxing that lock or adding a round_number column to
--      the shared `answers` table (which the brief asked to leave
--      untouched — "reuse the existing answer submission path
--      unchanged"), this SECURITY DEFINER RPC resolves the pair
--      server-side and returns just the round's answers, joined with
--      author username/avatar. It reveals nothing about which variant is
--      which — same "who said it, not who has the odd question" posture
--      as the accusing-phase UI itself.
--
--   5. impostor_rounds and question_pairs are both RLS-gated to
--      "readable only once the room has reached phase 'scoring' or
--      'ended'" — not merely "participant of the room", which is what a
--      literal reading of "participants can only read/write rows for
--      rooms they belong to" would give question_pairs (a global content
--      table with no room_id of its own). Two reasons for the phase gate
--      instead:
--        a. impostor_rounds.impostor_user_id must never be readable before
--           reveal, including by the impostor themselves (they are never
--           told) — a bare participant-scoped policy would let anyone
--           query their own room's row directly via the REST API and read
--           it off, no UI cooperation required.
--        b. Without gating question_pairs the same way, a savvy player
--           could browse ALL 20 pairs ahead of time and memorize which
--           question texts are "the shifted one" before ever seeing which
--           pair a given round drew — a content leak the couple_% category
--           exclusion mechanism (mechanism #6 below) doesn't address,
--           since that's about keeping these rows OUT of daily/random
--           pools, not about who can read the table at all.
--      Every client (host and non-host alike) independently reconstructs
--      the reveal screen's data from these two tables plus impostor_votes
--      once phase='scoring', exactly mirroring how whosaidit's reveal
--      screen recomputes revealData client-side from raw answer_guesses/
--      answers rows via RLS rather than trusting only the host's
--      close_guessing_round return value.
--
--   6. The 40 seed question rows (supabase/sql/impostor_pairs.sql) get
--      category = 'impostor' — NOT one of the real Arena ids, even though
--      question_pairs.category (a separate column, used only to filter
--      WHICH PAIR a room draws from) reuses those same Arena ids. This
--      keeps the couple_% exclusion mechanism's pattern intact: both
--      get_random_question's "mixed pool" branch and
--      _pick_daily_fallback_candidate's 4-tier cascade already exclude
--      `category not like 'couple_%'`; both are redefined below (same
--      exact signatures, so plain `create or replace`, no drop needed) to
--      also exclude `category not like 'impostor%'`. Without this, every
--      impostor variant row — tier='standard' as required — would show up
--      in ordinary Party rounds and the daily rotation, both as a
--      standalone half-a-pair with no indication it was ever part of one.
--      This is the one deliberately additive touch to shared
--      daily-rotation/random-pick infrastructure that Party/Couple/Solo/
--      whosaidit also use — every existing category's behavior is
--      unchanged; only the new 'impostor' category is newly excluded.
--
--   7. Scoring is summed into ONE 'impostor_round'-context XP award per
--      player per round via the shared _apply_xp_award helper (see
--      whosaidit_mode.sql for where that helper was introduced) — same
--      reasoning as whosaidit: xp_events has no event_type column to
--      begin with, so there is no separate "context" value to store; the
--      helper is simply reused, not duplicated an eighth time.
--
-- Run this in the Supabase dashboard's SQL editor, then
-- supabase/sql/impostor_pairs.sql, then redeploy
-- supabase/functions/room-actions:
--   npx supabase functions deploy room-actions

-- ============================================================
-- rooms.phase check constraint — add 'accusing' to the live definition
-- (supabase/sql/sudden_death.sql, most recently extended by
-- whosaidit_mode.sql). Every other mode's phase values are unchanged;
-- this purely adds one more allowed value.
-- ============================================================
alter table public.rooms drop constraint if exists rooms_phase_check;
alter table public.rooms add constraint rooms_phase_check
  check (phase in ('lobby', 'playing', 'scoring', 'tie_pending', 'sudden_death', 'guessing', 'accusing', 'ended'));

-- ============================================================
-- TABLES — all three created before any RLS/policy below, in FK
-- dependency order (question_pairs before impostor_rounds, which
-- references it; impostor_votes has no FK to either sibling table, so its
-- position relative to them is unconstrained, kept last for narrative
-- grouping). See the file header's "STATEMENT ORDER" note for why this
-- grouping — rather than one table-then-its-own-RLS block at a time —
-- is what makes the RLS section below valid.
-- ============================================================

-- question_pairs — the curated content table. category reuses the same
-- Arena ids as lib/arenas.ts (so the entry screen's category picker can
-- filter pairs the same way whosaidit's picker filters questions);
-- difficulty is editorial ("how obvious is the shift"), never used in any
-- query, purely descriptive for whoever maintains the content.
create table if not exists public.question_pairs (
  id             uuid primary key default uuid_generate_v4(),
  question_a_id  uuid not null references public.questions(id),
  question_b_id  uuid not null references public.questions(id),
  category       text,
  difficulty     text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);

create index if not exists idx_question_pairs_category_active on public.question_pairs (category, is_active);

-- impostor_rounds — one row per (room, round): which pair was drawn, and
-- who this round's impostor is. Unique on (room_id, round_number) so a
-- retried/duplicate start_impostor_round call for the same round is a
-- harmless no-op (see that function's `on conflict do nothing` below).
create table if not exists public.impostor_rounds (
  id                 uuid primary key default uuid_generate_v4(),
  room_id            uuid not null references public.rooms(id) on delete cascade,
  round_number       integer not null,
  pair_id            uuid not null references public.question_pairs(id),
  impostor_user_id   uuid not null references public.users(id),
  created_at         timestamptz not null default now(),
  unique (room_id, round_number)
);

create index if not exists idx_impostor_rounds_room on public.impostor_rounds(room_id);

-- impostor_votes — one row per (round, voter): who they accuse this
-- round. Unique on (room_id, round_number, voter_id) so re-voting
-- overwrites, same "submit again to change your mind" convention as
-- answer_guesses in whosaidit_mode.sql.
create table if not exists public.impostor_votes (
  id                  uuid primary key default uuid_generate_v4(),
  room_id             uuid not null references public.rooms(id) on delete cascade,
  round_number        integer not null,
  voter_id            uuid not null references public.users(id) on delete cascade,
  suspected_user_id   uuid not null references public.users(id) on delete cascade,
  created_at          timestamptz not null default now(),
  unique (room_id, round_number, voter_id)
);

create index if not exists idx_impostor_votes_room_round on public.impostor_votes(room_id, round_number);

-- ============================================================
-- RLS — enable + policy for each of the three tables above, now that all
-- three exist (question_pairs's policy below joins against
-- impostor_rounds, which must already be a real table for CREATE POLICY
-- to accept the USING clause).
-- ============================================================

alter table public.question_pairs enable row level security;

-- See deliberate-scope-decision #5 above: reveal-scoped, not blanket
-- participant-scoped — only visible through a round the caller actually
-- played, once that round's room has reached 'scoring' or 'ended'.
drop policy if exists "question_pairs_select_revealed" on public.question_pairs;
create policy "question_pairs_select_revealed" on public.question_pairs
  for select using (
    exists (
      select 1
      from public.impostor_rounds ir
      join public.rooms r on r.id = ir.room_id
      join public.room_participants rp on rp.room_id = r.id
      where ir.pair_id = question_pairs.id
        and rp.user_id = auth.uid()
        and r.phase in ('scoring', 'ended')
    )
  );
-- No insert/update/delete policy for authenticated/anon — content is
-- admin-managed via SQL only (supabase/sql/impostor_pairs.sql), same as
-- every other question-bank table in this project.

alter table public.impostor_rounds enable row level security;

-- See deliberate-scope-decision #5 above — impostor_user_id must never be
-- readable pre-reveal, including by the impostor themselves, so this is
-- gated on room phase, not just room membership.
drop policy if exists "impostor_rounds_select_revealed" on public.impostor_rounds;
create policy "impostor_rounds_select_revealed" on public.impostor_rounds
  for select using (
    exists (
      select 1 from public.rooms r
      join public.room_participants rp on rp.room_id = r.id
      where r.id = impostor_rounds.room_id
        and rp.user_id = auth.uid()
        and r.phase in ('scoring', 'ended')
    )
  );
-- No insert/update/delete policy for authenticated/anon — every write goes
-- through start_impostor_round (service_role-only, see below).

alter table public.impostor_votes enable row level security;

-- Participant-scoped, no phase gate — same posture as
-- answer_guesses_select_participant in whosaidit_mode.sql (who-voted-for-
-- whom isn't the secret this mode protects; the impostor's identity is).
drop policy if exists "impostor_votes_select_participant" on public.impostor_votes;
create policy "impostor_votes_select_participant" on public.impostor_votes
  for select using (
    exists (
      select 1 from public.room_participants rp
      where rp.room_id = impostor_votes.room_id and rp.user_id = auth.uid()
    )
  );
-- No insert/update/delete policy for authenticated/anon — every write goes
-- through submit_impostor_vote (SECURITY DEFINER, see below).

-- ============================================================
-- get_random_question — redefined again (same 3-arg signature as
-- couple_sublevels.sql's version, so `create or replace` needs no drop)
-- purely to add the 'impostor%' exclusion from the default/mixed pool.
-- See deliberate-scope-decision #6 above. p_category-specific calls are
-- unaffected: impostor rows never have category = a real Arena id, so
-- they were never reachable that way regardless.
-- ============================================================
create or replace function get_random_question(exclude_ids uuid[] default '{}', p_category text default null, p_sub_level int default null)
returns setof public.questions
language sql
security definer
as $$
  select *
  from public.questions
  where is_active = true
    and (
      (p_category is not null and category = p_category)
      or (
        p_category is null
        and (category = 'debate' or tier = 'standard')
        and (category is null or category not like 'couple_%')
        and (category is null or category not like 'impostor%')
      )
    )
    and (p_sub_level is null or sub_level = p_sub_level)
    and not (id = any(exclude_ids))
  order by random()
  limit 1;
$$;

-- ============================================================
-- _pick_daily_fallback_candidate — redefined again (same 4-arg signature
-- as question_types.sql's version, so `create or replace` needs no drop)
-- purely to add the same 'impostor%' exclusion to all 4 tiers, alongside
-- the existing couple_% exclusion. See deliberate-scope-decision #6 above.
-- ============================================================
create or replace function public._pick_daily_fallback_candidate(
  p_today date,
  p_required_type public.question_type default null,
  p_excluded_type public.question_type default null,
  p_exclude_hypothetical boolean default false
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_result uuid;
begin
  -- Tier 1: type-compliant + non-hypothetical-if-flagged + fresh.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_required_type is null or q.question_type = p_required_type)
    and (p_excluded_type is null or q.question_type is distinct from p_excluded_type)
    and (not p_exclude_hypothetical or q.question_type <> 'hypothetical')
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 2: type-compliant + non-hypothetical-if-flagged, ignore the
  -- 30-day window.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_required_type is null or q.question_type = p_required_type)
    and (p_excluded_type is null or q.question_type is distinct from p_excluded_type)
    and (not p_exclude_hypothetical or q.question_type <> 'hypothetical')
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 3: type-compliant only — drop the non-hypothetical preference
  -- (freshness stays dropped from tier 2).
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_required_type is null or q.question_type = p_required_type)
    and (p_excluded_type is null or q.question_type is distinct from p_excluded_type)
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 4: total fallback, identical to the pre-question_type behavior —
  -- never leave a slot empty. Still excludes couple_%/impostor% content:
  -- neither belongs in the daily rotation under any circumstance, thin
  -- pool or not.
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

-- ============================================================
-- start_impostor_round — service_role-only (see deliberate-scope-decision
-- #3 above). Picks a random active pair not yet used in THIS room (3-tier
-- fallback: category-matched+unused -> any category+unused -> any active
-- pair at all, so a thin category or a room that outlasts all 20 pairs
-- never breaks the round instead of silently degrading), a random real
-- participant as impostor, and writes the row. `on conflict do nothing`
-- makes a duplicate call for the same (room_id, round_number) — a retried
-- edge-function request, a host double-tap — a safe no-op rather than a
-- second, different random pick overwriting the first.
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

  select rp.user_id into v_impostor_user_id
  from public.room_participants rp
  where rp.room_id = p_room_id and rp.user_id is not null
  order by random()
  limit 1;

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
-- get_my_question — the calling player's assigned variant for this round,
-- nothing else. Whether they got A or B is never exposed, not even
-- implicitly (the returned shape is identical either way).
-- ============================================================
drop function if exists public.get_my_question(uuid, integer);
create or replace function public.get_my_question(p_room_id uuid, p_round_number integer)
returns table (
  question_id uuid,
  text_de     text,
  text_ar     text,
  text_en     text
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_is_participant boolean;
  v_impostor_user_id uuid;
  v_pair_id uuid;
  v_question_a_id uuid;
  v_question_b_id uuid;
  v_assigned_id uuid;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  select exists (
    select 1 from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id = v_caller
  ) into v_is_participant;
  if not v_is_participant then
    raise exception 'Not a participant of this room';
  end if;

  select ir.impostor_user_id, ir.pair_id into v_impostor_user_id, v_pair_id
  from public.impostor_rounds ir
  where ir.room_id = p_room_id and ir.round_number = p_round_number;

  if v_pair_id is null then
    raise exception 'Round not ready yet';
  end if;

  select qp.question_a_id, qp.question_b_id into v_question_a_id, v_question_b_id
  from public.question_pairs qp
  where qp.id = v_pair_id;

  v_assigned_id := case when v_caller = v_impostor_user_id then v_question_b_id else v_question_a_id end;

  return query
  select qs.id, qs.text_de, qs.text_ar, qs.text_en
  from public.questions qs
  where qs.id = v_assigned_id;
end;
$$;

revoke all on function public.get_my_question(uuid, integer) from public;
grant execute on function public.get_my_question(uuid, integer) to authenticated;

-- ============================================================
-- get_round_answers — see deliberate-scope-decision #4 above for why this
-- exists. Resolves the round's two variant question_ids server-side (the
-- caller never learns which is which) and returns every answer submitted
-- to either one this round, joined with the author's username/avatar —
-- exactly the shape the accusing screen needs (author name + answer text,
-- no question text).
-- ============================================================
drop function if exists public.get_round_answers(uuid, integer);
create or replace function public.get_round_answers(p_room_id uuid, p_round_number integer)
returns table (
  answer_id   uuid,
  user_id     uuid,
  username    text,
  avatar_url  text,
  text        text
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_is_participant boolean;
  v_pair_id uuid;
  v_question_a_id uuid;
  v_question_b_id uuid;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  select exists (
    select 1 from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id = v_caller
  ) into v_is_participant;
  if not v_is_participant then
    raise exception 'Not a participant of this room';
  end if;

  select ir.pair_id into v_pair_id
  from public.impostor_rounds ir
  where ir.room_id = p_room_id and ir.round_number = p_round_number;

  if v_pair_id is null then
    raise exception 'Round not ready yet';
  end if;

  select qp.question_a_id, qp.question_b_id into v_question_a_id, v_question_b_id
  from public.question_pairs qp
  where qp.id = v_pair_id;

  return query
  select an.id, an.user_id, us.username, us.avatar_url, an.text
  from public.answers an
  join public.users us on us.id = an.user_id
  where an.room_id = p_room_id
    and an.question_id in (v_question_a_id, v_question_b_id);
end;
$$;

revoke all on function public.get_round_answers(uuid, integer) from public;
grant execute on function public.get_round_answers(uuid, integer) to authenticated;

-- ============================================================
-- submit_impostor_vote — one player's accusation for this round. Upsert
-- on (room_id, round_number, voter_id) so re-voting overwrites (see the
-- table's own comment above). Cannot target yourself; target must be a
-- genuine participant of this room, checked server-side, not just
-- excluded client-side by construction.
-- ============================================================
drop function if exists public.submit_impostor_vote(uuid, integer, uuid);
create or replace function public.submit_impostor_vote(p_room_id uuid, p_round_number integer, p_suspected_user_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_voter_id uuid := auth.uid();
  v_room_mode public.game_mode;
  v_room_phase text;
  v_room_round_number integer;
  v_is_participant boolean;
  v_target_is_participant boolean;
begin
  if v_voter_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_suspected_user_id = v_voter_id then
    raise exception 'Cannot vote for yourself';
  end if;

  select rm.mode, rm.phase, rm.round_number into v_room_mode, v_room_phase, v_room_round_number
  from public.rooms rm where rm.id = p_room_id;

  if v_room_mode is null then
    raise exception 'Room not found';
  end if;
  if v_room_mode is distinct from 'impostor' then
    raise exception 'Not an impostor room';
  end if;
  if v_room_phase is distinct from 'accusing' then
    raise exception 'Room is not in the accusing phase';
  end if;
  if v_room_round_number is distinct from p_round_number then
    raise exception 'Round mismatch: room is on round %, not %', v_room_round_number, p_round_number;
  end if;

  select exists (
    select 1 from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id = v_voter_id
  ) into v_is_participant;
  if not v_is_participant then
    raise exception 'Not a participant of this room';
  end if;

  select exists (
    select 1 from public.room_participants rp2
    where rp2.room_id = p_room_id and rp2.user_id = p_suspected_user_id
  ) into v_target_is_participant;
  if not v_target_is_participant then
    raise exception 'Suspected player is not a participant of this room';
  end if;

  insert into public.impostor_votes (room_id, round_number, voter_id, suspected_user_id)
  values (p_room_id, p_round_number, v_voter_id, p_suspected_user_id)
  on conflict (room_id, round_number, voter_id)
  do update set suspected_user_id = excluded.suspected_user_id, created_at = now();
end;
$$;

revoke all on function public.submit_impostor_vote(uuid, integer, uuid) from public;
grant execute on function public.submit_impostor_vote(uuid, integer, uuid) to authenticated;

-- ============================================================
-- close_impostor_round — host-only (auth.uid() = rooms.host_id, checked
-- directly here, called by the host's own client via supabase.rpc — same
-- pattern as whosaidit's close_guessing_round, unlike start_impostor_round
-- above). Atomically claims 'accusing'->'scoring' (same idiom as
-- close_guessing_round's 'guessing'->'scoring' claim: only the first call
-- for a given round actually scores it).
--
-- Scoring:
--   - each non-impostor whose vote matches the real impostor: +10
--   - the impostor, if fewer than half the room's players voted for them
--     (survived undetected): +15; otherwise (caught): +0
-- Awarded through the shared _apply_xp_award helper (see
-- deliberate-scope-decision #7 above), never a new copy of that logic.
--
-- RETURNS TABLE note: every column reference below is qualified with a
-- table/CTE alias, and every local variable is v_-prefixed — same
-- ambiguous-column-reference (42702) precaution whosaidit_mode.sql's
-- close_guessing_round documents. The reveal data (both variants, the
-- impostor's identity, vote tally) is denormalized onto every returned
-- row rather than fetched separately, since this return value only ever
-- reaches the host who called it; every other client independently
-- reconstructs the identical reveal from raw RLS-readable rows once
-- phase='scoring' (see deliberate-scope-decision #5 above).
-- ============================================================
drop function if exists public.close_impostor_round(uuid, integer);
create or replace function public.close_impostor_round(p_room_id uuid, p_round_number integer)
returns table (
  user_id                 uuid,
  username                text,
  is_impostor             boolean,
  voted_for_user_id       uuid,
  correct                 boolean,
  xp_awarded              integer,
  pair_id                 uuid,
  question_a_id           uuid,
  question_b_id           uuid,
  impostor_user_id        uuid,
  votes_against_impostor  integer,
  total_players           integer
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_room_host_id uuid;
  v_room_mode public.game_mode;
  v_room_round_number integer;
  v_claimed_id uuid;
  v_pair_id uuid;
  v_impostor_id uuid;
  v_question_a_id uuid;
  v_question_b_id uuid;
  v_total_players integer;
  v_votes_against_impostor integer;
  v_row record;
  v_xp integer;
  v_correct boolean;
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
  if v_room_mode is distinct from 'impostor' then
    raise exception 'Not an impostor room';
  end if;
  if v_room_round_number is distinct from p_round_number then
    raise exception 'Round mismatch: room is on round %, not %', v_room_round_number, p_round_number;
  end if;

  update public.rooms rm2
  set phase = 'scoring'
  where rm2.id = p_room_id and rm2.phase = 'accusing'
  returning rm2.id into v_claimed_id;

  -- Already scored (or not in 'accusing') — nothing to do, return no rows.
  if v_claimed_id is null then
    return;
  end if;

  select ir.pair_id, ir.impostor_user_id into v_pair_id, v_impostor_id
  from public.impostor_rounds ir
  where ir.room_id = p_room_id and ir.round_number = p_round_number;

  select qp.question_a_id, qp.question_b_id into v_question_a_id, v_question_b_id
  from public.question_pairs qp where qp.id = v_pair_id;

  select count(*)::integer into v_total_players
  from public.room_participants rp
  where rp.room_id = p_room_id and rp.user_id is not null;

  select count(*)::integer into v_votes_against_impostor
  from public.impostor_votes iv
  where iv.room_id = p_room_id and iv.round_number = p_round_number
    and iv.suspected_user_id = v_impostor_id;

  for v_row in
    select
      pid.user_id as loop_user_id,
      us.username as loop_username,
      vt.suspected_user_id as loop_vote
    from (
      select distinct rp3.user_id as user_id
      from public.room_participants rp3
      where rp3.room_id = p_room_id and rp3.user_id is not null
    ) pid
    join public.users us on us.id = pid.user_id
    left join public.impostor_votes vt
      on vt.room_id = p_room_id and vt.round_number = p_round_number and vt.voter_id = pid.user_id
  loop
    if v_row.loop_user_id = v_impostor_id then
      -- Not applicable to the impostor themselves — they didn't vote on
      -- their own identity, this column just describes non-impostors.
      v_correct := null;
      if v_votes_against_impostor < (v_total_players::numeric / 2) then
        v_xp := 15;
      else
        v_xp := 0;
      end if;
    else
      -- coalesce(...): an abstaining non-impostor (no impostor_votes row
      -- this round) has loop_vote = null, which `null = v_impostor_id`
      -- would otherwise leave as null (neither ✓ nor ✗) instead of the
      -- explicit "wrong" a non-vote actually is.
      v_correct := coalesce(v_row.loop_vote = v_impostor_id, false);
      v_xp := case when v_correct then 10 else 0 end;
    end if;

    if v_xp > 0 then
      perform public._apply_xp_award(v_row.loop_user_id, v_xp);
    end if;

    update public.room_participants rp4
    set score = rp4.score + v_xp
    where rp4.room_id = p_room_id and rp4.user_id = v_row.loop_user_id;

    user_id := v_row.loop_user_id;
    username := v_row.loop_username;
    is_impostor := (v_row.loop_user_id = v_impostor_id);
    voted_for_user_id := v_row.loop_vote;
    correct := v_correct;
    xp_awarded := v_xp;
    pair_id := v_pair_id;
    question_a_id := v_question_a_id;
    question_b_id := v_question_b_id;
    impostor_user_id := v_impostor_id;
    votes_against_impostor := v_votes_against_impostor;
    total_players := v_total_players;
    return next;
  end loop;

  return;
end;
$$;

revoke all on function public.close_impostor_round(uuid, integer) from public;
grant execute on function public.close_impostor_round(uuid, integer) to authenticated;
