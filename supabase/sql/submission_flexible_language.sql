-- submission_flexible_language.sql
-- Two relaxations to the community question submission flow
-- (question_submissions.sql): the submitter picks WHICH of DE/AR/EN is
-- their main (required) language instead of German always being
-- mandatory, and the "why is this a good question" reason becomes fully
-- optional. Run this after question_submissions.sql.
--
-- Deploy: run this file, then redeploy nothing else — submit_question and
-- admin_approve_submission are called directly via supabase.rpc(), no
-- Edge Function involved.

-- 1) text_de and reason were the only NOT NULL text columns on
-- question_submissions — text_ar/text_en were already nullable. A
-- submission whose main language is Arabic or English now legitimately
-- has a null text_de, and every submission may have a null reason.
alter table public.question_submissions alter column text_de drop not null;
alter table public.question_submissions alter column reason drop not null;

-- 2) submit_question: same signature (so `create or replace` actually
-- replaces this rather than adding a second overload — see
-- get_random_question_overload_fix.sql for why that distinction matters).
-- Validation changes from "text_de is required" to "at least one of the
-- three texts is required" (the client only shows one as mandatory — see
-- app/submit-question.tsx's mainLang — but a hand-crafted RPC call could
-- still send all three blank without this), and the reason check is
-- dropped entirely. All three texts now go through the same
-- nullif(btrim(coalesce(...)), '') normalization text_ar/text_en already
-- used, so "" and null both collapse to a real null.
create or replace function public.submit_question(
  p_text_de     text,
  p_text_ar     text,
  p_text_en     text,
  p_category    text,
  p_reason      text,
  p_show_author boolean
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  pending_count integer;
  new_id uuid;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if btrim(coalesce(p_text_de, '')) = '' and btrim(coalesce(p_text_ar, '')) = '' and btrim(coalesce(p_text_en, '')) = '' then
    raise exception 'At least one language''s question text is required';
  end if;
  if p_category is null or btrim(p_category) = '' then
    raise exception 'Category is required';
  end if;

  select count(*) into pending_count
  from public.question_submissions
  where user_id = caller_id and status = 'pending';

  if pending_count >= 3 then
    raise exception 'You already have 3 pending submissions — wait for one to be reviewed first';
  end if;

  insert into public.question_submissions
    (user_id, text_de, text_ar, text_en, category, reason, show_author)
  values
    (
      caller_id,
      nullif(btrim(coalesce(p_text_de, '')), ''),
      nullif(btrim(coalesce(p_text_ar, '')), ''),
      nullif(btrim(coalesce(p_text_en, '')), ''),
      p_category,
      nullif(btrim(coalesce(p_reason, '')), ''),
      p_show_author
    )
  returning id into new_id;

  return new_id;
end;
$$;

revoke all on function public.submit_question(text, text, text, text, text, boolean) from public;
grant execute on function public.submit_question(text, text, text, text, text, boolean) to authenticated;

-- 3) admin_approve_submission: public.questions.text_de and .text_ar are
-- both NOT NULL (every other read path in the app assumes they exist — see
-- question_submissions.sql's own comment on this). The old version
-- hardcoded sub.text_de for questions.text_de and coalesce(sub.text_ar,
-- sub.text_de) for questions.text_ar, both of which assumed text_de was
-- always present. Now that any of the three can be the only one filled
-- in, both columns need a full fallback chain through whichever of the
-- three actually has text — submit_question's own check guarantees at
-- least one does.
create or replace function public.admin_approve_submission(submission_id uuid, p_show_author boolean)
returns table (
  id         uuid,
  text_de    text,
  text_ar    text,
  text_en    text,
  category   text,
  tier       public.question_tier,
  is_active  boolean
)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  sub public.question_submissions%rowtype;
  new_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  select * into sub from public.question_submissions s where s.id = submission_id and s.status = 'pending';
  if sub is null then
    raise exception 'Submission not found or already resolved';
  end if;

  insert into public.questions
    (text_de, text_ar, text_en, category, ai_generated, is_active, submitted_by_user_id, show_author)
  values
    (
      coalesce(sub.text_de, sub.text_ar, sub.text_en),
      coalesce(sub.text_ar, sub.text_de, sub.text_en),
      sub.text_en,
      'community', false, true, sub.user_id, p_show_author
    )
  returning questions.id into new_id;

  update public.question_submissions set status = 'approved' where question_submissions.id = submission_id;

  return query
  select q.id, q.text_de, q.text_ar, q.text_en, q.category, q.tier, q.is_active
  from public.questions q where q.id = new_id;
end;
$$;

revoke all on function public.admin_approve_submission(uuid, boolean) from public;
grant execute on function public.admin_approve_submission(uuid, boolean) to authenticated;
