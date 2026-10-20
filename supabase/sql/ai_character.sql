-- ai_character.sql — "Dein Charakter" + KI-Zwilling (private, opt-in).
-- DRAFT — NOT YET RUN IN PRODUCTION. Run ai_character_precheck.sql first.
--
-- ============================================================
-- WHAT THIS FILE DOES
-- ============================================================
-- 1. "Dein Charakter" stats — get_my_character_stats(): numbers about the
--    caller's own answers (how many, days, stories, how often with the
--    majority, reactions received, how well the twin guessed). Pure SQL,
--    nothing leaves the database, only ever about auth.uid().
-- 2. A switch for the KI-Zwilling: app_settings 'twin_enabled' =
--    'off' (default after this file) | 'admins' | 'all'. While it is off
--    nobody can even give consent. Turn it on with
--        select public.admin_set_twin_mode('admins');   -- test with admins
--        select public.admin_set_twin_mode('all');      -- everyone
--    ONLY AFTER the privacy policy names Anthropic as a processor for the
--    twin (docs/legal/AI_CHARACTER_PRIVACY.md).
-- 3. Consent, per user, recorded with the text version
--    (public.ai_consents). Without an active consent no answer of that
--    user can be read for the AI: twin_answers_for_ai() returns nothing.
--    Answers to questions about politics, war & peace and health are left
--    out unless the user ticked that extra box (include_sensitive).
--    Party answers, flagged answers and today's answers are never used.
-- 4. What the twin keeps, readable ONLY by its owner (RLS select own, no
--    client writes): user_personas (portrait + how the twin thinks),
--    twin_messages (chat, trimmed to the last 100), twin_predictions (the
--    twin's guess on today's cards; actual_choice is filled in by a
--    trigger on answers).
-- 5. Revoking (set_twin_consent(false)) deletes portrait, chat and guesses
--    at once — in this transaction, not later. Deleting the account
--    removes everything through ON DELETE CASCADE on public.users.
--
-- WHO WRITES: the client only through set_twin_consent() and
-- clear_twin_chat() (both SECURITY DEFINER, auth.uid() only). Everything
-- the model produces is written by the `twin` Edge Function with the
-- service role through twin_save_persona / twin_add_messages /
-- twin_save_prediction — those take a user id and are therefore NOT
-- callable by anon/authenticated (same rule as
-- check_and_increment_rate_limit in rate_limit.sql).
--
-- WHAT THIS FILE DOES NOT DO: no answer, question, XP or feed rule is
-- changed; no data is sent anywhere by SQL; nothing is deleted except the
-- twin data of a user who revokes.
--
-- Requires: daily_five.sql (app_settings, get_app_config, questions.topic,
-- answers.choice, daily_lane_for_topic), daily_answer_publication.sql
-- (answers.daily_date), reactions.sql, rate_limit.sql, admin_setup.sql —
-- checked below, nothing changes if one is missing. One transaction.
-- Idempotent. Rollback: ai_character_rollback.sql.

begin;

-- ============================================================
-- 0. Preconditions (read-only — abort before any change)
-- ============================================================
do $pre$
declare
  v_missing text[] := '{}';
  v_col text;
begin
  if to_regprocedure('public.is_admin()') is null then v_missing := v_missing || 'public.is_admin()'; end if;
  if to_regclass('public.admin_flags') is null then v_missing := v_missing || 'public.admin_flags'; end if;
  if to_regclass('public.app_settings') is null then v_missing := v_missing || 'public.app_settings (daily_five.sql)'; end if;
  if to_regprocedure('public.get_app_config()') is null then v_missing := v_missing || 'public.get_app_config() (daily_five.sql)'; end if;
  if to_regprocedure('public.daily_slot_count()') is null then v_missing := v_missing || 'public.daily_slot_count() (daily_five.sql)'; end if;
  if to_regprocedure('public.daily_lane_for_topic(text)') is null then v_missing := v_missing || 'public.daily_lane_for_topic(text) (daily_five.sql)'; end if;
  if to_regprocedure('public.check_and_increment_rate_limit(uuid, text, integer, integer)') is null then
    v_missing := v_missing || 'public.check_and_increment_rate_limit (rate_limit.sql)';
  end if;
  if to_regclass('public.reactions') is null then v_missing := v_missing || 'public.reactions (reactions.sql)'; end if;
  foreach v_col in array array['topic', 'answer_options', 'question_type', 'text_en'] loop
    if not exists (select 1 from pg_attribute a where a.attrelid = 'public.questions'::regclass
                   and a.attname = v_col and not a.attisdropped) then
      v_missing := v_missing || ('questions.' || v_col);
    end if;
  end loop;
  foreach v_col in array array['choice', 'daily_date', 'room_id', 'is_flagged'] loop
    if not exists (select 1 from pg_attribute a where a.attrelid = 'public.answers'::regclass
                   and a.attname = v_col and not a.attisdropped) then
      v_missing := v_missing || ('answers.' || v_col);
    end if;
  end loop;
  if cardinality(v_missing) > 0 then
    raise exception 'ai_character: missing prerequisites — nothing changed: %', array_to_string(v_missing, ', ');
  end if;
