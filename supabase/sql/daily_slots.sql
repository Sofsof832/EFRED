-- daily_slots.sql: extends the single-daily-question system to exactly 3
-- admin-picked daily questions per day, distinguished by daily_slot (1, 2, 3).
-- Supersedes admin_set_daily_question (supabase/sql/admin_daily_question.sql)
-- with a per-slot admin_set_daily_slot — picking a new question for one
-- slot no longer clears the other two, unlike the old single-slot RPC,
-- which always cleared every is_daily row before promoting one.
--
-- Home/Heute screen (app/(tabs)/index.tsx) steps the player through
-- daily_slot 1 -> 2 -> 3 in sequence, showing "Frage X von 3" progress.
-- lib/supabase.ts's questions.getDaily() now returns all 3 (ordered by
-- daily_slot) instead of a single row. The admin panel's "Tagesfragen"
-- card (app/(tabs)/admin/index.tsx) shows all 3 slots, each with its own
-- Bearbeiten / Neue Frage wählen buttons.
--
-- admin_set_daily_slot below is superseded by the redefinition in
-- supabase/sql/daily_confirm.sql, which stops stamping daily_date at pick
-- time (only admin_confirm_daily_questions there does, for all 3 slots at
-- once) — run daily_confirm.sql after this file.

alter table public.questions add column if not exists daily_slot smallint;

alter table public.questions
  drop constraint if exists questions_daily_slot_check;
alter table public.questions
  add constraint questions_daily_slot_check check (daily_slot is null or daily_slot in (1, 2, 3));

-- At most one question may occupy a given slot while marked daily.
-- admin_set_daily_slot below already enforces this by clearing whichever
-- row currently holds that slot before promoting the new one, but this
-- partial unique index makes it a real DB-level guarantee rather than
-- something that only holds as long as every write goes through that one
-- function. NULL daily_slot values (every question not currently a daily
-- pick) never collide with each other under a unique index, so this adds
-- no constraint on the rest of the table.
drop index if exists questions_one_per_daily_slot;
create unique index questions_one_per_daily_slot
  on public.questions (daily_slot)
  where is_daily = true;

-- admin_set_daily_slot: promotes question_id to slot p_slot (1, 2, or 3)
-- for today, from the admin panel's per-slot "🎲 Neue Frage wählen"
-- button (app/(tabs)/admin/index.tsx). Admin-only — is_admin() is
-- re-checked here regardless of what the client believes
-- currentUser.isAdmin is, same pattern as every other admin RPC (see
-- supabase/sql/admin_setup.sql, which this depends on).
--
-- Only clears whichever question currently occupies THIS slot — unlike
-- the old admin_set_daily_question, which cleared every is_daily row on
-- every call — so picking a new question for slot 2 never disturbs
-- slots 1 or 3. Also stamps daily_date = current_date on the promoted
-- row (and clears it on the slot's old occupant): questions.getDaily()
-- (lib/supabase.ts), which actually serves the Home/Heute screen, reads
-- `is_daily = true AND daily_date = today AND daily_slot is not null` —
-- without stamping daily_date here, a promoted question would never
-- actually surface to players.
create or replace function public.admin_set_daily_slot(p_slot smallint, question_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  if p_slot not in (1, 2, 3) then
    raise exception 'Invalid daily slot: %', p_slot;
  end if;

  update public.questions
  set is_daily = false,
      daily_date = null,
      daily_slot = null
  where is_daily = true and daily_slot = p_slot;

  update public.questions
  set is_daily = true,
      daily_date = current_date,
      daily_slot = p_slot
  where id = question_id;
end;
$$;

revoke all on function public.admin_set_daily_slot(smallint, uuid) from public;
grant execute on function public.admin_set_daily_slot(smallint, uuid) to authenticated;

-- Superseded by admin_set_daily_slot above — nothing in the client calls
-- this anymore (see lib/supabase.ts's admin.setDailySlot).
drop function if exists public.admin_set_daily_question(uuid);
