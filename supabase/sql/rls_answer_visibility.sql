-- Closes the RLS gap documented in supabase/sql/guessme_mode.sql's own
-- header comment (decision #1) and independently verified in
-- ARCHITECTURE_AUDIT_DELTA.md §3: public.answers, public.rooms, and
-- public.room_participants all currently carry an unconditional
-- `using (true)` SELECT policy, which lets any caller holding the app's
-- public anon key read another room's answers (whosaidit: who-said-it,
-- guessme: the target's hidden answer, impostor: the impostor's identity,
-- all inferable/readable before their intended reveal) and enumerate every
-- room ever created, participant or not.
--
-- Idempotent — safe to re-run. Run once in the Supabase SQL editor; no
-- redeploy of room-actions or any Edge Function needed (see the
-- SECURITY DEFINER / service_role note below for why).
--
-- ============================================================
-- Everything that reads these three tables was enumerated first (not
-- assumed) — see ARCHITECTURE_AUDIT_DELTA.md §3.2 and the follow-up
-- Step 2 enumeration for the full list. Two categories are structurally
-- unaffected by anything in this file, regardless of how tight these
-- policies get:
--   1. Every Postgres function that reads any of these three tables is
--      `security definer` (get_feed, get_style_counts, get_weekly_archive,
--      every whosaidit/impostor/guessme RPC, get_admin_stats, etc.) — such
--      functions run as their owner (postgres, which has BYPASSRLS by
--      default in an unmodified Supabase project) and never consult these
--      policies at all.
--   2. supabase/functions/room-actions/index.ts authenticates to Postgres
--      with SUPABASE_SERVICE_ROLE_KEY (index.ts:229-231) — the
--      service_role Postgres role also bypasses RLS by grant, independent
--      of any policy here. It already does its own authorization in code
--      (host tokens, phase claims, participant checks), so room creation,
--      joining by code, starting a game, and every close_*/advance_round
--      action are completely untouched by this file.
--
-- What genuinely depends on these policies, and is the actual scope of
-- this fix: `roomsApi.getParticipants` (lib/supabase.ts), and the 5
-- postgres_changes listener types wired up in `roomsApi.subscribeToRoom`
-- (room_participants INSERT/UPDATE, answers INSERT/UPDATE, rooms UPDATE) —
-- all 5 filtered to a specific room_id, all called by every one of the 5
-- room-mode screens (party/couple/whosaidit/impostor/guessme) for the
-- caller's own currently-joined room. Realtime's postgres_changes engine
-- enforces RLS per-subscriber same as a direct SELECT would: a blocked
-- event simply never arrives, with no error on either side, which is
-- exactly the silent-hang failure mode already hit 3 times in this
-- codebase via other causes (git log: d1c076d, 8b78ec4, 1211bcf were a
-- different bug class, but "client waits forever with zero signal" is the
-- same shape of failure) — so the guest-compatibility branch below is not
-- optional polish, it's what keeps that failure mode from recurring here.
-- ============================================================