end;
$pre$;

-- ============================================================
-- 1. The switch: 'off' | 'admins' | 'all'
-- ============================================================
insert into public.app_settings (key, value) values ('twin_enabled', '"off"'::jsonb)
on conflict (key) do nothing;

-- Legacy values from daily_five.sql: true = all, false = off.
create or replace function public.twin_mode()
returns text language sql stable security definer
set search_path = public, pg_temp
as $$
  select case
    when v.value in ('"all"'::jsonb, 'true'::jsonb) then 'all'
    when v.value = '"admins"'::jsonb then 'admins'
    else 'off'
  end
  from (select (select s.value from public.app_settings s where s.key = 'twin_enabled') as value) v;
$$;

create or replace function public.twin_enabled_for(p_user uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select p_user is not null
    and exists (select 1 from public.users u where u.id = p_user)
    and (
    public.twin_mode() = 'all'
    or (public.twin_mode() = 'admins'
        and exists (select 1 from public.admin_flags f where f.user_id = p_user and f.is_admin))
  );
$$;

-- Same keys as daily_five.sql's version; twin_enabled is now per caller
-- (an admin sees true in 'admins' mode), twin_mode tells the admin panel
-- which of the three it is.
create or replace function public.get_app_config()
returns jsonb language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'daily_slot_count', public.daily_slot_count(),
    'twin_enabled', public.twin_enabled_for(auth.uid()),
    'twin_mode', public.twin_mode()
  );
$$;

create or replace function public.admin_set_twin_mode(p_mode text)
returns text language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('off', 'admins', 'all') then
    raise exception 'Invalid twin mode: %', p_mode using errcode = '22023';
  end if;
  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('twin_enabled', to_jsonb(p_mode), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return p_mode;
end;
$$;

-- ============================================================
-- 2. Tables — readable only by their owner, written only server-side
-- ============================================================
create table if not exists public.ai_consents (
  user_id           uuid not null references public.users(id) on delete cascade,
  purpose           text not null check (purpose in ('twin')),
  granted_at        timestamptz not null default now(),
  revoked_at        timestamptz,
  policy_version    text not null check (char_length(policy_version) between 1 and 40),
  include_sensitive boolean not null default false,
  primary key (user_id, purpose)
);

create table if not exists public.user_personas (
  user_id           uuid primary key references public.users(id) on delete cascade,
  built_at          timestamptz not null default now(),
  answers_used      integer not null check (answers_used >= 0),
  model             text,
  -- What the owner sees: summary_de/ar/en, traits [{key, score}], values,
  -- style_de/ar/en, confidence (supabase/functions/twin/logic.ts).
  portrait          jsonb not null check (jsonb_typeof(portrait) = 'object'),
  -- How the twin thinks and talks (English, used in every twin call; the
  -- owner can read it too: "Was die KI über dich weiß").
  twin_prompt       text not null check (char_length(twin_prompt) between 1 and 4000),
  include_sensitive boolean not null default false
);

create table if not exists public.twin_messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.users(id) on delete cascade,
  role       text not null check (role in ('user', 'twin')),
  content    text not null check (char_length(content) between 1 and 1200),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists idx_twin_messages_user_time on public.twin_messages (user_id, created_at desc);

create table if not exists public.twin_predictions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.users(id) on delete cascade,
  question_id      uuid not null references public.questions(id) on delete cascade,
  daily_date       date,
  predicted_choice smallint not null check (predicted_choice between 0 and 3),
  reason           jsonb,
  actual_choice    smallint check (actual_choice between 0 and 3),
  created_at       timestamptz not null default now(),
  unique (user_id, question_id)
);

