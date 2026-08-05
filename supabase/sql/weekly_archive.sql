-- weekly_archive.sql: "Letzte Woche" — lets a player browse the past 7
-- days' daily questions (yesterday back through 7 days ago, current day
-- always excluded — today's question belongs to the normal Heute flow,
-- not the archive) and catch up on any they missed. See app/(tabs)/
-- index.tsx's "LETZTE WOCHE" section, below the existing Community block.
--
-- Data-model note: this does NOT filter/sort on questions.daily_date or
-- is_daily. Both are mutable "current occupant" state, not history —
-- admin_set_daily_slot (supabase/sql/daily_confirm.sql, redefined again in
-- daily_fallback.sql) nulls a slot's old occupant's is_daily/daily_date the
-- moment the admin (or ensure_daily_questions' own auto-fallback) picks
-- that slot's NEXT question, which for a real deployment can happen the
-- very next day. Querying `daily_date between ... ` directly, as an
-- earlier draft of this function did, returns at most whatever 1-3 rows
-- currently sit in slots 1-3 with a past-dated stamp — i.e. almost always
-- nothing, because today's occupants (the only ones normally holding a
-- non-null daily_date at any moment) are excluded by `< current_date`.
--
-- The actual durable source is public.daily_question_log
-- (supabase/sql/daily_fallback.sql) — an append-only (question_id,
-- daily_date) log written by a trigger every time daily_date changes, so
-- it keeps every day's assignment even after the slot itself gets reused.
-- That table only exists from daily_fallback.sql's deploy date onward, so
-- the archive starts empty and fills in day by day over the following
-- p_days — there is no way to backfill days before that trigger existed.
--
-- daily_slot itself is equally not retained historically (also cleared on
-- reuse), and daily_question_log never carried one to begin with — it's
-- just (question_id, daily_date). ensure_daily_questions always fills
-- exactly 3 slots/day, so slot order is reconstructed with row_number()
-- over each day's 3 log rows, ordered by question_id for a stable (if
-- arbitrary) tie-break — there's no timestamp on the log row to order by
-- instead.
drop function if exists public.get_weekly_archive(int);

create or replace function public.get_weekly_archive(p_days int default 7)
returns table (
  question_id          uuid,
  text_de              text,
  text_ar              text,
  text_en              text,
  daily_date           date,
  daily_slot           smallint,
  answer_count         integer,
  comment_count        integer,
  top_answer_text      text,
  top_answer_username  text,
  top_answer_style     public.answer_style,
  top_answer_votes     integer,
  my_answer_id         uuid,
  my_answer_text       text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    q.id,
    q.text_de,
    q.text_ar,
    q.text_en,
    l.daily_date,
    (row_number() over (partition by l.daily_date order by l.question_id))::smallint as daily_slot,
    coalesce(ac.answer_count, 0)::int as answer_count,
    coalesce(cc.comment_count, 0)::int as comment_count,
    top.text,
    top.username,
    top.style,
    top.vote_count,
    mine.id,
    mine.text
  from public.daily_question_log l
  join public.questions q on q.id = l.question_id
  -- Party/Couple room answers never belong on a daily-question card — same
  -- room_id is null filter get_feed/getOwnHistory already apply (see
  -- git history: "Filter Party/Couple room answers out of profile history").
  left join lateral (
    select count(*) as answer_count
    from public.answers a
    where a.question_id = q.id and a.is_flagged = false and a.room_id is null
  ) ac on true
  -- Comments hang off answers, not questions directly (comments.sql), so
  -- this counts comments on every non-flagged, non-room answer to q —
  -- same reachability filter as ac/top above, joined one hop further.
  left join lateral (
    select count(*) as comment_count
    from public.comments c
    join public.answers a on a.id = c.answer_id
    where a.question_id = q.id
      and a.is_flagged = false
      and a.room_id is null
      and c.is_flagged = false
  ) cc on true
  left join lateral (
    select a.text, a.style, a.vote_count, u.username
    from public.answers a
    left join public.users u on u.id = a.user_id
    where a.question_id = q.id and a.is_flagged = false and a.room_id is null
    order by a.vote_count desc, a.created_at asc
    limit 1
  ) top on true
  left join lateral (
    select a.id, a.text
    from public.answers a
    where a.question_id = q.id
      and a.user_id = auth.uid()
      and a.is_flagged = false
      and a.room_id is null
    order by a.created_at desc
    limit 1
  ) mine on true
  where l.daily_date >= current_date - p_days
    and l.daily_date < current_date
  order by l.daily_date desc, daily_slot asc;
$$;

revoke all on function public.get_weekly_archive(int) from public;
grant execute on function public.get_weekly_archive(int) to authenticated;
grant execute on function public.get_weekly_archive(int) to anon;

-- Catch-up XP: re-create award_xp_event (supabase/sql/security_fix_xp_votes.sql)
-- with one added case rather than a parallel function, so every XP-earning
-- action keeps going through the same single, auth.uid()-pinned entry
-- point that file's own header explains the reasoning for. 'archive_answer'
-- awards half of a same-day 'answer' (10) — full credit would make
-- catching up strictly equal to answering on time, which blunts the whole
-- point of the daily streak/urgency loop this app is built around; some
-- credit still beats none for a player closing out a missed day.
create or replace function public.award_xp_event(event_type text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  p_xp integer;
  current_xp integer;
  new_xp integer;
  new_level integer;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  p_xp := case event_type
    when 'answer' then 10
    when 'vote' then 25
    when 'win' then 100
    when 'archive_answer' then 5
    else null
  end;

  if p_xp is null then
    raise exception 'Unknown XP event type: %', event_type;
  end if;

  select xp into current_xp from public.users where id = p_user_id;
  if current_xp is null then
    raise exception 'User not found';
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
    updated_at = now()
  where id = p_user_id;
end;
$$;

revoke all on function public.award_xp_event(text) from public;
grant execute on function public.award_xp_event(text) to authenticated;
