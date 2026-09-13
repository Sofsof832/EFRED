-- Couple mode: agree/disagree reveal mechanic + end-of-game compatibility
-- score. Replaces the old single "Das trifft es" love-tap (couple_loves /
-- couple_love_answer, see couple_mode.sql) — that table only tracked WHO
-- tapped, not WHICH choice each partner made, so it can't back a real
-- two-choice mechanic. couple_loves/couple_love_answer are left in place,
-- unused — not dropped, since this file only adds new objects.
--
-- Idempotent — safe to re-run.

-- 1) couple_agreements — one row per (room, round, user): each partner's
-- own agree/disagree tap for that round. Unlike couple_loves' array-append
-- design, this is a plain row-per-user table because each partner writes
-- their OWN row directly from the client (see RLS below) — there's no
-- concurrent-write-to-the-same-row race to guard against the way the old
-- array column needed.
create table if not exists public.couple_agreements (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms(id) on delete cascade,
  round_number  int not null,
  user_id       uuid not null,
  agreed        boolean not null,
  -- Guards couple_agreement_bonus below against a client calling it twice
  -- for the same real mutual-agreement round (that RPC's own "prove both
  -- sides agreed" check alone doesn't stop a replay of a still-true fact).
  -- Same job as couple_loves.xp_awarded, one column over from its table.
  bonus_awarded boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (room_id, round_number, user_id)
);

alter table public.couple_agreements enable row level security;

-- Participants can read every row in their own room (needed for the
-- end-of-game compatibility score, which aggregates every round at once,
-- not just the current one).
drop policy if exists "couple_agreements_select" on public.couple_agreements;
create policy "couple_agreements_select" on public.couple_agreements
  for select using (public.is_room_participant(room_id));

-- Each participant inserts only their own row, only in a room they're
-- actually in. No update/delete policy for regular users — bonus_awarded
-- is only ever flipped by couple_agreement_bonus below (SECURITY DEFINER,
-- runs as the function owner, bypasses RLS), same pattern couple_loves
-- already uses for xp_awarded.
drop policy if exists "couple_agreements_insert" on public.couple_agreements;
create policy "couple_agreements_insert" on public.couple_agreements
  for insert with check (user_id = auth.uid() and public.is_room_participant(room_id));

-- 2) Realtime — so a partner's tap shows up live on the other client
-- without a manual refresh (see party_rooms.sql/couple_mode.sql for why
-- this step is easy to forget: postgres_changes subscriptions silently
-- receive nothing for a table that isn't in this publication).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'couple_agreements'
  ) then
    alter publication supabase_realtime add table public.couple_agreements;
  end if;
end $$;

-- 3) couple_agreement_bonus — flat +5 XP each, only once both partners
-- have independently recorded "agreed" for the same round. Deliberately a
-- NEW, separate function rather than adding a branch to award_xp_event:
-- that function is called from live answer/vote/win/archive_answer paths
-- across the whole app, and its signature can't be extended via CREATE OR
-- REPLACE without a drop-and-recreate (see award_xp_event_consolidated.sql
-- header) — not worth the blast radius for one small bonus. This still
-- follows the same convention (users.xp/level update + an xp_events row,
-- so the bonus shows up in leaderboard activity like every other XP
-- source) and duplicates award_xp_event's small level-lookup block, the
-- same intentional cross-boundary duplication lib/couple.ts's own header
-- already documents as this codebase's accepted pattern.
--
-- The "both sides actually agreed" check mirrors award_xp_event's 'vote'
-- branch (a real backing row must exist before XP is granted) — already
-- stricter than that function's 'answer'/'win'/'archive_answer' branches,
-- which have no backing-row check at all. bonus_awarded then closes the
-- one gap that check alone doesn't: calling this twice for the same
-- still-true round.
create or replace function public.couple_agreement_bonus(p_room_id uuid, p_round_number int)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  v_my_row_agreed boolean;
  v_bonus_awarded boolean;
  v_xp integer := 5;
  current_xp integer;
  new_xp integer;
  new_level integer;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select agreed, bonus_awarded into v_my_row_agreed, v_bonus_awarded
  from public.couple_agreements
  where room_id = p_room_id and round_number = p_round_number and user_id = p_user_id;

  if v_my_row_agreed is null or not v_my_row_agreed then
    raise exception 'No agreed row found for this user/room/round';
  end if;
  if v_bonus_awarded then
    raise exception 'Bonus already awarded for this round';
  end if;

  if not exists (
    select 1 from public.couple_agreements
    where room_id = p_room_id and round_number = p_round_number
      and user_id <> p_user_id and agreed = true
  ) then
    raise exception 'Partner has not agreed for this round';
  end if;

  select xp into current_xp from public.users where id = p_user_id;
  if current_xp is null then
    raise exception 'User not found';
  end if;

  new_xp := current_xp + v_xp;
  select level into new_level
  from public.level_thresholds
  where xp_required <= new_xp
  order by xp_required desc
  limit 1;

  update public.users set
    xp = new_xp,
    level = coalesce(new_level, 1),
    updated_at = now()
  where id = p_user_id;

  insert into public.xp_events (user_id, amount) values (p_user_id, v_xp);

  update public.couple_agreements set bonus_awarded = true
    where room_id = p_room_id and round_number = p_round_number and user_id = p_user_id;
end;
$$;

revoke all on function public.couple_agreement_bonus(uuid, int) from public;
grant execute on function public.couple_agreement_bonus(uuid, int) to authenticated;

-- Deployment: run this file in the Supabase SQL editor. No Edge Function
-- redeploy needed for this file itself (the client calls this RPC and
-- inserts couple_agreements rows directly) — room-actions only needs
-- redeploying separately to drop the now-dead couple_reveal action.