alter table public.ai_consents      enable row level security;
alter table public.user_personas    enable row level security;
alter table public.twin_messages    enable row level security;
alter table public.twin_predictions enable row level security;

drop policy if exists ai_consents_select_own on public.ai_consents;
create policy ai_consents_select_own on public.ai_consents
  for select to authenticated using (user_id = auth.uid());
drop policy if exists user_personas_select_own on public.user_personas;
create policy user_personas_select_own on public.user_personas
  for select to authenticated using (user_id = auth.uid());
drop policy if exists twin_messages_select_own on public.twin_messages;
create policy twin_messages_select_own on public.twin_messages
  for select to authenticated using (user_id = auth.uid());
drop policy if exists twin_predictions_select_own on public.twin_predictions;
create policy twin_predictions_select_own on public.twin_predictions
  for select to authenticated using (user_id = auth.uid());

-- Table rights: read own rows only (RLS above); never written by a client.
do $$
declare
  v_t text;
begin
  foreach v_t in array array['public.ai_consents', 'public.user_personas', 'public.twin_messages', 'public.twin_predictions'] loop
    execute format('revoke all on table %s from public', v_t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table %s from anon', v_t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on table %s from authenticated', v_t);
      execute format('grant select on table %s to authenticated', v_t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant select, insert, update, delete on table %s to service_role', v_t);
    end if;
  end loop;
end;
$$;

-- ============================================================
-- 3. Which answers may go to the AI (the one place this is decided)
-- ============================================================
-- Only with an active consent; only the user's own answers outside Party;
-- not flagged; sensitive topics only with include_sensitive; before today
-- (UTC) unless p_before_today is false, so a portrait never knows today's
-- cards before the twin guesses them. Question text in English when there
-- is one (the model reads it best), the answer as written, the picked
-- option's English label.
create or replace function public.twin_answers_for_ai(
  p_user uuid,
  p_limit integer default 200,
  p_exclude_question uuid default null,
  p_before_today boolean default true
)
returns table (
  answered_at   timestamptz,
  question_type text,
  topic         text,
  question      text,
  answer        text,
  choice_label  text
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with consent as (
    select c.include_sensitive
    from public.ai_consents c
    where c.user_id = p_user and c.purpose = 'twin' and c.revoked_at is null
  )
  select a.created_at,
         q.question_type::text,
         q.topic,
         coalesce(nullif(btrim(q.text_en), ''), q.text_de),
         left(a.text, 400),
         case when a.choice is not null and jsonb_typeof(q.answer_options) = 'array'
              then (q.answer_options -> a.choice::int) ->> 'en' end
  from public.answers a
  join public.questions q on q.id = a.question_id
  cross join consent
  where a.user_id = p_user
    and a.room_id is null
    and coalesce(a.is_flagged, false) = false
    and (not coalesce(p_before_today, true)
         or a.created_at < (((now() at time zone 'utc')::date)::timestamp at time zone 'utc'))
    and (p_exclude_question is null or a.question_id <> p_exclude_question)
    and (consent.include_sensitive or q.topic is null or q.topic not in ('politics', 'war_peace', 'health'))
  order by a.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 400);
$$;

-- ============================================================
-- 4. Server-side writes (service role only)
-- ============================================================
-- Re-checks the consent inside: a portrait that finishes after the user
-- revoked is thrown away (returns false).
create or replace function public.twin_save_persona(
  p_user uuid,
  p_portrait jsonb,
  p_twin_prompt text,
  p_answers_used integer,
  p_model text
)
returns boolean language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_sensitive boolean;
begin
  select c.include_sensitive into v_sensitive
  from public.ai_consents c
  where c.user_id = p_user and c.purpose = 'twin' and c.revoked_at is null
  for update;
  if not found then
    return false;
  end if;
  insert into public.user_personas (user_id, built_at, answers_used, model, portrait, twin_prompt, include_sensitive)
  values (p_user, now(), greatest(coalesce(p_answers_used, 0), 0), p_model, p_portrait, p_twin_prompt, v_sensitive)
  on conflict (user_id) do update set
    built_at = now(), answers_used = excluded.answers_used, model = excluded.model,
    portrait = excluded.portrait, twin_prompt = excluded.twin_prompt, include_sensitive = excluded.include_sensitive;
  return true;
end;
$$;

-- One exchange (the user's message, then the twin's reply), then trims the
-- chat to the newest 100 messages.
create or replace function public.twin_add_messages(p_user uuid, p_user_text text, p_twin_text text)
returns boolean language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.ai_consents c
                 where c.user_id = p_user and c.purpose = 'twin' and c.revoked_at is null) then
    return false;
  end if;
  insert into public.twin_messages (user_id, role, content, created_at)
  values (p_user, 'user', p_user_text, clock_timestamp());
  insert into public.twin_messages (user_id, role, content, created_at)
  values (p_user, 'twin', p_twin_text, clock_timestamp());
  delete from public.twin_messages m
  where m.user_id = p_user
    and m.id not in (select m2.id from public.twin_messages m2 where m2.user_id = p_user
                     order by m2.created_at desc limit 100);
  return true;
