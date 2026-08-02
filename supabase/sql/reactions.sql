-- Emoji reactions on answers — moderation-safe (a fixed 5-emoji set, no
-- free text ever stored) quick reactions, plus "Antwort des Tages": the
-- most-voted answer from yesterday's daily questions, featured today.
--
-- Run this in the Supabase dashboard's SQL editor — see
-- supabase/sql/users_public_read_policy.sql for why (no migration runner
-- wired up).

-- ============================================================
-- reactions table
-- ============================================================
create table if not exists public.reactions (
  id         uuid primary key default uuid_generate_v4(),
  answer_id  uuid not null references public.answers(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  -- Defense in depth, not just a client-side restriction: even a buggy or
  -- malicious client can never get an arbitrary string into this column.
  check (emoji in ('😂', '🔥', '💯', '🥺', '👏'))
);

create index if not exists idx_reactions_answer on public.reactions(answer_id);
create index if not exists idx_reactions_user   on public.reactions(user_id);

-- One reaction per user per answer, not one per (answer, user, emoji) —
-- this used to be unique(answer_id, user_id, emoji), which let a user
-- stack multiple different emoji reactions on the same answer instead of
-- switching between them. If this file already ran under the old
-- constraint, some users may already have more than one reaction row per
-- answer — dedupe first (keep each user's most recently created reaction
-- per answer, drop the rest) so the new constraint can be added without a
-- conflict. Both statements below are no-ops on a fresh install (nothing
-- to dedupe, no old constraint to drop).
delete from public.reactions
where id not in (
  select distinct on (answer_id, user_id) id
  from public.reactions
  order by answer_id, user_id, created_at desc, id desc
);

alter table public.reactions drop constraint if exists reactions_answer_id_user_id_emoji_key;
alter table public.reactions drop constraint if exists reactions_answer_id_user_id_key;
alter table public.reactions add constraint reactions_answer_id_user_id_key unique (answer_id, user_id);

alter table public.reactions enable row level security;

-- Counts (and who-reacted-what) are public, same as votes/answers.
drop policy if exists "reactions_select_all" on public.reactions;
create policy "reactions_select_all" on public.reactions
  for select using (true);

-- A user can only create a reaction row as themselves.
drop policy if exists "reactions_insert_own" on public.reactions;
create policy "reactions_insert_own" on public.reactions
  for insert with check (auth.uid() = user_id);

-- A user can only remove their own reaction (used by toggle_reaction
-- below, not called directly by the client, but kept consistent with the
-- rest of this schema's "RLS holds even if security definer weren't
-- there" discipline).
drop policy if exists "reactions_delete_own" on public.reactions;
create policy "reactions_delete_own" on public.reactions
  for delete using (auth.uid() = user_id);

-- A user can only change their own reaction's emoji (the "switch" case in
-- toggle_reaction below). Same "kept consistent even though security
-- definer bypasses it" reasoning as the delete policy above.
drop policy if exists "reactions_update_own" on public.reactions;
create policy "reactions_update_own" on public.reactions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- toggle_reaction: one reaction per user per answer.
--   - No existing reaction on this answer -> add p_emoji.
--   - Existing reaction IS p_emoji -> remove it (toggle off).
--   - Existing reaction is a DIFFERENT emoji -> replace it with p_emoji
--     (switch, not stack) — this is the behavior change from the
--     original version, which kept a separate row per emoji.
-- Guests (no session) are rejected — reactions.user_id is not null and
-- there's no guest identity to attach one to, same reasoning as
-- follows/push_tokens. Returns true if the caller now has a reaction
-- (added or switched), false if they just removed it.
-- ============================================================
create or replace function public.toggle_reaction(p_answer_id uuid, p_emoji text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  existing_emoji text;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_emoji not in ('😂', '🔥', '💯', '🥺', '👏') then
    raise exception 'Invalid emoji: %', p_emoji;
  end if;

  select emoji into existing_emoji
  from public.reactions
  where answer_id = p_answer_id and user_id = p_user_id;

  if existing_emoji is null then
    -- Defense in depth — the client already hides the reaction bar
    -- entirely on your own answer (ReactionBar's `isOwn` prop), this is
    -- the server-side backstop a buggy or malicious client can't route
    -- around. Only guards adding/switching (below), never plain removal
    -- — a stray self-reaction from before this check existed must still
    -- be clearable.
    if exists (select 1 from public.answers where id = p_answer_id and user_id = p_user_id) then
      raise exception 'Cannot react to your own answer';
    end if;
    insert into public.reactions (answer_id, user_id, emoji) values (p_answer_id, p_user_id, p_emoji);
    return true;
  elsif existing_emoji = p_emoji then
    delete from public.reactions where answer_id = p_answer_id and user_id = p_user_id;
    return false;
  else
    if exists (select 1 from public.answers where id = p_answer_id and user_id = p_user_id) then
      raise exception 'Cannot react to your own answer';
    end if;
    update public.reactions set emoji = p_emoji
    where answer_id = p_answer_id and user_id = p_user_id;
    return true;
  end if;
end;
$$;

revoke all on function public.toggle_reaction(uuid, text) from public;
grant execute on function public.toggle_reaction(uuid, text) to authenticated;

-- ============================================================
-- get_answer_reactions: one row per emoji that has at least one
-- reaction on this answer (not all 5 — the client merges this against
-- its own fixed emoji list and treats anything missing as count 0,
-- reacted_by_me false). Callable by anon too (guests can see counts,
-- same as they can see votes, just can't react — see toggle_reaction's
-- auth check above).
-- ============================================================
create or replace function public.get_answer_reactions(p_answer_id uuid)
returns table (emoji text, count bigint, reacted_by_me boolean)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    r.emoji,
    count(*) as count,
    bool_or(r.user_id = auth.uid()) as reacted_by_me
  from public.reactions r
  where r.answer_id = p_answer_id
  group by r.emoji;
$$;

revoke all on function public.get_answer_reactions(uuid) from public;
grant execute on function public.get_answer_reactions(uuid) to authenticated;
grant execute on function public.get_answer_reactions(uuid) to anon;

-- ============================================================
-- get_answer_of_the_day: the single most-voted answer among ALL of
-- yesterday's 3 admin-picked daily questions (supabase/sql/daily_slots.sql
-- — is_daily=true, daily_date=yesterday, any daily_slot). Ties broken by
-- earliest submission. Null username/avatar_url means a guest answer
-- (answers.user_id is nullable) — the client falls back to a generic
-- label, same as party.tsx already does for guest winners.
-- ============================================================
-- Re-running with a changed column list (user_id inserted here, added so
-- the client can tell its own featured answer apart and hide the
-- reaction bar on it — see components/ReactionBar.tsx's `isOwn` prop)
-- requires a drop first: CREATE OR REPLACE FUNCTION cannot change a
-- RETURNS TABLE column list in place.
drop function if exists public.get_answer_of_the_day();
create or replace function public.get_answer_of_the_day()
returns table (
  answer_id        uuid,
  answer_text      text,
  style            public.answer_style,
  vote_count       integer,
  user_id          uuid,
  username         text,
  avatar_url       text,
  question_text_de text,
  question_text_ar text,
  question_text_en text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    a.id,
    a.text,
    a.style,
    a.vote_count,
    a.user_id,
    u.username,
    u.avatar_url,
    q.text_de,
    q.text_ar,
    q.text_en
  from public.answers a
  join public.questions q on q.id = a.question_id
  left join public.users u on u.id = a.user_id
  where q.is_daily = true
    and q.daily_date = current_date - 1
    and a.is_flagged = false
    -- Skip entirely (return no rows) rather than feature an arbitrary
    -- zero-vote answer on a quiet day — nothing to "aspire to" there.
    and a.vote_count > 0
  order by a.vote_count desc, a.created_at asc
  limit 1;
$$;

revoke all on function public.get_answer_of_the_day() from public;
grant execute on function public.get_answer_of_the_day() to authenticated;
grant execute on function public.get_answer_of_the_day() to anon;