-- ============================================================
-- is_room_participant(p_room_id): the single source of truth every policy
-- below reads from — same shape as admin_setup.sql's is_admin().
--
-- Why a SECURITY DEFINER helper instead of inlining the EXISTS subquery
-- directly into each policy: participants_select_in_room (below) is a
-- policy ON public.room_participants itself. A raw
-- `using (exists (select 1 from room_participants rp where ...))` written
-- directly as that table's own policy would make Postgres apply
-- room_participants' RLS to the subquery's own scan of room_participants —
-- a self-referential policy. Postgres does not deadlock on this, but it is
-- a well-known footgun (the subquery's rows are themselves gated by the
-- very policy being evaluated, so an off-by-one in the condition can leave
-- every row invisible to everyone, including the row's own owner) and it
-- is not a pattern to introduce for the first time in a security-tightening
-- pass. Wrapping the check in a SECURITY DEFINER function sidesteps this
-- entirely: the function's internal query runs as the function owner
-- (bypasses RLS, same reasoning as is_admin() reading admin_flags), so
-- calling it from room_participants' own policy never re-triggers that
-- same policy. This function is also reused unchanged by the rooms and
-- answers policies below, so the participant-or-guest rule is defined in
-- exactly one place.
--
-- The guest branch: `auth.uid() is null and rp.user_id is null and
-- r.mode = 'party'` matches an anonymous caller against a PARTY room that
-- has at least one guest participant row — it does not (and cannot,
-- since a guest has no stable identity) verify that the anonymous caller
-- IS a specific guest, only that the room in question is a mode that
-- allows guests at all. This reads more permissive than it is, but not
-- costless — see the "RESIDUAL EXPOSURE" block below for what remains,
-- and why Party specifically keeps this branch while Couple does not:
--
--   - Party is the ONLY mode where code permits a guest participant row
--     to exist at all. Guest HOSTING is duel-only (`isGuestDuelCreate` in
--     room-actions/index.ts, gated to `mode === 'party' &&
--     max_players === 2`); guest JOINING has no size restriction, so a
--     guest can join a Party room of any size (duel, 8-player group,
--     100-player Big Party), not just duels.
--   - DATA (live query, run before narrowing this branch to `party` only):
--     9 guest participants across 69 Party rooms; 0 across 16 Couple
--     rooms; 0 across the 1 guessme room on record. Party genuinely uses
--     this path — a real, currently-used one, not a hypothetical.
--   - Couple used to permit guest joins in code too (join_room had no
--     Couple-specific rejection), which briefly meant this `r.mode =
--     'party'` check was tighter than what room-actions allowed — a
--     Couple guest could still have been admitted into a room they then
--     couldn't read anything in. That gap is now closed at BOTH layers:
--     join_room's guest rejection (below) covers whosaidit, impostor,
--     guessme, AND couple, so a Couple guest is refused at join time with
--     a clear "this mode requires an account" error instead of being let
--     in and then finding an empty room. See RESIDUAL EXPOSURE below.
--   - whosaidit/impostor/guessme/couple all reject a guest join
--     server-side before any row is written (room-actions/index.ts's
--     join_room — `if ((room.mode === 'whosaidit' || room.mode ===
--     'impostor' || room.mode === 'guessme' || room.mode === 'couple')
--     && !user)`), so a room in any of those four modes can never have a
--     null-user_id participant row — the guest branch is structurally
--     unreachable for all four, regardless of the `r.mode = 'party'`
--     check. The check itself is still worth keeping rather than
--     deleting: it documents the intent explicitly (only Party gets this
--     branch) instead of relying entirely on join_room never changing,
--     and it's a second, independent layer if that ever drifts.
--
-- No bootstrapping race: room-actions/index.ts's create_room handler
-- inserts the (possibly guest) host's own room_participants row
-- synchronously, before the room is ever returned to the client
-- (index.ts:539-544, "Auto-join host"), and join_room does the same for a
-- joiner before its own HTTP response completes. Every client-side caller
-- of getParticipants/subscribeToRoom only runs after receiving that
-- response, so its own participant row (or, for a guest, at least one
-- guest row for that room) already exists by the time this function is
-- ever evaluated for them.
-- ============================================================
drop function if exists public.is_room_participant(uuid);
create or replace function public.is_room_participant(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.room_participants rp
    join public.rooms r on r.id = rp.room_id
    where rp.room_id = p_room_id
      and (
        rp.user_id = auth.uid()
        or (
          auth.uid() is null
          and rp.user_id is null
          -- The one guest-permitting mode, kept in this single spot so
          -- all three policies below inherit it from one place rather
          -- than each repeating their own check. If a future mode needs
          -- guest support, this is the one line to change — do not add a
          -- second copy of this condition anywhere else.
          and r.mode = 'party'
        )
      )
  );
$$;

revoke all on function public.is_room_participant(uuid) from public;
grant execute on function public.is_room_participant(uuid) to anon;
grant execute on function public.is_room_participant(uuid) to authenticated;

-- ============================================================
-- RESIDUAL EXPOSURE — read this before assuming this file closes
-- everything.
--
-- Couple and whosaidit/impostor/guessme are now closed at BOTH layers:
-- RLS (this file — no anonymous caller can read any of these four modes'
-- rooms, participants, or answers, since none of them can ever produce a
-- guest room_participants row for the `r.mode = 'party'` branch to match)
-- AND room-actions (join_room now rejects a guest join for all four with
-- a clear 403 "This mode requires an account" — see
-- supabase/functions/room-actions/index.ts). A Couple guest join attempt
-- is refused outright with that message, not admitted into a room they
-- then can't read. That includes the most sensitive content in the app
-- (Couple) and the three modes this fix specifically exists to protect.
--
-- What remains open, by design, is narrower than it was in an earlier
-- draft of this file: PARTY rooms that contain at least one guest
-- participant, full stop — no other mode has any residual exposure at
-- all. The guest branch has no per-guest identity to check — RLS sees
-- only "this caller is anonymous" and "this room is a Party room with a
-- guest in it," never "this specific caller is the specific guest who
-- joined this specific room." That means: for any such Party room, ANY
-- anonymous caller holding the app's public anon key — not just that
-- room's own participants — can read:
--   - rooms: question_id, phase, round_number, code, max_players, mode
--   - room_participants: every participant's username/guest_name, score,
--     ready state
--   - answers: every answer's text, style, and author for every round
--     played in that room
--
-- This is accepted as low-severity: Party's answers are designed to
-- become visible to the whole room once voting opens anyway, so the
-- practical effect is "readable by a non-participant, and up to one
-- round earlier than the UI would normally show it" — not exposure of
-- something the mode ever promised to keep hidden. Party also genuinely
-- needs this branch to keep functioning — 9 guest participants across 69
-- rooms in the snapshot checked before writing this file, a real,
-- currently-used path, not a hypothetical one. Closing this one too would
-- mean either blocking Party guests outright (a real product regression —
-- unlike Couple's 0-usage snapshot, Party's guest path is actively used)
-- or the same real per-participant identity mechanism noted above (a
-- signed token or JWT claim minted at join time) — a genuine
-- auth-architecture addition, not something this policy-only pass does.
-- ============================================================

-- ============================================================
-- answers: room_id is null stays public (Feed, public/own profile history,
-- weekly archive's `my`/`top` answer lookups — every one of those already
-- either filters room_id is null explicitly or runs through a
-- SECURITY DEFINER function that never consults this policy at all, see
-- the header note above). A room-scoped answer is now only visible to a
-- participant (or guest) of that exact room — this is the actual fix:
-- previously any caller could read any room's answers regardless of
-- participation.
-- ============================================================
drop policy if exists "answers_select_public" on public.answers;
drop policy if exists "answers_read_all" on public.answers;
create policy "answers_read_all" on public.answers
  for select using (
    room_id is null or public.is_room_participant(room_id)
  );

-- ============================================================
-- rooms: every row is a room, so there is no "room_id is null" public
-- branch the way answers has one — visibility is participant-only, full
-- stop. This does NOT affect joining by code: join_room (room-actions,
-- service_role) looks up the room server-side and was never gated by this
-- policy (see header note). No client anywhere reads public.rooms
-- directly except roomsApi.getParticipants's join (room_id-scoped, always
-- the caller's own room) and subscribeToRoom's `rooms` UPDATE listener
-- (same scoping) — lib/supabase.ts's roomsApi.getRoom, the one direct
-- unscoped reader, was confirmed to have zero call sites anywhere in the
-- app and was deleted rather than reasoned about further.
-- ============================================================
drop policy if exists "rooms_read_active" on public.rooms;
drop policy if exists "rooms_read_public" on public.rooms;
create policy "rooms_read_public" on public.rooms
  for select using (
    public.is_room_participant(id)
  );

-- ============================================================
-- room_participants: same participant-or-guest rule, via the same helper
-- (see is_room_participant's own comment above for why this is NOT a raw
-- self-referential EXISTS on this table). "Who's in this room" was never
-- the secret any of the three new modes protect (guessme_mode.sql's own
-- decision #4 says as much for guessme specifically — every participant
-- already needs to see who else is in the room for the lobby/waiting
-- screen), so this tightening is purely about closing the room-enumeration
-- half of the exploit path (§3.1 of the delta audit: rooms_read_public
-- alone let a caller list every room ever created; a scoped
-- room_participants policy on top of a scoped rooms policy removes any
-- other way to backdoor into that same enumeration).
-- ============================================================
drop policy if exists "participants_select_in_room" on public.room_participants;
create policy "participants_select_in_room" on public.room_participants
  for select using (
    public.is_room_participant(room_id)
  );

-- ============================================================
-- Deliberately untouched — out of scope for this fix:
--   - couple_loves_select (couple_mode.sql) — `using (true)`, a different
--     table, not named in the task. Still wide open; not evaluated here.
--   - room_host_tokens — no SELECT policy for authenticated/anon at all
--     (only ever read by room-actions via service_role); untouched.
--   - Every INSERT/UPDATE/DELETE policy on all three tables in scope here
--     (answers_insert_own, etc.) — this file only replaces SELECT
--     policies. Write paths are unaffected by any of the above.
-- ============================================================
