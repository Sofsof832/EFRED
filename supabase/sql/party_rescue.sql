-- party_rescue.sql — server side of the "Party entspannt & stabil" pass.
--
-- RUN ORDER (Supabase SQL editor, one file per run):
--   1. party_modes_precheck.sql  → read-only; every row must say OK (rows
--                                  marked "neu" may say FEHLT — this file
--                                  creates them)
--   2. this file                 → in one go; it ends with a check table,
--                                  every row must say OK
--   3. deploy the edge function  → npx supabase functions deploy room-actions
--   4. the app update            → eas update (or a new build) for testers
-- Any order of 2/3/4 is safe (each side tolerates the other being older —
-- see "COMPATIBILITY" below), but only all three together give the full fix.
--
-- WHAT IT REPAIRS — only if the precheck found it broken, otherwise no-op:
--   0a. rooms_phase_check must allow every phase the five modes use
--       (lobby, playing, scoring, guessing, accusing, predicting, judging,
--       ended, closed). Several older files each re-created this check
--       with only their own phases (close_round_reentry_fix.sql: 4 phases,
--       whosaidit_mode.sql: no accusing/predicting/judging …); re-running
--       one of them after the mode files makes "Wer hat das gesagt?",
--       "Der Hochstapler" and "Errate meine Antwort" fail at the first
--       phase change. The repaired check also keeps every phase value
--       that old rooms still carry, so it never rejects existing rows.
--   0b. rooms.voting_seconds must allow null — room-actions stores null for
--       every room except Big Party; the original schema.sql had it as
--       NOT NULL, which would make every other room creation fail.
--
-- WHAT IT ADDS — nothing existing is changed or removed:
--   a. rooms.timer_seconds — null = "entspannt" (no answering countdown,
--      the new default for every new room), a number = "mit Zeitdruck"
--      (seconds per answer). Set at create_room or by the host in the lobby
--      (room-actions: set_room_timer). Old rooms keep null.
--   b. room_presence + room_heartbeat(room) — every signed-in player's app
--      checks in every ~20 s while it is in a room. Its own table, NOT part
--      of any realtime subscription, so check-ins never wake up the other
--      players' screens. This is the presence signal the app never had
--      (MULTIPLAYER_EDGE_CASES.md §1.1): room-actions' new claim_host uses
--      it to let a player take over a room whose host has been gone for
--      45 s+ — the "Spiel bleibt hängen" fix for Party, Wer hat das gesagt?
--      and Der Hochstapler (findings #4/#5 there), which no host override
--      could solve because the host is the one who's gone.
--   c. get_room_presence(room) — who checked in how many seconds ago
--      (user ids + seconds only), for the app's "host is gone" banner.
--      room_presence_leave(room) marks the caller's own check-in as gone
--      the moment they leave, so nobody keeps waiting for them.
--   d. get_round_progress(room) — per player: has answered the current
--      question / has done this phase's action (guessed, voted, predicted,
--      agreed). User ids and booleans only — never answer text, guesses or
--      who voted for whom — so it can't spoil any reveal. Powers the
--      "wartet noch auf …" list and lets the host's app move the round on
--      by itself once everyone is done.
--
-- COMPATIBILITY:
--   - An app without this update simply never calls b–d; nothing changes
--     for it. An app WITH it on a database WITHOUT this file just gets
--     "function not found" from b–d, which it treats as "unknown" (no
--     banner, no waiting list, host taps as before).
--   - room-actions only writes timer_seconds when the host actually asked
--     for a timer, and claim_host refuses cleanly if room_presence is
--     missing — so a deployed function never breaks room creation on a
--     database that hasn't run this file yet.
--
-- SAFETY: one transaction; every object is created with if-not-exists /
-- create-or-replace, so re-running is a no-op. Undo: party_rescue_rollback.sql.

begin;

