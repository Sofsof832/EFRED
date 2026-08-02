-- Leaderboards for app/leaderboard.tsx's two tabs, both ranked by
-- users.xp directly: get_friends_leaderboard (the people a player
-- follows, plus themselves) and, added later (2026-08),
-- get_global_leaderboard + get_my_global_rank (top 100 players
-- worldwide, plus the caller's own rank if they're outside that top 100).
--
-- Also adds xp_events, a per-award XP log (user_id, amount, created_at)
-- that award_xp_event writes to on every call. Not used for this
-- leaderboard's ranking (that's plain users.xp), but kept in place for a
-- possible future weekly/windowed view — see get_friends_leaderboard's
-- own comment for why the ranking itself moved off of it.
--
-- No backfill: xp_events rows only start accumulating from whenever this
-- is run — irrelevant to the (unwindowed) total-XP ranking itself, but
-- worth knowing if a weekly view is ever built on top of this later.
--
-- Party mode's XP is awarded entirely server-side in the room-actions
-- Edge Function (supabase/functions/room-actions/index.ts's close_round),
-- which already bypasses award_xp_event and writes users.xp/level
-- directly (see combo_system.sql's own comment on this) — close_round was
-- updated separately to also insert into xp_events for that path, so both
-- Home/Solo and Party wins are logged there. Doesn't matter for this
-- leaderboard (ranked by users.xp, which both paths always update either
-- way) but does matter for any future xp_events-based view.

-- ============================================================
-- xp_events: one row per XP award, so weekly (or any other window) sums
-- are computable after the fact instead of only ever having a running total.
-- ============================================================
create table if not exists public.xp_events (
  id         uuid primary key default uuid_generate_v4(),
  user_id    uuid not null references public.users(id) on delete cascade,
  amount     integer not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_xp_events_user_created on public.xp_events(user_id, created_at);

alter table public.xp_events enable row level security;

-- A user can read their own event history. No insert/update/delete policy
-- for authenticated/anon — rows are only ever written by award_xp_event
-- below (security definer, bypasses RLS), never directly by the client.
drop policy if exists "xp_events_select_own" on public.xp_events;
create policy "xp_events_select_own" on public.xp_events
  for select using (auth.uid() = user_id);

-- ============================================================
-- award_xp_event: same body as supabase/sql/combo_system.sql (win_streak
-- tracking + combo multiplier), with one addition — logs the actual
-- awarded amount (post-multiplier) to xp_events.
-- ============================================================
create or replace function public.award_xp_event(event_type text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  p_xp integer;
  current_xp integer;
  current_streak integer;
  new_streak integer;
  combo_multiplier numeric;
  new_xp integer;
  new_level integer;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select xp, win_streak into current_xp, current_streak
  from public.users where id = p_user_id;
  if current_xp is null then
    raise exception 'User not found';
  end if;

  if event_type = 'win' then
    new_streak := coalesce(current_streak, 0) + 1;
    combo_multiplier := case
      when new_streak >= 3 then 2.0
      when new_streak >= 2 then 1.5
      else 1.0
    end;
    p_xp := round(100 * combo_multiplier);
  elsif event_type = 'answer' then
    p_xp := 10;
  elsif event_type = 'vote' then
    p_xp := 25;
  else
    raise exception 'Unknown XP event type: %', event_type;
  end if;

  new_xp := current_xp + p_xp;

  select level into new_level
  from public.level_thresholds
  where xp_required <= new_xp
  order by xp_required desc
  limit 1;

  update public.users set
    xp = new_xp,
    level = coalesce(new_level, 1),
    win_streak = case when event_type = 'win' then new_streak else win_streak end,
    updated_at = now()
  where id = p_user_id;

  insert into public.xp_events (user_id, amount) values (p_user_id, p_xp);
end;
$$;

revoke all on function public.award_xp_event(text) from public;
grant execute on function public.award_xp_event(text) to authenticated;

-- ============================================================
-- get_friends_leaderboard: the people p_user_id follows, plus p_user_id
-- themselves, ordered by TOTAL XP (users.xp — the same running total
-- shown on their own profile) descending.
--
-- Previously ranked by weekly XP summed from xp_events since the most
-- recent Monday, which meant anyone who hadn't earned XP yet *this week*
-- showed 0 regardless of their real standing. Switched to users.xp so
-- the board shows everyone's actual total immediately. xp_events and
-- award_xp_event's writes to it are UNCHANGED and still happening — kept
-- for a possible future weekly view — this function just no longer reads
-- from it.
--
-- p_user_id must equal auth.uid() — despite being a parameter (matching
-- the requested signature), this is never trusted as an arbitrary
-- caller-supplied identity, same discipline as every other RPC in this
-- schema (award_xp_event, admin_* — see supabase/sql/admin_setup.sql).
-- Without that check, security definer would let any authenticated user
-- read a stranger's entire follow list.
-- ============================================================
-- dominant_style: each row's most-frequent answers.style (mode()), the
-- same "which companion" signal profile.tsx computes client-side from
-- local answerHistory for the signed-in user — but for OTHER users there
-- is no local history to read, so it's computed here instead, the same
-- way get_style_counts (supabase/sql/feed_optimization.sql) does for a
-- single target user. Null (no answers yet, or none survived is_flagged)
-- means the client shows the CompanionEgg mystery state, same as everywhere else.
-- dominant_style_count: how many answers u has in their own dominant_style
-- — added alongside dominant_style so app/leaderboard.tsx can compute that
-- companion's OWN progression stage (stageForStyleCount in
-- lib/companions.ts) instead of stageForLevel(u.level). Companions now
-- evolve from their own style's answer count, independent of the
-- player's overall level — see lib/companions.ts's stageForStyleCount and
-- components/CompanionShowcase.tsx, which uses the same idea for the
-- signed-in player's own companions via get_style_counts.
--
-- Postgres cannot change a function's return type via CREATE OR REPLACE —
-- the drop below makes re-running this file safe whether or not an older
-- signature (pre-dominant_style_count) is already deployed.
drop function if exists public.get_friends_leaderboard(uuid);
create or replace function public.get_friends_leaderboard(p_user_id uuid)
returns table (
  user_id              uuid,
  username             text,
  avatar_url           text,
  level                integer,
  total_xp             integer,
  dominant_style       public.answer_style,
  dominant_style_count integer
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if p_user_id is distinct from auth.uid() then
    raise exception 'Forbidden: can only view your own leaderboard';
  end if;

  return query
  with friend_ids as (
    select following_id as id from public.follows where follower_id = p_user_id
    union
    select p_user_id as id
  )
  select
    u.id,
    u.username,
    u.avatar_url,
    u.level,
    u.xp as total_xp,
    (
      select mode() within group (order by a.style)
      from public.answers a
      where a.user_id = u.id and a.is_flagged = false
    ) as dominant_style,
    (
      select count(*)::integer
      from public.answers a
      where a.user_id = u.id and a.is_flagged = false
        and a.style = (
          select mode() within group (order by a2.style)
          from public.answers a2
          where a2.user_id = u.id and a2.is_flagged = false
        )
    ) as dominant_style_count
  from public.users u
  join friend_ids f on f.id = u.id
  order by u.xp desc, u.username asc;
end;
$$;

revoke all on function public.get_friends_leaderboard(uuid) from public;
grant execute on function public.get_friends_leaderboard(uuid) to authenticated;

-- ============================================================
-- get_global_leaderboard: top p_limit players worldwide by total XP
-- (users.xp), same ranking/tie-break as get_friends_leaderboard
-- (xp desc, username asc) so the two views never disagree on ordering
-- for a player who happens to appear in both.
--
-- top_users computes the row_number()/limit FIRST, then dominant_style/
-- dominant_style_count are only computed for that bounded set (not every
-- user in the table) — same correlated-subquery shape as
-- get_friends_leaderboard, just kept cheap regardless of total user
-- count by only ever running it p_limit times.
--
-- Granted to authenticated only, same as get_friends_leaderboard —
-- app/leaderboard.tsx already gates the whole screen behind a signed-in
-- user, so there's no guest call site for this today.
-- ============================================================
create or replace function public.get_global_leaderboard(p_limit int default 100)
returns table (
  rank                 integer,
  user_id              uuid,
  username             text,
  avatar_url           text,
  level                integer,
  total_xp             integer,
  dominant_style       public.answer_style,
  dominant_style_count integer
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with top_users as (
    select u.id, u.username, u.avatar_url, u.level, u.xp,
           -- ::integer, not bigint (row_number()'s native type): a bare
           -- bigint column is serialized as a JSON STRING by PostgREST
           -- (precision-loss protection — bigint exceeds JS's safe
           -- integer range, integer doesn't), which would silently hand
           -- the client "42" instead of 42. Every other integer column
           -- in this file already relies on plain-number JSON output
           -- with no client-side coercion (total_xp, level,
           -- dominant_style_count) — casting here keeps rank consistent
           -- with that instead of pushing a Number(...) coercion onto
           -- every caller. Leaderboard ranks never approach int4's ~2.1
           -- billion ceiling.
           row_number() over (order by u.xp desc, u.username asc)::integer as rnk
    from public.users u
    order by u.xp desc, u.username asc
    limit p_limit
  )
  select
    tu.rnk,
    tu.id,
    tu.username,
    tu.avatar_url,
    tu.level,
    tu.xp,
    (
      select mode() within group (order by a.style)
      from public.answers a
      where a.user_id = tu.id and a.is_flagged = false
    ) as dominant_style,
    (
      select count(*)::integer
      from public.answers a
      where a.user_id = tu.id and a.is_flagged = false
        and a.style = (
          select mode() within group (order by a2.style)
          from public.answers a2
          where a2.user_id = tu.id and a2.is_flagged = false
        )
    ) as dominant_style_count
  from top_users tu
  order by tu.rnk;
$$;

revoke all on function public.get_global_leaderboard(int) from public;
grant execute on function public.get_global_leaderboard(int) to authenticated;

-- ============================================================
-- get_my_global_rank: the caller's own position in the SAME ordering as
-- get_global_leaderboard (xp desc, username asc), among ALL users, not
-- just the top p_limit — for app/leaderboard.tsx's "Dein Rang: #N" card
-- shown when the caller didn't appear in the top-100 list. Always
-- auth.uid(), never a caller-supplied id (no parameter to spoof at all,
-- simpler than get_friends_leaderboard's explicit p_user_id-must-equal-
-- auth.uid() check since there's nothing here to check against).
--
-- Sorts the entire users table every call — there's no materialized
-- rank column to read instead. Acceptable at this app's current scale;
-- would need revisiting (e.g. a periodically-refreshed rank column) if
-- the user base ever grows large enough for this to matter.
-- ============================================================
create or replace function public.get_my_global_rank()
returns table (rank integer, total_xp integer)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select ranked.rnk, ranked.xp
  from (
    -- ::integer — see get_global_leaderboard's comment on the same cast.
    select id, xp, row_number() over (order by xp desc, username asc)::integer as rnk
    from public.users
  ) ranked
  where ranked.id = auth.uid();
$$;

revoke all on function public.get_my_global_rank() from public;
grant execute on function public.get_my_global_rank() to authenticated;
