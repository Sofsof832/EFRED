-- party_rescue_rollback.sql — undoes party_rescue.sql. Only if it really
-- has to come out again.
--
-- ORDER: roll the edge function back first (or deploy one without
-- set_room_timer / claim_host), then run this file in one go.
--
-- WHAT GOES: rooms.timer_seconds (every room's timer choice is lost —
-- rooms fall back to whatever the app does without it), room_presence with
-- all check-ins, and the four functions. Nothing else is touched.
--
-- WHAT STAYS: party_rescue.sql's two repairs (rooms_phase_check allowing
-- all nine mode phases, rooms.voting_seconds allowing null). They are not
-- part of the new feature — undoing them would break room creation and the
-- three newer modes again — so this file deliberately leaves them alone.

begin;

drop function if exists public.get_round_progress(uuid);
drop function if exists public.room_presence_leave(uuid);
drop function if exists public.get_room_presence(uuid);
drop function if exists public.room_heartbeat(uuid);
drop table if exists public.room_presence;

alter table public.rooms drop constraint if exists rooms_timer_seconds_check;
alter table public.rooms drop column if exists timer_seconds;

notify pgrst, 'reload schema';

commit;

select nr, pruefung, case when ok then 'OK' else 'FEHLT' end as ergebnis
from (
  select 1 as nr, 'rooms.timer_seconds entfernt'::text as pruefung,
    not exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'rooms' and column_name = 'timer_seconds') as ok
  union all
  select 2, 'room_presence entfernt', to_regclass('public.room_presence') is null
  union all
  select 3, 'Funktionen entfernt',
    to_regprocedure('public.room_heartbeat(uuid)') is null
    and to_regprocedure('public.get_room_presence(uuid)') is null
    and to_regprocedure('public.get_round_progress(uuid)') is null
    and to_regprocedure('public.room_presence_leave(uuid)') is null
) checks
order by nr;
