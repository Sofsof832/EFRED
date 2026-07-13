-- Party room fix. Two root causes made join/create look broken:
--
-- 1) public.room_participants has RLS enabled (schema.sql) but was NEVER
--    given a SELECT policy — not even the "public read" pattern used for
--    every other game table. With RLS on and zero policies, every read is
--    denied by default: the client could join a room via the room-actions
--    Edge Function (service role, bypasses RLS) but could never actually
--    *see* the participant list or receive realtime participant events,
--    because Realtime enforces the same RLS the table has. Fixed below.
--
-- 2) rooms had no notion of "has the host started the game yet" — no
--    column to sync that across clients. Added as `phase`.
--
-- 3) rooms' SELECT policy in schema.sql ("rooms_read_active") is
--    `using (is_active = true)`. close_round sets is_active=false AND
--    phase='ended' in the same UPDATE on the final round — so the
--    game-over row fails its own SELECT policy the instant it's written,
--    and the realtime event for "game over" is delivered to nobody
--    (host included). Every mid-game round update works fine; only the
--    final transition silently dies. Replaced below with a public-read
--    policy so ended rooms stay readable; join_room still gates on
--    is_active server-side, so this doesn't let anyone join a dead room.
--
-- 4) generate_room_code() produced a "XXX-XXX" 7-char code (3 chars, a
--    dash, 3 more), but the client's join input is a plain 6-character
--    field (maxLength=6, no dash handling) — so a created room's own code
--    could never be typed back in to join it. Redefined below to emit 6
--    plain alphanumeric characters, matching the client exactly.
--
-- Also required: the tables below must be added to the `supabase_realtime`
-- publication, or postgres_changes subscriptions receive nothing at all
-- (silently — no error). Run this in the Supabase dashboard's SQL editor,
-- and redeploy supabase/functions/room-actions after this (it now sets/
-- reads `phase` and has the start_game action + the increment-score bug
-- fix described in that file's comments).

alter table public.rooms
  add column if not exists phase text not null default 'lobby'
    check (phase in ('lobby', 'playing', 'ended'));

-- Backfill: rooms already mid-game or over under the old schema (no phase
-- column) should not silently reappear as "lobby".
update public.rooms set phase = 'ended'    where phase = 'lobby' and is_active = false;
update public.rooms set phase = 'playing'  where phase = 'lobby' and is_active = true and round_number > 1;

drop policy if exists "participants_select_in_room" on public.room_participants;
create policy "participants_select_in_room" on public.room_participants
  for select using (true);

drop policy if exists "rooms_read_active" on public.rooms;
drop policy if exists "rooms_read_public" on public.rooms;
create policy "rooms_read_public" on public.rooms
  for select using (true);

create or replace function generate_room_code()
returns text language plpgsql as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text := '';
  i integer;
begin
  for i in 1..6 loop
    code := code || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
  end loop;
  return code;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_participants'
  ) then
    alter publication supabase_realtime add table public.room_participants;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'answers'
  ) then
    alter publication supabase_realtime add table public.answers;
  end if;
end $$;
