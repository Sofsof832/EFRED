-- question_attribution_display.sql
-- Adds community-submission attribution to the three RPCs whose explicit
-- `returns table` column lists don't already carry it (see the report in
-- the conversation this shipped from: get_random_question returns `setof
-- public.questions` and already carries every column including
-- submitted_by_user_id/show_author for free; questions.getById and
-- questions.getDaily in lib/supabase.ts already join `submitter:
-- submitted_by_user_id(username)`; neither needs a schema/RPC change).
--
-- No new columns anywhere in this file — reuses questions.submitted_by_user_id
-- / questions.show_author exactly as they already exist (question_submissions.sql).
-- Username is resolved via a `left join public.users` in every function
-- below, never denormalized onto the returned row — a renamed account is
-- never stale here, same convention questions.getById/getDaily already use.
--
-- Every added column is fully alias-qualified (q./su./a./u./qs.) — no bare
-- column reference relies on Postgres's own ambiguity resolution, matching
-- the existing style in each of these files.
--
-- Return-type changes: each function below already has an explicit `drop
-- function if exists <name>(<exact args>)` immediately before its
-- `create or replace`, matching the exact signature it's redefining —
-- `create or replace` alone cannot change a function's return column list.

-- ============================================================
-- 1. get_weekly_archive — app/(tabs)/index.tsx's WeeklyArchive.tsx.
--    Adds the submitter fields to each archived day's question.
-- ============================================================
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

-- ============================================================
-- 2. get_answer_of_the_day — app/(tabs)/index.tsx's "Antwort des Tages"
--    card. Prefixed question_submitted_by_user_id / question_show_author /
--    question_submitter_username, not bare names — this row already has
--    its own user_id/username for the ANSWER's author, and the question's
--    submitter is a different person entirely; an unprefixed column here
--    would shadow the answer-author columns instead of adding beside them.
-- ============================================================
drop function if exists public.get_answer_of_the_day();

create or replace function public.get_answer_of_the_day()
returns table (
  answer_id                     uuid,
  answer_text                   text,
  style                         public.answer_style,
  vote_count                    integer,
  user_id                       uuid,
  username                      text,
  avatar_url                    text,
  question_text_de              text,
  question_text_ar              text,
  question_text_en              text,
  question_submitted_by_user_id uuid,
  question_show_author          boolean,
  question_submitter_username   text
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
    q.text_en,
    q.submitted_by_user_id,
    q.show_author,
    su.username
  from public.answers a
  join public.questions q on q.id = a.question_id
  left join public.users u on u.id = a.user_id
  left join public.users su on su.id = q.submitted_by_user_id
  where q.is_daily = true
    and q.daily_date = current_date - 1
    and a.is_flagged = false
    and a.vote_count > 0
  order by a.vote_count desc, a.created_at asc
  limit 1;
$$;

revoke all on function public.get_answer_of_the_day() from public;
grant execute on function public.get_answer_of_the_day() to authenticated;
grant execute on function public.get_answer_of_the_day() to anon;

-- ============================================================
-- 3. get_my_question — impostor mode's per-player variant question
--    (app/(tabs)/play/impostor.tsx). qs.id/text_de/text_ar/text_en are
--    public.questions columns, same table community submissions land in —
--    an impostor round's question CAN be a community one, this was simply
--    never carried through before.
-- ============================================================
drop function if exists public.get_my_question(uuid, integer);

create or replace function public.get_my_question(p_room_id uuid, p_round_number integer)
returns table (
  question_id          uuid,
  text_de              text,
  text_ar              text,
  text_en              text,
  submitted_by_user_id uuid,
  show_author          boolean,
  submitter_username   text
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_caller uuid := auth.uid();
  v_is_participant boolean;
  v_impostor_user_id uuid;
  v_pair_id uuid;
  v_question_a_id uuid;
  v_question_b_id uuid;
  v_assigned_id uuid;
begin
  if v_caller is null then
    raise exception 'Not authenticated';
  end if;

  select exists (
    select 1 from public.room_participants rp
    where rp.room_id = p_room_id and rp.user_id = v_caller
  ) into v_is_participant;
  if not v_is_participant then
    raise exception 'Not a participant of this room';
  end if;

  select ir.impostor_user_id, ir.pair_id into v_impostor_user_id, v_pair_id
  from public.impostor_rounds ir
  where ir.room_id = p_room_id and ir.round_number = p_round_number;

  if v_pair_id is null then
    raise exception 'Round not ready yet';
  end if;

  select qp.question_a_id, qp.question_b_id into v_question_a_id, v_question_b_id
  from public.question_pairs qp
  where qp.id = v_pair_id;

  v_assigned_id := case when v_caller = v_impostor_user_id then v_question_b_id else v_question_a_id end;

  return query
  select qs.id, qs.text_de, qs.text_ar, qs.text_en, qs.submitted_by_user_id, qs.show_author, su.username
  from public.questions qs
  left join public.users su on su.id = qs.submitted_by_user_id
  where qs.id = v_assigned_id;
end;
$$;

revoke all on function public.get_my_question(uuid, integer) from public;
grant execute on function public.get_my_question(uuid, integer) to authenticated;

-- Deployment: run this file, then regenerate lib/database.types.ts if you
-- want compiler-checked return shapes for these three (the lib/supabase.ts
-- wrappers below cast the added fields manually either way, same pattern
-- questions.getDaily already uses for question_type).
