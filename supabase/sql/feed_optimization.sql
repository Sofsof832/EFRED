-- Scaling fix for the two heaviest social queries:
--
-- 1) social.getFeed() (lib/supabase.ts) previously did two round trips —
--    fetch follows.following_id for the user, then a second query for
--    answers where user_id is in that list — because postgrest-js's client
--    query builder has no way to express a correlated subquery in one
--    request. get_feed() below does it as a single SQL statement server-side.
--
-- 2) answers.getStyleCounts() previously fetched every one of a user's
--    answer rows (just the `style` column, but still one row per answer)
--    and counted them client-side for the style-identity bar on
--    app/player/[id].tsx. For an active player with hundreds of answers,
--    that's hundreds of rows shipped over the wire to compute four numbers.
--    get_style_counts() below does the aggregation in Postgres and returns
--    only the (style, count) pairs.
--
-- Both are SECURITY DEFINER so they bypass RLS the same way get_random_question
-- (random_question_rpc.sql) does — safe here because every table involved
-- (answers, questions, users, follows) already has a public "select using
-- (true)" policy (see feed_fix.sql / follows_table.sql), so these functions
-- expose nothing a client couldn't already reconstruct via direct reads;
-- they just do it in one server-side round trip instead of many.
--
-- Run this in the Supabase dashboard's SQL editor.
--
-- NOTE: get_feed() below is superseded by the redefinition in
-- supabase/sql/comments.sql (section 7) — that one additionally excludes
-- blocked users' answers and (as of 2026-08) Party/Couple room answers
-- (a.room_id is null). This copy is kept runnable for a fresh install
-- (comments.sql depends on it existing first) but is NOT where the live
-- function's actual behavior comes from once comments.sql has also run.
-- Edit comments.sql's copy, not this one.

create or replace function get_feed(p_user_id uuid, p_limit int default 20)
returns table (
  id                uuid,
  text              text,
  style             public.answer_style,
  vote_count        integer,
  is_winner         boolean,
  created_at        timestamptz,
  user_id           uuid,
  question_text_de  text,
  question_text_ar  text,
  username          text,
  avatar_url        text,
  level             integer
)
language sql
security definer
as $$
  select
    a.id,
    a.text,
    a.style,
    a.vote_count,
    a.is_winner,
    a.created_at,
    a.user_id,
    q.text_de as question_text_de,
    q.text_ar as question_text_ar,
    u.username,
    u.avatar_url,
    u.level
  from public.answers a
  join public.questions q on q.id = a.question_id
  join public.users u on u.id = a.user_id
  where a.user_id in (
    select following_id from public.follows where follower_id = p_user_id
  )
  and a.is_flagged = false
  order by a.created_at desc
  limit p_limit;
$$;

create or replace function get_style_counts(p_user_id uuid)
returns table (style public.answer_style, count bigint)
language sql
security definer
as $$
  select style, count(*)
  from public.answers
  where user_id = p_user_id
    and is_flagged = false
  group by style;
$$;
