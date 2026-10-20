-- ai_character_rollback.sql — undoes ai_character.sql.
-- DRAFT — NOT YET RUN IN PRODUCTION.
--
-- Switches the KI-Zwilling off and removes every function and the trigger
-- of ai_character.sql; get_app_config() goes back to daily_five.sql's
-- version (twin_enabled false). The four tables and their rows STAY, so
-- re-running ai_character.sql brings everything back as it was. Nothing
-- can reach those rows any more except their owner (read only) and the
-- service role.
--
-- To delete all twin data for good (e.g. the feature is dropped), run the
-- commented block at the end in addition — that cannot be undone.
-- One transaction. Idempotent.

begin;

insert into public.app_settings (key, value, updated_at) values ('twin_enabled', '"off"'::jsonb, now())
on conflict (key) do update set value = '"off"'::jsonb, updated_at = now();

-- daily_five.sql's get_app_config(), verbatim.
create or replace function public.get_app_config()
returns jsonb language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'daily_slot_count', public.daily_slot_count(),
    'twin_enabled', coalesce((select s.value = 'true'::jsonb from public.app_settings s where s.key = 'twin_enabled'), false)
  );
$$;
revoke all on function public.get_app_config() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.get_app_config() to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.get_app_config() to authenticated';
  end if;
end;
$$;

drop trigger if exists twin_prediction_actual on public.answers;

drop function if exists public.twin_prediction_actual();
drop function if exists public.twin_save_prediction(uuid, uuid, date, smallint, jsonb);
drop function if exists public.twin_add_messages(uuid, text, text);
drop function if exists public.twin_save_persona(uuid, jsonb, text, integer, text);
drop function if exists public.twin_answers_for_ai(uuid, integer, uuid, boolean);
drop function if exists public.get_twin_status();
drop function if exists public.set_twin_consent(boolean, boolean, text);
drop function if exists public.clear_twin_chat();
drop function if exists public.get_my_character_stats();
drop function if exists public.admin_set_twin_mode(text);
drop function if exists public.admin_twin_overview();
drop function if exists public.twin_enabled_for(uuid);
drop function if exists public.twin_mode();

notify pgrst, 'reload schema';

commit;

-- Check table — every row must say OK.
select nr, pruefung, case when ok then 'OK' else 'FEHLT' end as ergebnis
from (
  select 1 as nr, 'KI-Zwilling aus'::text as pruefung,
    (public.get_app_config() ->> 'twin_enabled') = 'false' as ok
  union all
  select 2, 'Funktionen entfernt',
    to_regprocedure('public.set_twin_consent(boolean, boolean, text)') is null
    and to_regprocedure('public.twin_answers_for_ai(uuid, integer, uuid, boolean)') is null
    and to_regprocedure('public.get_my_character_stats()') is null
  union all
  select 3, 'Trigger auf answers entfernt',
    not exists (select 1 from pg_trigger t where t.tgrelid = 'public.answers'::regclass and t.tgname = 'twin_prediction_actual')
  union all
  select 4, 'App-Konfiguration wie vor ai_character.sql',
    public.get_app_config() ? 'daily_slot_count' and not public.get_app_config() ? 'twin_mode'
) checks
order by nr;

-- ── PERMANENT (optional, cannot be undone): delete all twin data ──
-- begin;
-- drop table if exists public.twin_predictions;
-- drop table if exists public.twin_messages;
-- drop table if exists public.user_personas;
-- drop table if exists public.ai_consents;
-- delete from public.app_settings where key = 'twin_enabled';
-- commit;
