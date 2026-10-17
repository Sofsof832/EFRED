-- daily_answer_publication_rollback.sql — undoes daily_answer_publication.sql.
-- DRAFT — run only if that migration has to be reverted.
--
-- Deletes NO answers and changes no answer content. Removes the uniqueness
-- index, the trigger and its function, and restores get_weekly_archive to
-- its previous definition (question_attribution_display.sql: "my answer"
-- matched any answer to the question, not the archived publication).
--
-- answers.daily_date is KEPT by default: it only holds derived publication
-- days (re-derivable at any time) and dropping it would also drop the
-- backfill result. Uncomment the last statement to remove the column too.
-- After this rollback the current app still works: it sends daily_date and
-- the column still exists; with the column dropped, lib/supabase.ts falls
-- back to inserting/reading without it (isMissingDailyDateColumnError).
-- Idempotent.

drop index if exists public.idx_answers_one_per_user_per_daily_publication;
drop trigger if exists set_answer_daily_date on public.answers;
drop function if exists public.set_answer_daily_date();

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
  my_answer_text       text,
  submitted_by_user_id uuid,
  show_author          boolean,
  submitter_username   text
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
    mine.text,
    q.submitted_by_user_id,
    q.show_author,
    su.username as submitter_username
  from public.daily_question_log l
  join public.questions q on q.id = l.question_id
  left join public.users su on su.id = q.submitted_by_user_id
  left join lateral (
    select count(*) as answer_count
    from public.answers a
    where a.question_id = q.id and a.is_flagged = false and a.room_id is null
  ) ac on true
  left join lateral (
    select count(*) as comment_count
    from public.answers a
    join public.comments c on c.answer_id = a.id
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

-- Optional — also remove the column (the derived publication days are lost,
-- answers themselves are untouched):
-- alter table public.answers drop column if exists daily_date;
