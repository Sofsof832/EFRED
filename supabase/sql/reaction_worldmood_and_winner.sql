-- Phase 2 (UI cleanup) follow-on: two small pieces of new backend needed
-- once the daily flow's voting phase is gone and companions/world-mood
-- already run on received reactions (reaction_companion_migration.sql).
--
-- 1. get_today_reaction_stats() — WorldEmotionBar's new data source.
--    Previously it read daily_stats (self-selected style, populated by
--    on_answer_inserted_update_daily_stats), which has been frozen at
--    all-zero per-style growth since new answers save style = null
--    (reaction_companion_migration.sql's whole point). This mirrors
--    daily_stats' exact shape (four style counts + a total) so the
--    client's existing percentage math and null-hides-the-bar convention
--    both keep working unchanged — only the source query changes.
--
-- 2. claim_reaction_win() — with voting removed, nothing ever sets
--    votes/vote_count again for daily answers, so the results screen's
--    "winner" card, near-miss badge, and the +100 XP win/combo-streak
--    bonus (previously all inside handleVote, fired the instant a vote
--    was cast) have no trigger left. Per product decision: reactions
--    become the new winner signal, checked whenever the player views
--    results for a question they've answered (client re-checks on every
--    results load/revisit) instead of on a discrete vote tap. This is
--    necessarily asynchronous — an answer can only "win" once it
--    out-reacts the others, which takes time to happen — so there is no
--    equivalent "you just lost" moment to reset win_streak on anymore.
--    win_streak now only ever increments (via award_xp_event's existing
--    'win' branch); Phase 2 does not add a new reset trigger for it. If a
--    decaying/resettable streak is wanted later, that's a separate,
--    explicit follow-up — not implied by "reactions become the winner
--    signal."
--
--    Idempotency reuses answers.is_winner (database/schema.sql:134)
--    rather than adding a new column — it already exists and already
--    means exactly "this answer won its round." It's currently only ever
--    set by the room-actions Edge Function, exclusively on room-scoped
--    rows (Party/Couple/Whosaidit) — daily/Heute answers have room_id
--    null and room-actions never touches them, so there is zero overlap
--    with this new write path. Bonus: profile.tsx / player/[id].tsx
--    already render a 🏆 off entry.is_winner in answer history, so a
--    daily answer that wins by reactions picks up the same trophy for
--    free.
--
-- Run this in the Supabase dashboard's SQL editor — see
-- supabase/sql/users_public_read_policy.sql for why (no migration runner
-- wired up). Idempotent: safe to re-run in full.

-- ============================================================
-- 1. get_today_reaction_stats
-- ============================================================
create or replace function public.get_today_reaction_stats()
returns table (
  funny_count     bigint,
  honest_count    bigint,
  brave_count     bigint,
  empathy_count   bigint,
  total_reactions bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    count(*) filter (where r.emoji = '😂') as funny_count,
    count(*) filter (where r.emoji = '💯') as honest_count,
    count(*) filter (where r.emoji = '🔥') as brave_count,
    count(*) filter (where r.emoji = '🤝') as empathy_count,
    count(*) as total_reactions
  from public.reactions r
  join public.answers a on a.id = r.answer_id
  where a.created_at::date = current_date
    and a.is_flagged = false;
$$;

revoke all on function public.get_today_reaction_stats() from public;
grant execute on function public.get_today_reaction_stats() to authenticated;
grant execute on function public.get_today_reaction_stats() to anon;

-- ============================================================
-- 2. claim_reaction_win
-- ============================================================
create or replace function public.claim_reaction_win(p_answer_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id           uuid := auth.uid();
  v_question_id       uuid;
  v_author_id         uuid;
  v_already_awarded   boolean;
  v_own_reactions     bigint;
  v_created_at        timestamptz;
  v_beats_everyone     boolean;
begin
  if v_user_id is null then
    raise exception 'Not authenticated';
  end if;

  select a.question_id, a.user_id, a.is_winner, a.created_at
  into v_question_id, v_author_id, v_already_awarded, v_created_at
  from public.answers a
  where a.id = p_answer_id and a.is_flagged = false;

  -- Only the answer's own author can claim its win XP — mirrors
  -- toggle_reaction's "no self-reaction" boundary in spirit (an action
  -- tied to one specific answer, gated on who owns it), just inverted:
  -- there, the author is EXCLUDED; here, only the author may call this.
  if v_question_id is null or v_author_id is null or v_author_id != v_user_id then
    return false;
  end if;

  if v_already_awarded then
    return false;
  end if;

  select count(*) into v_own_reactions
  from public.reactions r
  where r.answer_id = p_answer_id;

  -- A lone answer never "wins" — same as the old vote-based flow, where a
  -- first answerer with nothing to compare against never entered a real
  -- voting round and so never earned or lost win XP either. Requires at
  -- least one other real (non-flagged) answer to this same question, and
  -- this answer's reaction count must strictly exceed every one of
  -- theirs — ties broken by earliest created_at, so of several
  -- equally-reacted answers only the first one posted can ever claim it.
  select not exists (
    select 1
    from public.answers other
    left join public.reactions r2 on r2.answer_id = other.id
    where other.question_id = v_question_id
      and other.id != p_answer_id
      and other.is_flagged = false
    group by other.id, other.created_at
    having count(r2.id) > v_own_reactions
        or (count(r2.id) = v_own_reactions and other.created_at < v_created_at)
  ) and exists (
    select 1 from public.answers other
    where other.question_id = v_question_id
      and other.id != p_answer_id
      and other.is_flagged = false
  )
  into v_beats_everyone;

  if not v_beats_everyone then
    return false;
  end if;

  update public.answers set is_winner = true where id = p_answer_id;
  perform public.award_xp_event('win', p_answer_id);
  return true;
end;
$$;

revoke all on function public.claim_reaction_win(uuid) from public;
grant execute on function public.claim_reaction_win(uuid) to authenticated;
