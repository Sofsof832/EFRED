-- Feature #4 — "Kommentar des Tages" ("Highlight" section on Heute).
--
-- Comments have no reactions/likes of their own anywhere in this schema
-- (public.reactions only ever has answer_id, never comment_id — confirmed
-- against both this file's own tables and the live-DB-generated
-- lib/database.types.ts before writing this). "Best comment" is therefore
-- redefined, not computed as originally asked: the most recent non-flagged
-- comment on the SAME answer get_answer_of_the_day (reactions.sql) already
-- features as "Antwort des Tages" — reusing data that already exists
-- instead of inventing a comment-reactions system for one card.
--
-- Depends on public.comments (comments.sql) and public.answers/questions
-- already existing. Run this in the Supabase dashboard's SQL editor —
-- idempotent, safe to re-run.

create or replace function public.get_featured_comment_today()
returns table (
  comment_text         text,
  commenter_username   text,
  commenter_avatar_url text,
  question_text_de     text,
  question_text_ar     text,
  question_text_en     text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with top_answer as (
    -- Identical selection to get_answer_of_the_day (reactions.sql) so this
    -- always comments on the exact same answer that card shows, never a
    -- second, independently-computed "top answer" that could disagree with
    -- it — the same "yesterday's daily questions, featured today" window,
    -- same tie-break (highest vote_count, earliest submitted).
    select a.id
    from public.answers a
    join public.questions q on q.id = a.question_id
    where q.is_daily = true
      and q.daily_date = current_date - 1
      and a.is_flagged = false
      and a.vote_count > 0
    order by a.vote_count desc, a.created_at asc
    limit 1
  )
  select
    c.text,
    u.username,
    u.avatar_url,
    q.text_de,
    q.text_ar,
    q.text_en
  from public.comments c
  join top_answer ta on ta.id = c.answer_id
  join public.answers a on a.id = ta.id
  join public.questions q on q.id = a.question_id
  left join public.users u on u.id = c.user_id
  where c.is_flagged = false
  order by c.created_at desc
  limit 1;
$$;

-- No top answer, or no comments on it -> zero rows, same "null means don't
-- show the card" contract get_answer_of_the_day already uses. Guests can
-- read this (comments/answers are both publicly readable already), same
-- grant shape as get_answer_of_the_day.
revoke all on function public.get_featured_comment_today() from public;
grant execute on function public.get_featured_comment_today() to authenticated;
grant execute on function public.get_featured_comment_today() to anon;