end;
$$;

-- The twin's guess for one question with answer options. The first guess
-- stays (no re-rolling); if the user has already answered, actual_choice
-- is filled in right away. Returns the stored guess, or nothing without
-- an active consent.
create or replace function public.twin_save_prediction(
  p_user uuid,
  p_question uuid,
  p_daily_date date,
  p_choice smallint,
  p_reason jsonb
)
returns table (predicted_choice smallint, reason jsonb, actual_choice smallint)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_options jsonb;
begin
  if not exists (select 1 from public.ai_consents c
                 where c.user_id = p_user and c.purpose = 'twin' and c.revoked_at is null) then
    return;
  end if;
  select q.answer_options into v_options from public.questions q where q.id = p_question;
  if v_options is null or jsonb_typeof(v_options) <> 'array'
     or p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(v_options) then
    raise exception 'Invalid twin prediction' using errcode = '22023';
  end if;
  insert into public.twin_predictions (user_id, question_id, daily_date, predicted_choice, reason)
  values (p_user, p_question, p_daily_date, p_choice, p_reason)
  on conflict (user_id, question_id) do nothing;
  update public.twin_predictions t
  set actual_choice = (select a.choice from public.answers a
                       where a.user_id = p_user and a.question_id = p_question and a.choice is not null
                       order by a.created_at desc limit 1)
  where t.user_id = p_user and t.question_id = p_question and t.actual_choice is null;
  return query
    select t.predicted_choice, t.reason, t.actual_choice
    from public.twin_predictions t
    where t.user_id = p_user and t.question_id = p_question;
end;
$$;

-- The real pick lands on the guess as soon as the user answers.
create or replace function public.twin_prediction_actual()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.user_id is not null and new.choice is not null then
    update public.twin_predictions t
    set actual_choice = new.choice
    where t.user_id = new.user_id and t.question_id = new.question_id
      and t.actual_choice is distinct from new.choice;
  end if;
  return null;
end;
$$;

drop trigger if exists twin_prediction_actual on public.answers;
create trigger twin_prediction_actual
  after insert or update of choice on public.answers
  for each row execute function public.twin_prediction_actual();

-- ============================================================
-- 5. Client RPCs (auth.uid() only)
-- ============================================================
create or replace function public.get_twin_status()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_consent public.ai_consents%rowtype;
  v_persona public.user_personas%rowtype;
  v_eligible integer;
