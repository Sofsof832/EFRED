-- WorldMood/Weltgefühl bar fix: daily_stats has never been updated.
--
-- Root cause: schema.sql's on_answer_created trigger only ever touched
-- public.users (streak_days/total_answers) — it never wrote to
-- daily_stats. record_answer_stats_rpc.sql then dropped that trigger
-- entirely (replacing the users-table half with the record_answer_stats
-- RPC) without adding anything to cover daily_stats, so daily_stats has
-- been dead ever since the table was created: stats.getToday()
-- (lib/supabase.ts) always reads a row that nothing ever wrote.
--
-- Two write paths, mirroring the users-table split in
-- record_answer_stats_rpc.sql:
--   1. A trigger on public.answers, for rounds that insert a real answers
--      row (party rooms via room-actions, and Home's syncAnswerToBackend).
--   2. record_answer_with_style(p_style), an RPC the client calls
--      directly, for rounds that never reach the answers table.
-- Both funnel into the same upsert-by-date logic so they can't drift.

-- ============================================================
-- Shared upsert logic
-- ============================================================

create or replace function public.update_daily_stats(p_style text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.daily_stats (date, total_answers, funny_count, honest_count, brave_count, empathy_count)
  values (
    current_date,
    1,
    case when p_style = 'funny' then 1 else 0 end,
    case when p_style = 'honest' then 1 else 0 end,
    case when p_style = 'brave' then 1 else 0 end,
    case when p_style = 'empathy' then 1 else 0 end
  )
  on conflict (date) do update set
    total_answers = public.daily_stats.total_answers + 1,
    funny_count   = public.daily_stats.funny_count   + case when p_style = 'funny'   then 1 else 0 end,
    honest_count  = public.daily_stats.honest_count  + case when p_style = 'honest'  then 1 else 0 end,
    brave_count   = public.daily_stats.brave_count   + case when p_style = 'brave'   then 1 else 0 end,
    empathy_count = public.daily_stats.empathy_count + case when p_style = 'empathy' then 1 else 0 end;
end;
$$;

-- ============================================================
-- Path 1: trigger for answers that do land in public.answers
-- ============================================================

create or replace function public.on_answer_inserted_update_daily_stats()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  -- Profile Daily Question (profile_daily_question.sql): a
  -- profile-question answer also has room_id null (this trigger has no
  -- room_id filter at all) but must not count toward World Pulse/daily
  -- stats — those are specifically about the global Daily Question.
  if new.is_profile_question then
    return new;
  end if;
  perform public.update_daily_stats(new.style::text);
  return new;
end;
$$;

drop trigger if exists on_answer_inserted on public.answers;

create trigger on_answer_inserted
  after insert on public.answers
  for each row execute procedure public.on_answer_inserted_update_daily_stats();

-- ============================================================
-- Path 2: direct RPC for answers that never reach public.answers
-- (local/bonus rounds) — same upsert logic, called by the client.
-- ============================================================

create or replace function public.record_answer_with_style(p_style text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  perform public.update_daily_stats(p_style);
end;
$$;
