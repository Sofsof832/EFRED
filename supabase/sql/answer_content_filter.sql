-- answer_content_filter.sql
--
-- App Store readiness (2026-10-04) — P0, Guideline 1.2: ordinary answers
-- (Daily + every Party/room mode) were published without any filter.
-- The client fired a request at the moderate-answer edge function, which
-- was never deployed (and has no ANTHROPIC key): live, 0 of 477 answers
-- were ever moderated.
--
-- FIX: the SAME server-side word filter comments and Profile Questions
-- already use — public.check_comment_text(text) over public.banned_words
-- (comments.sql; post_comment / publish_profile_question /
-- submit_profile_question_answer call it) — now also enforced on every
-- answers INSERT, as a trigger. A trigger rather than a check inside each
-- insert path: answers are inserted directly by the client (answers.submit,
-- RLS answers_insert_own) AND by RPCs, and several of those RPCs have been
-- redefined across SQL files over time — a trigger can't be dropped by a
-- later redefinition.
--
-- No third-party processing: no Anthropic, nothing leaves the database.
-- The client no longer calls moderate-answer at all (lib/supabase.ts).
--
-- Error contract: raises 'Answer contains disallowed language' — the app
-- maps "disallowed language" to its localized message (lib/ugcErrors.ts),
-- same wording family comments already use.
--
-- Checked before writing this (live, read-only): no existing answer
-- matches the current banned_words list, and the "(no answer)" fallbacks
-- ('(keine Antwort)', '(no answer)', '(لا إجابة)') pass the filter.
--
-- Run in the Supabase SQL editor. Idempotent.

begin;

create or replace function public.enforce_answer_content_filter()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.text is not null and public.check_comment_text(new.text) then
    raise exception 'Answer contains disallowed language';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_answer_content_filter() from public, anon, authenticated;

drop trigger if exists enforce_answer_content_filter on public.answers;
create trigger enforce_answer_content_filter
  before insert or update of text on public.answers
  for each row execute procedure public.enforce_answer_content_filter();

-- Pre-check for the Daily flow: Heute commits XP/streak/history locally
-- BEFORE its fire-and-forget insert, so a trigger rejection alone would
-- leave the local state claiming an answer that never saved. The app asks
-- this first; the trigger above stays the actual enforcement (a client
-- that skips the pre-check is still rejected).
create or replace function public.is_answer_text_allowed(p_text text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select not public.check_comment_text(coalesce(p_text, ''));
$$;

revoke all on function public.is_answer_text_allowed(text) from public, anon;
grant execute on function public.is_answer_text_allowed(text) to authenticated;

commit;