begin
  if v_uid is null then
    return jsonb_build_object('enabled', false, 'consent', null, 'persona', null,
                              'eligible_answers', 0, 'min_answers', 10);
  end if;
  select * into v_consent from public.ai_consents c
  where c.user_id = v_uid and c.purpose = 'twin' and c.revoked_at is null;
  select * into v_persona from public.user_personas p where p.user_id = v_uid;
  -- Same filter as twin_answers_for_ai() — without a consent yet, counted
  -- as if the sensitive box stays unticked.
  select count(*) into v_eligible
  from public.answers a join public.questions q on q.id = a.question_id
  where a.user_id = v_uid and a.room_id is null and coalesce(a.is_flagged, false) = false
    and a.created_at < (((now() at time zone 'utc')::date)::timestamp at time zone 'utc')
    and (coalesce(v_consent.include_sensitive, false) or q.topic is null
         or q.topic not in ('politics', 'war_peace', 'health'));
  return jsonb_build_object(
    'enabled', public.twin_enabled_for(v_uid),
    'consent', case when v_consent.user_id is null then null else jsonb_build_object(
      'granted_at', v_consent.granted_at,
      'policy_version', v_consent.policy_version,
      'include_sensitive', v_consent.include_sensitive) end,
    'persona', case when v_persona.user_id is null then null else jsonb_build_object(
      'built_at', v_persona.built_at,
      'answers_used', v_persona.answers_used,
      'include_sensitive', v_persona.include_sensitive) end,
    'eligible_answers', v_eligible,
    'min_answers', 10
  );
end;
$$;

-- p_grant true: give (or update) consent — only while the twin is switched
-- on for the caller. Unticking include_sensitive drops a portrait that was
-- built with those answers. p_grant false: revoke and delete portrait,
-- chat and guesses right now (always allowed, also when switched off).
create or replace function public.set_twin_consent(
  p_grant boolean,
  p_include_sensitive boolean default false,
  p_policy_version text default null
)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not exists (select 1 from public.users u where u.id = v_uid) then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if coalesce(p_grant, false) then
    if not public.twin_enabled_for(v_uid) then
      raise exception 'Twin is not enabled' using errcode = '55000';
    end if;
    if p_policy_version is null or char_length(btrim(p_policy_version)) not between 1 and 40 then
      raise exception 'policy_version required' using errcode = '22023';
    end if;
    insert into public.ai_consents (user_id, purpose, granted_at, revoked_at, policy_version, include_sensitive)
    values (v_uid, 'twin', now(), null, btrim(p_policy_version), coalesce(p_include_sensitive, false))
    on conflict (user_id, purpose) do update set
      granted_at = now(),
      revoked_at = null,
      policy_version = excluded.policy_version,
      include_sensitive = excluded.include_sensitive;
    if not coalesce(p_include_sensitive, false) then
      delete from public.user_personas p where p.user_id = v_uid and p.include_sensitive;
    end if;
  else
    delete from public.user_personas    where user_id = v_uid;
    delete from public.twin_messages    where user_id = v_uid;
    delete from public.twin_predictions where user_id = v_uid;
    update public.ai_consents set revoked_at = now()
    where user_id = v_uid and purpose = 'twin' and revoked_at is null;
  end if;
  return public.get_twin_status();
end;
$$;