-- ============================================================
-- 0a. rooms_phase_check — repair only when a mode phase is missing
-- ============================================================
do $$
declare
  v_needed text[] := array['lobby','playing','scoring','guessing','accusing','predicting','judging','ended','closed'];
  v_def    text;
  v_all    text[];
  v_list   text;
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c
  where c.conrelid = 'public.rooms'::regclass and c.conname = 'rooms_phase_check';

  if v_def is not null
     and v_def like all (array(select '%''' || p || '''%' from unnest(v_needed) p)) then
    return; -- already complete
  end if;

  -- every needed phase + whatever phase values existing rooms still carry
  select array_agg(distinct x order by x) into v_all
  from (
    select unnest(v_needed) as x
    union
    select r.phase from public.rooms r where r.phase is not null
  ) s;

  select string_agg(quote_literal(x), ', ') into v_list from unnest(v_all) x;

  alter table public.rooms drop constraint if exists rooms_phase_check;
  execute 'alter table public.rooms add constraint rooms_phase_check check (phase in (' || v_list || '))';
end $$;

-- ============================================================
-- 0b. rooms.voting_seconds may be null
-- ============================================================
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'rooms'
      and column_name = 'voting_seconds' and is_nullable = 'NO'
  ) then
    alter table public.rooms alter column voting_seconds drop not null;
  end if;
end $$;

-- ============================================================
-- a. rooms.timer_seconds
-- ============================================================
alter table public.rooms
  add column if not exists timer_seconds integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'rooms_timer_seconds_check' and conrelid = 'public.rooms'::regclass
  ) then
    alter table public.rooms
      add constraint rooms_timer_seconds_check
      check (timer_seconds is null or timer_seconds between 15 and 180);
  end if;
end $$;

-- ============================================================
-- b. room_presence + room_heartbeat
-- ============================================================
create table if not exists public.room_presence (
  room_id       uuid        not null references public.rooms(id) on delete cascade,
  user_id       uuid        not null references public.users(id) on delete cascade,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- Locked table: only the security-definer functions below (and the edge
-- function's service role) ever touch it. No policies on purpose.
alter table public.room_presence enable row level security;
revoke all on table public.room_presence from anon, authenticated;

-- Returns true when the check-in was stored. A guest (no auth.uid()) or a
-- caller who isn't in the room gets false, never an error — the app calls
-- this blindly on a timer.
create or replace function public.room_heartbeat(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_room_id is null then
    return false;
  end if;
  if not exists (
    select 1 from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id = v_uid
  ) then
    return false;
  end if;

  insert into public.room_presence as pr (room_id, user_id, first_seen_at, last_seen_at)
  values (p_room_id, v_uid, now(), now())
  on conflict (room_id, user_id) do update set last_seen_at = excluded.last_seen_at;
  return true;
end;
$$;

revoke all on function public.room_heartbeat(uuid) from public, anon;
grant execute on function public.room_heartbeat(uuid) to authenticated;

-- ============================================================
-- c. get_room_presence
-- ============================================================
create or replace function public.get_room_presence(p_room_id uuid)
returns table (user_id uuid, seconds_ago integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select pr.user_id,
         greatest(0, floor(extract(epoch from (now() - pr.last_seen_at))))::integer
  from public.room_presence pr
  where pr.room_id = p_room_id
    and exists (
      select 1 from public.room_participants rp
      where rp.room_id = p_room_id and rp.user_id = auth.uid()
    );
$$;

revoke all on function public.get_room_presence(uuid) from public, anon;
grant execute on function public.get_room_presence(uuid) to authenticated;

-- c2. room_presence_leave — the app's "I'm leaving this room" signal: marks
-- the caller's OWN check-in as long gone, so the others' waiting list and
-- auto-advance stop waiting for them right away instead of after ~45 s.
-- Returns false (never an error) when there's nothing to mark.
create or replace function public.room_presence_leave(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_rows integer;
begin
  if v_uid is null or p_room_id is null then
    return false;
  end if;
  update public.room_presence pr
     set last_seen_at = now() - interval '1 day'
   where pr.room_id = p_room_id and pr.user_id = v_uid;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end;
$$;

revoke all on function public.room_presence_leave(uuid) from public, anon;
grant execute on function public.room_presence_leave(uuid) to authenticated;

-- ============================================================
-- d. get_round_progress
--    One row per signed-in participant. "answered": an answer to the
--    room's current question exists (impostor: either of this round's two
--    variants). "acted": this phase's per-player action exists for the
--    current round. Each mode reads only its own table, in its own RETURN
--    QUERY, so a database that lacks one mode's tables still serves the
--    other modes.
-- ============================================================
create or replace function public.get_round_progress(p_room_id uuid)
returns table (user_id uuid, answered boolean, acted boolean)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_mode text;
  v_round integer;
  v_question_id uuid;
  v_qa uuid;
  v_qb uuid;
begin
  if v_caller is null then
    return;
  end if;
  if not exists (
    select 1 from public.room_participants rp0
    where rp0.room_id = p_room_id and rp0.user_id = v_caller
  ) then
    return;
  end if;

  select rm.mode::text, rm.round_number, rm.question_id
    into v_mode, v_round, v_question_id
  from public.rooms rm
  where rm.id = p_room_id;

  if v_mode is null then
    return;
  end if;

  v_qa := v_question_id;
  v_qb := v_question_id;

  if v_mode = 'impostor' then
    select qp.question_a_id, qp.question_b_id into v_qa, v_qb
    from public.impostor_rounds ir
    join public.question_pairs qp on qp.id = ir.pair_id
    where ir.room_id = p_room_id and ir.round_number = v_round;

    return query
    select pp.uid,
           exists (select 1 from public.answers an
                   where an.room_id = p_room_id and an.user_id = pp.uid
                     and an.question_id in (v_qa, v_qb)),
           exists (select 1 from public.impostor_votes iv
                   where iv.room_id = p_room_id and iv.round_number = v_round
                     and iv.voter_id = pp.uid)
    from (select distinct rp.user_id as uid from public.room_participants rp
          where rp.room_id = p_room_id and rp.user_id is not null) pp;
    return;
  end if;

  if v_mode = 'whosaidit' then
    return query
    select pp.uid,
           exists (select 1 from public.answers an
                   where an.room_id = p_room_id and an.user_id = pp.uid
                     and an.question_id = v_question_id),
           exists (select 1 from public.answer_guesses ag
                   where ag.room_id = p_room_id and ag.round_number = v_round
                     and ag.guesser_id = pp.uid)
    from (select distinct rp.user_id as uid from public.room_participants rp
          where rp.room_id = p_room_id and rp.user_id is not null) pp;
    return;
  end if;

  if v_mode = 'guessme' then
    return query
    select pp.uid,
           exists (select 1 from public.answers an
                   where an.room_id = p_room_id and an.user_id = pp.uid
                     and an.question_id = v_question_id),
           exists (select 1 from public.guessme_predictions gp
                   where gp.room_id = p_room_id and gp.round_number = v_round
                     and gp.predictor_id = pp.uid)
    from (select distinct rp.user_id as uid from public.room_participants rp
          where rp.room_id = p_room_id and rp.user_id is not null) pp;
    return;
  end if;

  if v_mode = 'couple' then
    return query
    select pp.uid,
           exists (select 1 from public.answers an
                   where an.room_id = p_room_id and an.user_id = pp.uid
                     and an.question_id = v_question_id),
           exists (select 1 from public.couple_agreements ca
                   where ca.room_id = p_room_id and ca.round_number = v_round
                     and ca.user_id = pp.uid)
    from (select distinct rp.user_id as uid from public.room_participants rp
          where rp.room_id = p_room_id and rp.user_id is not null) pp;
    return;
  end if;

  -- party (and anything else): "acted" = voted on this question's answers.
  return query
  select pp.uid,
         exists (select 1 from public.answers an
                 where an.room_id = p_room_id and an.user_id = pp.uid
                   and an.question_id = v_question_id),
         exists (select 1 from public.votes vo
                 join public.answers av on av.id = vo.answer_id
                 where vo.room_id = p_room_id and vo.voter_id = pp.uid
                   and av.question_id = v_question_id)
  from (select distinct rp.user_id as uid from public.room_participants rp
        where rp.room_id = p_room_id and rp.user_id is not null) pp;
end;
$$;

revoke all on function public.get_round_progress(uuid) from public, anon;
grant execute on function public.get_round_progress(uuid) to authenticated;

-- PostgREST: pick up the new column and functions right away.
notify pgrst, 'reload schema';

commit;

-- ============================================================
-- Check table — every row must say OK.
-- ============================================================
select nr, pruefung, case when ok then 'OK' else 'FEHLT' end as ergebnis
from (
  select 1 as nr, 'Raum-Phasen: alle 9 Phasen der Spielmodi erlaubt'::text as pruefung,
    coalesce((select pg_get_constraintdef(c.oid) from pg_constraint c
              where c.conrelid = 'public.rooms'::regclass and c.conname = 'rooms_phase_check')
             like all (array['%''lobby''%','%''playing''%','%''scoring''%','%''guessing''%','%''accusing''%',
                             '%''predicting''%','%''judging''%','%''ended''%','%''closed''%']), false) as ok
  union all
  select 2, 'rooms.voting_seconds darf leer sein',
    coalesce((select is_nullable = 'YES' from information_schema.columns
              where table_schema = 'public' and table_name = 'rooms' and column_name = 'voting_seconds'), true)
  union all
  select 3, 'rooms.timer_seconds (leer = entspannt)',
    exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'rooms' and column_name = 'timer_seconds'
              and is_nullable = 'YES') as ok
  union all
  select 4, 'room_presence: Tabelle gesperrt (RLS an, keine Rechte für Clients)',
    coalesce((select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.room_presence')), false)
    and not has_table_privilege('authenticated', 'public.room_presence', 'SELECT')
    and not has_table_privilege('anon', 'public.room_presence', 'SELECT')
  union all
  select 5, 'room_heartbeat → nur angemeldete Spieler',
    coalesce(has_function_privilege('authenticated', to_regprocedure('public.room_heartbeat(uuid)'), 'EXECUTE')
         and not has_function_privilege('anon', to_regprocedure('public.room_heartbeat(uuid)'), 'EXECUTE'), false)
  union all
  select 6, 'get_room_presence → nur angemeldete Spieler',
    coalesce(has_function_privilege('authenticated', to_regprocedure('public.get_room_presence(uuid)'), 'EXECUTE')
         and not has_function_privilege('anon', to_regprocedure('public.get_room_presence(uuid)'), 'EXECUTE'), false)
  union all
  select 7, 'get_round_progress → nur angemeldete Spieler',
    coalesce(has_function_privilege('authenticated', to_regprocedure('public.get_round_progress(uuid)'), 'EXECUTE')
         and not has_function_privilege('anon', to_regprocedure('public.get_round_progress(uuid)'), 'EXECUTE'), false)
  union all
  select 8, 'room_presence_leave → nur angemeldete Spieler',
    coalesce(has_function_privilege('authenticated', to_regprocedure('public.room_presence_leave(uuid)'), 'EXECUTE')
         and not has_function_privilege('anon', to_regprocedure('public.room_presence_leave(uuid)'), 'EXECUTE'), false)
  union all
  select 9, 'Probelauf: Funktionen laufen fehlerfrei (leerer Raum)',
    public.room_heartbeat('00000000-0000-0000-0000-000000000000'::uuid) = false
    and public.room_presence_leave('00000000-0000-0000-0000-000000000000'::uuid) = false
    and (select count(*) from public.get_room_presence('00000000-0000-0000-0000-000000000000'::uuid)) = 0
    and (select count(*) from public.get_round_progress('00000000-0000-0000-0000-000000000000'::uuid)) = 0
) checks
order by nr;
