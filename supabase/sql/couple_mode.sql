-- Couple mode ("Zu zweit") — step 2 of 2. Run couple_mode_enum.sql FIRST
-- (adds 'couple' to the game_mode enum; can't share a transaction with
-- code that uses the new value).
--
-- 1) get_random_question gets an optional p_category filter so couple
--    rounds can pull from category='couple_icebreaker'/'flirt'/'closer'/
--    'deep' instead of the debate/standard pool every other mode uses.
--
--    IMPORTANT FIX: the existing default branch (`category = 'debate' or
--    tier = 'standard'`) would otherwise start serving the new
--    couple_* questions (they're seeded with tier='standard') to every
--    Home/Solo/Party round for total strangers the instant the couple
--    question seed runs. Excluding `category like 'couple_%'` from the
--    default branch is not optional cleanup — it's the fix that keeps
--    this feature from contaminating every other mode's question pool.
create or replace function get_random_question(exclude_ids uuid[] default '{}', p_category text default null)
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
      )
    )
    and not (id = any(exclude_ids))
  order by random()
  limit 1;
$$;

-- 2) couple_loves — one row per (room, question), tracking which of the
-- (at most 2) participants has tapped "😍 Das trifft es" on their
-- partner's answer. With exactly 2 participants and the UI only ever
-- showing the OTHER partner's answer next to the heart button, "user X
-- tapped" is unambiguous — there's no need to also store which answer_id
-- was tapped to detect a mutual match; once both user ids are in the
-- array, they've each loved the other's answer.
create table if not exists public.couple_loves (
  room_id        uuid not null references public.rooms(id) on delete cascade,
  question_id    uuid not null references public.questions(id),
  loved_user_ids uuid[] not null default '{}',
  xp_awarded     boolean not null default false,
  created_at     timestamptz not null default now(),
  primary key (room_id, question_id)
);

alter table public.couple_loves enable row level security;

drop policy if exists "couple_loves_select" on public.couple_loves;
create policy "couple_loves_select" on public.couple_loves for select using (true);
-- No insert/update policy — only ever written through couple_love_answer
-- (SECURITY DEFINER, service_role-only, called from room-actions'
-- couple_reveal action), same pattern as request_counts in rate_limit.sql.

-- 3) couple_love_answer — the atomic "did this tap complete the match"
-- check. A naive "insert my tap, then SELECT to see if both are present,
-- then award XP" sequence has a race: two taps landing in the same window
-- can each read "both present" and each award +15 XP (30 total instead of
-- 15). This does it in one UPDATE ... RETURNING instead: Postgres
-- serializes concurrent upserts on the same (room_id, question_id) row, so
-- of two near-simultaneous callers, only the SECOND to actually acquire
-- the row lock ever observes the post-append array containing both user
-- ids — the first only ever sees its own id alone. `just_completed` is
-- true for exactly that one caller, exactly once (guarded by xp_awarded so
-- a retried call after the flag is already set never reports true again).
create or replace function public.couple_love_answer(p_room_id uuid, p_question_id uuid, p_user_id uuid)
returns table(loved_user_ids uuid[], just_completed boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ids uuid[];
  v_awarded boolean;
  v_completed boolean := false;
begin
  insert into public.couple_loves (room_id, question_id, loved_user_ids)
  values (p_room_id, p_question_id, array[p_user_id])
  on conflict (room_id, question_id) do update
    set loved_user_ids = case
      when p_user_id = any(couple_loves.loved_user_ids) then couple_loves.loved_user_ids
      else array_append(couple_loves.loved_user_ids, p_user_id)
    end
  returning couple_loves.loved_user_ids, couple_loves.xp_awarded into v_ids, v_awarded;

  if array_length(v_ids, 1) >= 2 and not v_awarded then
    update public.couple_loves set xp_awarded = true
      where room_id = p_room_id and question_id = p_question_id;
    v_completed := true;
  end if;

  return query select v_ids, v_completed;
end;
$$;

revoke all on function public.couple_love_answer(uuid, uuid, uuid) from public;
grant execute on function public.couple_love_answer(uuid, uuid, uuid) to service_role;

-- 4) Realtime — so a partner's heart tap shows up live on the other
-- client without a manual refresh (see party_rooms.sql for why this step
-- is easy to forget: postgres_changes subscriptions silently receive
-- nothing for a table that isn't in this publication).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'couple_loves'
  ) then
    alter publication supabase_realtime add table public.couple_loves;
  end if;
end $$;

-- Deployment: run couple_mode_enum.sql first (its own script/commit), then
-- this file, then redeploy supabase/functions/room-actions:
--   npx supabase functions deploy room-actions