create or replace function public.clear_twin_chat()
returns integer language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_n integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  delete from public.twin_messages where user_id = auth.uid();
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- "Dein Charakter" in numbers — own answers outside Party only. Majority
-- share only counts questions where at least 3 people picked an option.
create or replace function public.get_my_character_stats()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v jsonb;
begin
  if v_uid is null then
    return null;
  end if;
  with mine as (
    select a.id, a.question_id, a.text, a.choice, a.daily_date, a.created_at,
           q.question_type::text as qtype, q.topic, public.daily_lane_for_topic(q.topic) as lane
    from public.answers a
    join public.questions q on q.id = a.question_id
    where a.user_id = v_uid and a.room_id is null
  ),
  picks as (
    select distinct on (m.question_id, m.daily_date) m.question_id, m.daily_date, m.choice
    from mine m where m.choice is not null
    order by m.question_id, m.daily_date, m.created_at desc
  ),
  tallies as (
    select a.question_id, a.daily_date, a.choice, count(*)::int as n
    from public.answers a
    join picks p on p.question_id = a.question_id and p.daily_date is not distinct from a.daily_date
    where a.choice is not null and a.room_id is null
    group by a.question_id, a.daily_date, a.choice
  ),
  verdict as (
    select p.question_id,
           (select coalesce(sum(t.n), 0) from tallies t
            where t.question_id = p.question_id and t.daily_date is not distinct from p.daily_date) as total_n,
           (select coalesce(max(t.n), 0) from tallies t
            where t.question_id = p.question_id and t.daily_date is not distinct from p.daily_date) as top_n,
           (select coalesce(max(t.n), 0) from tallies t
            where t.question_id = p.question_id and t.daily_date is not distinct from p.daily_date
              and t.choice = p.choice) as my_n
    from picks p
  )
  select jsonb_build_object(
    'answers',        (select count(*) from mine),
    'days',           (select count(distinct m.daily_date) from mine m where m.daily_date is not null),
    'stories',        (select count(*) from mine m where m.qtype in ('memory', 'confession') or m.topic = 'story'),
    'avg_length',     (select coalesce(round(avg(char_length(m.text)))::int, 0) from mine m),
    'longest',        (select coalesce(max(char_length(m.text)), 0) from mine m),
    'lanes', jsonb_build_object(
      'world', (select count(*) from mine m where m.lane = 1),
      'sport', (select count(*) from mine m where m.lane = 2),
      'ai',    (select count(*) from mine m where m.lane = 3)),
    'top_types', (select coalesce(jsonb_agg(jsonb_build_object('type', x.qtype, 'n', x.n) order by x.n desc, x.qtype), '[]'::jsonb)
                  from (select m.qtype, count(*)::int as n from mine m group by m.qtype
                        order by count(*) desc, m.qtype limit 3) x),
    'choices',        (select count(*) from verdict v where v.total_n >= 3),
    'with_majority',  (select count(*) from verdict v where v.total_n >= 3 and v.my_n = v.top_n),
    'reactions_received', (select count(*) from public.reactions r join public.answers a on a.id = r.answer_id
                           where a.user_id = v_uid),
    'streak_days',    (select u.streak_days from public.users u where u.id = v_uid),
    'member_since',   (select u.created_at from public.users u where u.id = v_uid),
    'twin_guesses',   (select count(*) from public.twin_predictions t where t.user_id = v_uid and t.actual_choice is not null),
    'twin_hits',      (select count(*) from public.twin_predictions t where t.user_id = v_uid
                       and t.actual_choice is not null and t.actual_choice = t.predicted_choice)
  ) into v;
  return v;
end;
$$;

-- Admin overview: how many use it (counts only, no content).
create or replace function public.admin_twin_overview()
returns jsonb language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'mode', public.twin_mode(),
    'consents', (select count(*) from public.ai_consents c where c.purpose = 'twin' and c.revoked_at is null),
    'revoked', (select count(*) from public.ai_consents c where c.purpose = 'twin' and c.revoked_at is not null),
    'personas', (select count(*) from public.user_personas),
    'messages_7d', (select count(*) from public.twin_messages m where m.role = 'user' and m.created_at > now() - interval '7 days'),
    'guesses', (select count(*) from public.twin_predictions t where t.actual_choice is not null),
    'hits', (select count(*) from public.twin_predictions t where t.actual_choice is not null and t.actual_choice = t.predicted_choice)
  );
end;
$$;

-- ============================================================
-- 6. Rights
-- ============================================================
-- Supabase's default privileges grant EXECUTE on every new function to
-- anon/authenticated — revoke explicitly, then grant what each role needs.
do $$
declare
  v_fn text;
  v_server text[] := array[
    'public.twin_mode()',
    'public.twin_enabled_for(uuid)',
    'public.twin_answers_for_ai(uuid, integer, uuid, boolean)',
    'public.twin_save_persona(uuid, jsonb, text, integer, text)',
    'public.twin_add_messages(uuid, text, text)',
    'public.twin_save_prediction(uuid, uuid, date, smallint, jsonb)',
    'public.twin_prediction_actual()'];
  v_client text[] := array[
    'public.get_twin_status()',
    'public.set_twin_consent(boolean, boolean, text)',
    'public.clear_twin_chat()',
    'public.get_my_character_stats()',
    'public.admin_set_twin_mode(text)',
    'public.admin_twin_overview()'];
begin
  foreach v_fn in array v_server || v_client || array['public.get_app_config()'] loop
    execute format('revoke all on function %s from public', v_fn);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', v_fn);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', v_fn);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    foreach v_fn in array v_server loop
      execute format('grant execute on function %s to service_role', v_fn);
    end loop;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    foreach v_fn in array v_client || array['public.get_app_config()'] loop
      execute format('grant execute on function %s to authenticated', v_fn);
    end loop;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.get_app_config() to anon';
  end if;
