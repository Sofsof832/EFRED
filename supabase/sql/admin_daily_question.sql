-- admin_set_daily_question: promotes question_id to today's daily question
-- from the admin panel's "🎲 Neue Tagesfrage" button
-- (app/(tabs)/admin/index.tsx). Admin-only — is_admin() is re-checked here
-- regardless of what the client believes currentUser.isAdmin is, same
-- pattern as every other admin RPC (see supabase/sql/admin_setup.sql,
-- which this depends on: is_admin() must already exist).
--
-- Also sets daily_date = current_date on the promoted row (and clears it on
-- the demoted ones): questions.getDaily() (lib/supabase.ts), which is what
-- actually serves the Home/Heute screen's daily question to players, reads
-- `is_daily = true AND daily_date = today` — without stamping daily_date
-- here, admin-promoted questions would flip is_daily on but never actually
-- surface to players.

create or replace function public.admin_set_daily_question(question_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  update public.questions
  set is_daily = false,
      daily_date = null
  where is_daily = true;

  update public.questions
  set is_daily = true,
      daily_date = current_date
  where id = question_id;
end;
$$;

revoke all on function public.admin_set_daily_question(uuid) from public;
grant execute on function public.admin_set_daily_question(uuid) to authenticated;
