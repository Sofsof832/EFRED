-- admin_delete_own_answers: layers on admin_setup.sql's
-- admin_delete_user_answers. That function only ever does
-- `delete from public.answers where user_id = target_user_id` — it never
-- touches users.xp/level/streak_days/total_answers/win_streak, since
-- those are independently accumulated (award_xp_event covers vote/win XP
-- too, not just answering — see supabase/sql/security_fix_xp_votes.sql)
-- and nothing recomputes them from the answers table. No AFTER DELETE
-- trigger exists on public.answers either (only AFTER INSERT — see
-- database/schema.sql's on_answer_created and supabase/sql/
-- daily_stats_fix.sql's on_answer_inserted).
--
-- That means calling admin_delete_user_answers for "Meine Antworten
-- löschen" (app/(tabs)/admin/index.tsx) and then re-fetching the admin's
-- own stats from the DB would show the OLD non-zero xp/level/
-- total_answers right back — a flash-to-zero-then-revert on screen, not
-- an actual reset.
--
-- This is a full test-data reset instead, for the "Meine Antworten
-- löschen" self case only: deletes the calling admin's own answers AND
-- zeros their own aggregate stats, so a re-fetch afterward agrees with
-- what's already shown locally. Deliberately NOT parameterized by a
-- target_user_id (always auth.uid(), same pattern as
-- admin_reset_daily_answers) — this must never be reachable against
-- another user's real account. admin_delete_user_answers itself is left
-- untouched: it's still what "Nutzer-Antworten löschen (DB)" uses for an
-- arbitrary searched user, where only the answer rows should go, not
-- their real xp/level history.
create or replace function public.admin_delete_own_answers()
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  delete from public.answers where user_id = auth.uid();

  update public.users
  set xp = 0,
      level = 1,
      streak_days = 0,
      streak_last = null,
      total_answers = 0,
      win_streak = 0
  where id = auth.uid();
end;
$$;

revoke all on function public.admin_delete_own_answers() from public;
grant execute on function public.admin_delete_own_answers() to authenticated;