end;
$$;

notify pgrst, 'reload schema';

commit;

-- ============================================================
-- Check table — every row must say OK.
-- ============================================================
select nr, pruefung, case when ok then 'OK' else 'FEHLT' end as ergebnis
from (
  select 1 as nr, 'Schalter KI-Zwilling angelegt (aus / nur Admins / alle)'::text as pruefung,
    public.twin_mode() in ('off', 'admins', 'all') as ok
  union all
  select 2, 'Vier Tabellen mit RLS (nur eigene Zeilen lesbar)',
    (select count(*) = 4 from pg_class c where c.oid in (
       to_regclass('public.ai_consents'), to_regclass('public.user_personas'),
       to_regclass('public.twin_messages'), to_regclass('public.twin_predictions')) and c.relrowsecurity)
  union all
  select 3, 'Keine Schreibrechte für die App, kein Zugriff ohne Anmeldung',
    not has_table_privilege('authenticated', 'public.user_personas', 'INSERT')
    and not has_table_privilege('authenticated', 'public.twin_messages', 'UPDATE')
    and not has_table_privilege('authenticated', 'public.ai_consents', 'INSERT')
    and not has_table_privilege('anon', 'public.twin_predictions', 'SELECT')
    and not has_table_privilege('anon', 'public.user_personas', 'SELECT')
  union all
  select 4, 'Server-Funktionen (mit Nutzer-ID) nicht von außen aufrufbar',
    not has_function_privilege('authenticated', to_regprocedure('public.twin_answers_for_ai(uuid, integer, uuid, boolean)'), 'EXECUTE')
    and not has_function_privilege('anon', to_regprocedure('public.twin_answers_for_ai(uuid, integer, uuid, boolean)'), 'EXECUTE')
    and not has_function_privilege('authenticated', to_regprocedure('public.twin_save_persona(uuid, jsonb, text, integer, text)'), 'EXECUTE')
    and not has_function_privilege('authenticated', to_regprocedure('public.twin_add_messages(uuid, text, text)'), 'EXECUTE')
    and not has_function_privilege('authenticated', to_regprocedure('public.twin_save_prediction(uuid, uuid, date, smallint, jsonb)'), 'EXECUTE')
  union all
  select 5, 'App-Funktionen für angemeldete Nutzer aufrufbar',
    has_function_privilege('authenticated', to_regprocedure('public.get_twin_status()'), 'EXECUTE')
    and has_function_privilege('authenticated', to_regprocedure('public.set_twin_consent(boolean, boolean, text)'), 'EXECUTE')
    and has_function_privilege('authenticated', to_regprocedure('public.get_my_character_stats()'), 'EXECUTE')
    and not has_function_privilege('anon', to_regprocedure('public.set_twin_consent(boolean, boolean, text)'), 'EXECUTE')
    and has_function_privilege('anon', to_regprocedure('public.get_app_config()'), 'EXECUTE')
  union all
  select 6, 'Konto löschen entfernt alles (ON DELETE CASCADE auf users)',
    (select count(*) = 4 from pg_constraint c
     where c.contype = 'f' and c.confrelid = 'public.users'::regclass and c.confdeltype = 'c'
       and c.conrelid in (to_regclass('public.ai_consents'), to_regclass('public.user_personas'),
                          to_regclass('public.twin_messages'), to_regclass('public.twin_predictions')))
  union all
  select 7, 'Trigger: echte Wahl landet beim Tipp des Zwillings',
    exists (select 1 from pg_trigger t where t.tgrelid = 'public.answers'::regclass
            and t.tgname = 'twin_prediction_actual' and not t.tgisinternal)
  union all
  select 8, 'Edge Function darf Rate-Limit und Server-Funktionen nutzen',
    not exists (select 1 from pg_roles where rolname = 'service_role')
    or (has_function_privilege('service_role', to_regprocedure('public.check_and_increment_rate_limit(uuid, text, integer, integer)'), 'EXECUTE')
        and has_function_privilege('service_role', to_regprocedure('public.twin_answers_for_ai(uuid, integer, uuid, boolean)'), 'EXECUTE'))
) checks
order by nr;
