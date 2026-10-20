-- daily_five.sql — Heute mit 5 Karten: 🌍 Welt heute · ⚽ Sport & Stars ·
-- 🤖 KI & Zukunft · 🔥 Deine Meinung · 📖 Deine Geschichte.
-- DRAFT — NOT YET RUN IN PRODUCTION. Run daily_five_precheck.sql first.
--
-- ============================================================
-- WHAT THIS FILE DOES
-- ============================================================
-- 1. A switch, public.app_settings 'daily_slot_count' (3 or 5). It is 3
--    after this file — Heute behaves exactly as today. The 5-card day only
--    starts with
--        select public.admin_set_daily_slot_count(5);
--    (as an admin, or the switch in the admin panel), AFTER the app update
--    that understands 5 cards is on the devices: the current app shows
--    "coming soon" for anything but exactly 3 daily questions.
--    Flipping 3 -> 5 keeps today's 3 published questions and only moves
--    them (old slot 1 Global/Diskussion -> 4 Meinung, old 2 Fun -> 3,
--    old 3 Persönlich -> 5 Story); slots 1 and 2 are filled right away.
--    Flipping 5 -> 3 moves them back and takes slots 1/2 off today.
-- 2. Themen-Spuren on questions: topic (fixed list, see daily_lane_for_topic)
--    decides which of the three new cards a question can fill:
--      lane 1 Welt heute   : world, politics, war_peace, economy, climate, society, health
--      lane 2 Sport & Stars: sport, stars, culture, internet
--      lane 3 KI & Zukunft : ai, tech, future
--    Questions with no topic (or 'story') stay in the general pool for
--    cards 4 (Meinung) and 5 (Story), exactly as today's slots.
-- 3. Current questions: valid_from / valid_until (UTC days) — a question
--    with valid_until is "aktuell": only published inside its window, at
--    most once, newest first; after its last day it is switched off
--    (is_active = false) so it can't turn up stale in Party either.
--    news_context_de/ar/en ("Worum geht's?") + news_source_name/url
--    (https only) are shown on the card. content_key de-duplicates.
-- 4. Opinion answers: questions.answer_options (2-4 options, each
--    {de, ar, en, emoji?}) and answers.choice (0-based index, validated
--    against the question by a trigger). get_daily_choice_split() returns
--    the counts per option for the results ("So sieht's die Welt").
-- 5. KI-Vorschläge: public.world_question_drafts holds drafts written by the
--    world-drafts Edge Function from real headlines — locked table (RLS on,
--    no client rights), reviewed only through admin RPCs. A draft becomes a
--    question only when an admin approves it (admin_review_world_draft).
--    admin_create_world_question() adds a current question by hand.
-- 6. Pickers: _pick_daily_lane_candidate(day, lane) for cards 1-3
--    (current -> evergreen fresh -> evergreen any -> general Meinung pool,
--    so a card is never empty); _pick_daily_fallback_candidate keeps its
--    signature and tiers, now also excluding lane questions and questions
--    outside their window. ensure_daily_questions(), admin_set_daily_slot()
--    and admin_confirm_daily_questions() work on 3 or 5 slots.
--    admin_pick_daily_candidate(slot) gives the admin 🎲 the same rule.
-- 7. daily_question_log.daily_slot records which card a question was on.
--
-- INCLUDES daily_picker_exclusions.sql (Block 2A): the automatic picker
-- skips Profile questions, community submissions, category 'debate' and
-- tier 'adult' — whether or not that draft was run before. Admin picks are
-- never filtered (same as before).
--
-- WHAT THIS FILE DOES NOT DO: no question text is changed, nothing is
-- deleted, no answer is touched, no XP rule changes. Today's published
-- questions stay as they are (also in 5-card mode, see 1.).
--
-- Requires: question_types.sql (+ v2 enum), daily_slots/confirm/fallback,
-- daily_slot_groups.sql, new_questions_priority.sql, profile_daily_question
-- .sql (answers.is_profile_question, questions.profile_owner_id),
-- question_submissions.sql, admin_setup.sql — checked below, nothing is
-- changed if one is missing. One transaction. Idempotent.
-- Rollback: daily_five_rollback.sql. Content: daily_five_seed.sql.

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
  if to_regprocedure('public.ensure_daily_questions()') is null then v_missing := v_missing || 'public.ensure_daily_questions()'; end if;
  if to_regtype('public.question_type') is null then v_missing := v_missing || 'type public.question_type'; end if;
  if to_regclass('public.daily_question_log') is null then v_missing := v_missing || 'public.daily_question_log'; end if;
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate') <> 1
     or to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])') is null then
    v_missing := v_missing || '_pick_daily_fallback_candidate(date, question_type[]) as the only overload';
  end if;
  foreach v_col in array array['question_type', 'is_new', 'source', 'daily_slot', 'daily_date', 'is_daily',
                               'profile_owner_id', 'submitted_by_user_id', 'tier', 'category', 'text_en'] loop
    if not exists (select 1 from pg_attribute a where a.attrelid = 'public.questions'::regclass
                   and a.attname = v_col and not a.attisdropped) then
      v_missing := v_missing || ('questions.' || v_col);
    end if;
  end loop;
  foreach v_col in array array['is_profile_question', 'room_id', 'is_flagged'] loop
    if not exists (select 1 from pg_attribute a where a.attrelid = 'public.answers'::regclass
                   and a.attname = v_col and not a.attisdropped) then
      v_missing := v_missing || ('answers.' || v_col);
    end if;
  end loop;
  if cardinality(v_missing) > 0 then
    raise exception 'daily_five: missing prerequisites — nothing changed: %', array_to_string(v_missing, ', ');
  end if;
end;
$pre$;

-- ============================================================
-- 1. The switch: app_settings + daily_slot_count() + get_app_config()
-- ============================================================
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.app_settings enable row level security;
-- No policies: read through the functions below, written by admin RPCs.
revoke all on table public.app_settings from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.app_settings from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.app_settings from authenticated'; end if;
end;
$$;

insert into public.app_settings (key, value) values ('daily_slot_count', '3'::jsonb)
on conflict (key) do nothing;

create or replace function public.daily_slot_count()
returns smallint language sql stable security definer
set search_path = public, pg_temp
as $$
  select case when (select s.value from public.app_settings s where s.key = 'daily_slot_count') = '5'::jsonb
              then 5::smallint else 3::smallint end;
$$;

-- What the app needs to know up front. twin_enabled is written by
-- ai_character.sql (stays false until then).
create or replace function public.get_app_config()
returns jsonb language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'daily_slot_count', public.daily_slot_count(),
    'twin_enabled', coalesce((select s.value = 'true'::jsonb from public.app_settings s where s.key = 'twin_enabled'), false)
  );
$$;

revoke all on function public.daily_slot_count() from public;
revoke all on function public.get_app_config() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'grant execute on function public.daily_slot_count() to anon';
    execute 'grant execute on function public.get_app_config() to anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.daily_slot_count() to authenticated';
    execute 'grant execute on function public.get_app_config() to authenticated';
  end if;
end;
$$;

-- ============================================================
-- 2. Topics, current questions, answer options on questions
-- ============================================================
create or replace function public.daily_lane_for_topic(p_topic text)
returns smallint language sql immutable
as $$
  select case
    when p_topic in ('world', 'politics', 'war_peace', 'economy', 'climate', 'society', 'health') then 1::smallint
    when p_topic in ('sport', 'stars', 'culture', 'internet') then 2::smallint
    when p_topic in ('ai', 'tech', 'future') then 3::smallint
    else null::smallint
  end;
$$;

-- 2-4 options, each {"de": .., "ar": .., "en": .., "emoji"?: ..}, every
-- label 1-40 characters. CASE keeps the array checks in order (a plain AND
-- may evaluate jsonb_array_length on a non-array first).
create or replace function public.is_valid_answer_options(p jsonb)
returns boolean language sql immutable
as $$
  select case
    when p is null then true
    when jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) not between 2 and 4 then false
    else not exists (
      select 1 from jsonb_array_elements(p) as e(opt)
      where jsonb_typeof(e.opt) <> 'object'
         or coalesce(char_length(btrim(e.opt ->> 'de')), 0) not between 1 and 40
         or coalesce(char_length(btrim(e.opt ->> 'ar')), 0) not between 1 and 40
         or coalesce(char_length(btrim(e.opt ->> 'en')), 0) not between 1 and 40
         or (e.opt ? 'emoji' and (jsonb_typeof(e.opt -> 'emoji') <> 'string'
                                  or char_length(e.opt ->> 'emoji') not between 1 and 8))
    )
  end;
$$;

alter table public.questions add column if not exists topic text;
alter table public.questions add column if not exists valid_from date;
alter table public.questions add column if not exists valid_until date;
alter table public.questions add column if not exists news_context_de text;
alter table public.questions add column if not exists news_context_ar text;
alter table public.questions add column if not exists news_context_en text;
alter table public.questions add column if not exists news_source_name text;
alter table public.questions add column if not exists news_source_url text;
alter table public.questions add column if not exists content_key text;
alter table public.questions add column if not exists answer_options jsonb;

alter table public.questions drop constraint if exists questions_topic_check;
alter table public.questions add constraint questions_topic_check check (
  topic is null or topic in ('world', 'politics', 'war_peace', 'economy', 'climate', 'society', 'health',
                             'sport', 'stars', 'culture', 'internet', 'ai', 'tech', 'future', 'story'));
alter table public.questions drop constraint if exists questions_valid_window_check;
alter table public.questions add constraint questions_valid_window_check check (
  valid_from is null or valid_until is null or valid_from <= valid_until);
alter table public.questions drop constraint if exists questions_answer_options_check;
alter table public.questions add constraint questions_answer_options_check check (
  public.is_valid_answer_options(answer_options));
alter table public.questions drop constraint if exists questions_news_fields_check;
alter table public.questions add constraint questions_news_fields_check check (
  (news_context_de is null or char_length(news_context_de) <= 400)
  and (news_context_ar is null or char_length(news_context_ar) <= 400)
  and (news_context_en is null or char_length(news_context_en) <= 400)
  and (news_source_name is null or char_length(news_source_name) <= 80)
  and (news_source_url is null or (char_length(news_source_url) <= 500 and news_source_url ~ '^https://')));

create unique index if not exists questions_content_key_unique
  on public.questions (content_key) where content_key is not null;
create index if not exists idx_questions_topic_active
  on public.questions (topic) where is_active and topic is not null;

-- 5 cards: slots 1-5 (only 1-3 are ever used while the switch says 3).
alter table public.questions drop constraint if exists questions_daily_slot_check;
alter table public.questions add constraint questions_daily_slot_check check (
  daily_slot is null or daily_slot between 1 and 5);

-- ============================================================
-- 3. answers.choice — which option an opinion answer picked
-- ============================================================
alter table public.answers add column if not exists choice smallint;
alter table public.answers drop constraint if exists answers_choice_check;
alter table public.answers add constraint answers_choice_check check (choice is null or choice between 0 and 3);

-- Column rights only matter if the API role has no table-level rights on
-- answers (see daily_answer_publication.sql's precheck g); normally a no-op.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    if not has_table_privilege('authenticated', 'public.answers', 'INSERT') then
      execute 'grant insert (choice) on public.answers to authenticated';
    end if;
    if not has_table_privilege('authenticated', 'public.answers', 'SELECT') then
      execute 'grant select (choice) on public.answers to authenticated';
    end if;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and not has_table_privilege('anon', 'public.answers', 'SELECT') then
    execute 'grant select (choice) on public.answers to anon';
  end if;
end;
$$;

-- A choice must point at one of the question's own options.
create or replace function public.enforce_answer_choice()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_opts jsonb;
begin
  if new.choice is null then
    return new;
  end if;
  select q.answer_options into v_opts from public.questions q where q.id = new.question_id;
  if v_opts is null or jsonb_typeof(v_opts) <> 'array' or new.choice >= jsonb_array_length(v_opts) then
    raise exception 'Invalid answer choice' using errcode = '22023';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_answer_choice on public.answers;
create trigger enforce_answer_choice
  before insert or update of choice on public.answers
  for each row execute function public.enforce_answer_choice();

-- ============================================================
-- 4. daily_question_log remembers the card (slot)
-- ============================================================
alter table public.daily_question_log add column if not exists daily_slot smallint;

-- Same trigger function as daily_fallback.sql, plus the slot.
create or replace function public.log_daily_question_use()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.daily_date is not null and new.daily_date is distinct from old.daily_date then
    insert into public.daily_question_log (question_id, daily_date, daily_slot)
    values (new.id, new.daily_date, new.daily_slot)
    on conflict (question_id, daily_date) do nothing;
  end if;
  return new;
end;
$$;

-- ============================================================
-- 5. KI-Vorschläge: locked drafts table
-- ============================================================
create table if not exists public.world_question_drafts (
  id                  uuid primary key default gen_random_uuid(),
  created_at          timestamptz not null default now(),
  status              text not null default 'pending',
  topic               text not null,
  question_type       public.question_type not null default 'hot_take',
  text_de             text not null,
  text_ar             text not null,
  text_en             text not null,
  context_de          text,
  context_ar          text,
  context_en          text,
  answer_options      jsonb,
  source_name         text,
  source_url          text,
  source_published_at timestamptz,
  headline            text,
  sensitivity         text not null default 'medium',
  rationale           text,
  model               text,
  valid_from          date,
  valid_until         date,
  content_key         text not null,
  reviewed_at         timestamptz,
  reviewed_by         uuid,
  review_note         text,
  question_id         uuid references public.questions(id) on delete set null,
  constraint world_question_drafts_status_check check (status in ('pending', 'approved', 'rejected', 'expired')),
  constraint world_question_drafts_topic_check check (public.daily_lane_for_topic(topic) is not null),
  constraint world_question_drafts_sensitivity_check check (sensitivity in ('low', 'medium', 'high')),
  constraint world_question_drafts_options_check check (public.is_valid_answer_options(answer_options)),
  constraint world_question_drafts_text_check check (
    char_length(btrim(text_de)) between 5 and 300
    and char_length(btrim(text_ar)) between 5 and 300
    and char_length(btrim(text_en)) between 5 and 300),
  constraint world_question_drafts_context_check check (
    (context_de is null or char_length(context_de) <= 400)
    and (context_ar is null or char_length(context_ar) <= 400)
    and (context_en is null or char_length(context_en) <= 400)),
  constraint world_question_drafts_source_check check (
    (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 500))
    and (source_name is null or char_length(source_name) <= 80)),
  constraint world_question_drafts_window_check check (
    valid_from is null or valid_until is null or valid_from <= valid_until)
);
create unique index if not exists world_question_drafts_content_key
  on public.world_question_drafts (content_key);
create index if not exists world_question_drafts_status_created
  on public.world_question_drafts (status, created_at desc);
alter table public.world_question_drafts enable row level security;
-- No policies: only the Edge Function (service role) writes, admins read
-- and review through the security definer functions below.
revoke all on table public.world_question_drafts from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on table public.world_question_drafts from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on table public.world_question_drafts from authenticated'; end if;
end;
$$;

-- ============================================================
-- 6. Pickers
-- ============================================================
-- General pool (cards 4/5, and every card while the switch says 3).
-- Same signature, tiers and ORDER BY as daily_picker_exclusions.sql (Block
-- 2A). New in every tier: no lane question (cards 1-3 have their own
-- picker) and nothing outside its valid_from/valid_until window.
create or replace function public._pick_daily_fallback_candidate(
  p_today date,
  p_allowed_types public.question_type[] default null
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_result uuid;
begin
  -- Tier 0: is_new, in type group, not daily in the last 30 days.
  select q.id into v_result
  from public.questions q
  where q.is_new = true
    and q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null
    and q.submitted_by_user_id is null
    and (q.category is null or q.category not in ('profile', 'community', 'debate'))
    and q.tier <> 'adult'
    and public.daily_lane_for_topic(q.topic) is null
    and (q.valid_from is null or q.valid_from <= p_today)
    and (q.valid_until is null or q.valid_until >= p_today)
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 1: in type group, not daily in the last 30 days.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null
    and q.submitted_by_user_id is null
    and (q.category is null or q.category not in ('profile', 'community', 'debate'))
    and q.tier <> 'adult'
    and public.daily_lane_for_topic(q.topic) is null
    and (q.valid_from is null or q.valid_from <= p_today)
    and (q.valid_until is null or q.valid_until >= p_today)
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 2: in type group, repeat block relaxed.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null
    and q.submitted_by_user_id is null
    and (q.category is null or q.category not in ('profile', 'community', 'debate'))
    and q.tier <> 'adult'
    and public.daily_lane_for_topic(q.topic) is null
    and (q.valid_from is null or q.valid_from <= p_today)
    and (q.valid_until is null or q.valid_until >= p_today)
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 3: any type (last resort).
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null
    and q.submitted_by_user_id is null
    and (q.category is null or q.category not in ('profile', 'community', 'debate'))
    and q.tier <> 'adult'
    and public.daily_lane_for_topic(q.topic) is null
    and (q.valid_from is null or q.valid_from <= p_today)
    and (q.valid_until is null or q.valid_until >= p_today)
  order by random()
  limit 1;

  return v_result;
end;
$$;

-- Cards 1-3. Current first (inside its window, never published before,
-- newest first), then evergreen lane questions not shown in the last 60
-- days (is_new first), then any evergreen lane question, and only then the
-- general Meinung pool — a card is never left empty.
create or replace function public._pick_daily_lane_candidate(p_today date, p_lane smallint)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_result uuid;
begin
  if p_lane is null or p_lane not in (1, 2, 3) then
    return null;
  end if;

  -- Tier 1: aktuell.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and public.daily_lane_for_topic(q.topic) = p_lane
    and q.valid_until is not null
    and q.valid_until >= p_today
    and (q.valid_from is null or q.valid_from <= p_today)
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null
    and q.submitted_by_user_id is null
    and (q.category is null or q.category not in ('profile', 'community', 'debate'))
    and q.tier <> 'adult'
    and not exists (select 1 from public.daily_question_log dl where dl.question_id = q.id)
  order by q.valid_from desc nulls last, q.created_at desc
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 2: evergreen, not daily in the last 60 days.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and public.daily_lane_for_topic(q.topic) = p_lane
    and q.valid_until is null
    and (q.valid_from is null or q.valid_from <= p_today)
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null
    and q.submitted_by_user_id is null
    and (q.category is null or q.category not in ('profile', 'community', 'debate'))
    and q.tier <> 'adult'
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 60
    )
  order by q.is_new desc, random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 3: evergreen, repeat block relaxed.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and public.daily_lane_for_topic(q.topic) = p_lane
    and q.valid_until is null
    and (q.valid_from is null or q.valid_from <= p_today)
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null
    and q.submitted_by_user_id is null
    and (q.category is null or q.category not in ('profile', 'community', 'debate'))
    and q.tier <> 'adult'
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 4: the lane is empty — general Meinung pool.
  return public._pick_daily_fallback_candidate(
    p_today,
    array['hot_take', 'judgment', 'dilemma', 'persuade', 'prediction',
          'hypothetical', 'superlative', 'perspective']::public.question_type[]);
end;
$$;

-- Which rule fills a slot. 3 cards: the three type groups of
-- daily_slot_groups.sql, unchanged. 5 cards: lanes 1-3, then Meinung (every
-- type but the personal two), then Story (confession, memory).
create or replace function public._daily_candidate_for_slot(p_today date, p_slot smallint, p_count smallint)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if p_count = 5 then
    if p_slot between 1 and 3 then
      return public._pick_daily_lane_candidate(p_today, p_slot);
    elsif p_slot = 4 then
      return public._pick_daily_fallback_candidate(p_today,
        array['hot_take', 'judgment', 'dilemma', 'persuade', 'prediction',
              'hypothetical', 'superlative', 'perspective']::public.question_type[]);
    elsif p_slot = 5 then
      return public._pick_daily_fallback_candidate(p_today, array['confession', 'memory']::public.question_type[]);
    end if;
    return null;
  end if;
  return public._pick_daily_fallback_candidate(p_today, case p_slot
    when 1 then array['hot_take', 'judgment', 'dilemma', 'persuade', 'prediction']::public.question_type[]
    when 2 then array['hypothetical', 'superlative', 'perspective']::public.question_type[]
    when 3 then array['confession', 'memory']::public.question_type[]
  end);
end;
$$;

-- ============================================================
-- 7. Daily fill + admin publishing on 3 or 5 slots
-- ============================================================
-- Same branches as daily_slot_groups.sql (published today -> leave;
-- admin-staged, unconfirmed -> publish as-is; stale/empty -> demote + pick),
-- for every slot of the current day size. Before picking, current
-- questions past their last day are switched off and pending drafts past
-- their window are marked 'expired'.
create or replace function public.ensure_daily_questions()
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := current_date;
  v_count smallint := public.daily_slot_count();
  v_published_count int;
  v_slot smallint;
  v_occupant record;
  v_occupant_found boolean;
  v_candidate_id uuid;
begin
  select count(*) into v_published_count
  from public.questions
  where is_daily = true and daily_slot between 1 and v_count and daily_date = v_today;

  if v_published_count >= v_count then
    return;
  end if;

  -- Serialize concurrent callers (two players opening a fresh Heute at
  -- once) so they never fill the same slot twice.
  perform pg_advisory_xact_lock(hashtext('ensure_daily_questions'));

  update public.questions
  set is_active = false
  where is_active = true and is_daily = false
    and valid_until is not null and valid_until < v_today;

  update public.world_question_drafts
  set status = 'expired'
  where status = 'pending' and valid_until is not null and valid_until < v_today;

  for v_slot in 1..v_count loop
    select q.id, q.daily_date into v_occupant
    from public.questions q
    where q.is_daily = true and q.daily_slot = v_slot
    limit 1;
    v_occupant_found := found;

    if v_occupant_found and v_occupant.daily_date = v_today then
      continue;
    end if;

    if v_occupant_found and v_occupant.daily_date is null then
      -- Admin-staged pick, not yet confirmed — published as-is.
      update public.questions set daily_date = v_today where id = v_occupant.id;
      continue;
    end if;

    if v_occupant_found then
      update public.questions
      set is_daily = false, daily_date = null, daily_slot = null, source = null
      where id = v_occupant.id;
    end if;

    -- (an integer FOR loop variable is always integer, whatever v_slot is declared as)
    v_candidate_id := public._daily_candidate_for_slot(v_today, v_slot::smallint, v_count);
    if v_candidate_id is not null then
      update public.questions
      set is_daily = true, daily_slot = v_slot, daily_date = v_today, source = 'auto'
      where id = v_candidate_id;
    end if;
  end loop;
end;
$$;

-- Same as daily_fallback.sql's version; the slot range follows the switch.
create or replace function public.admin_set_daily_slot(p_slot smallint, question_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_count smallint := public.daily_slot_count();
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  if p_slot is null or p_slot < 1 or p_slot > v_count then
    raise exception 'Invalid daily slot: %', p_slot;
  end if;

  update public.questions
  set is_daily = false,
      daily_date = null,
      daily_slot = null,
      source = null
  where is_daily = true and daily_slot = p_slot;

  update public.questions
  set is_daily = true,
      daily_date = null,
      daily_slot = p_slot,
      source = 'admin'
  where id = question_id;
end;
$$;

-- Same as daily_confirm.sql's version: all slots of the day or nothing.
create or replace function public.admin_confirm_daily_questions()
returns date language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_count smallint := public.daily_slot_count();
  filled_slots int;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  select count(*) into filled_slots
  from public.questions
  where is_daily = true and daily_slot between 1 and v_count;

  if filled_slots < v_count then
    raise exception 'All % daily slots must be picked before confirming (found %)', v_count, filled_slots;
  end if;

  update public.questions
  set daily_date = current_date
  where is_daily = true and daily_slot between 1 and v_count;

  return current_date;
end;
$$;

-- The switch. Moves today's questions with it (never drops one that is
-- still on a card), then fills what's empty.
create or replace function public.admin_set_daily_slot_count(p_count smallint)
returns smallint language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_old smallint := public.daily_slot_count();
  v_ids uuid[];
  v_slots smallint[];
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  if p_count is null or p_count not in (3, 5) then
    raise exception 'Invalid daily slot count: % (3 or 5)', p_count using errcode = '22023';
  end if;
  if p_count = v_old then
    return v_old;
  end if;

  perform pg_advisory_xact_lock(hashtext('ensure_daily_questions'));

  if p_count = 5 then
    -- 3 -> 5: 1 Global/Diskussion -> 4 Meinung, 2 Fun -> 3, 3 Persönlich -> 5 Story.
    select array_agg(q.id order by q.daily_slot), array_agg(q.daily_slot order by q.daily_slot)
      into v_ids, v_slots
    from public.questions q where q.is_daily = true and q.daily_slot between 1 and 3;
    if v_ids is not null then
      -- Two steps: a single remapping UPDATE could collide on
      -- questions_one_per_daily_slot halfway through (2 -> 3 while 3 is
      -- still 3); NULL slots never collide.
      update public.questions set daily_slot = null where id = any(v_ids);
      update public.questions q
      set daily_slot = case m.old_slot when 1 then 4 when 2 then 3 when 3 then 5 end
      from unnest(v_ids, v_slots) as m(id, old_slot)
      where q.id = m.id;
    end if;
  else
    -- 5 -> 3: cards 1/2 leave today; 4 -> 1, 3 -> 2, 5 -> 3.
    update public.questions
    set is_daily = false, daily_date = null, daily_slot = null, source = null
    where is_daily = true and daily_slot in (1, 2);
    select array_agg(q.id order by q.daily_slot), array_agg(q.daily_slot order by q.daily_slot)
      into v_ids, v_slots
    from public.questions q where q.is_daily = true and q.daily_slot between 3 and 5;
    if v_ids is not null then
      update public.questions set daily_slot = null where id = any(v_ids);
      update public.questions q
      set daily_slot = case m.old_slot when 4 then 1 when 3 then 2 when 5 then 3 end
      from unnest(v_ids, v_slots) as m(id, old_slot)
      where q.id = m.id;
    end if;
  end if;

  insert into public.app_settings (key, value, updated_at, updated_by)
  values ('daily_slot_count', to_jsonb(p_count::int), now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  perform public.ensure_daily_questions();
  return p_count;
end;
$$;

-- The admin 🎲 for one slot: same rule as the automatic fill, nothing
-- published (the admin stages the result with admin_set_daily_slot).
create or replace function public.admin_pick_daily_candidate(p_slot smallint)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_count smallint := public.daily_slot_count();
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  if p_slot is null or p_slot < 1 or p_slot > v_count then
    raise exception 'Invalid daily slot: %', p_slot using errcode = '22023';
  end if;
  return public._daily_candidate_for_slot(current_date, p_slot, v_count);
end;
$$;

-- ============================================================
-- 8. KI-Vorschläge: review + manual current questions (admins only)
-- ============================================================
create or replace function public.admin_list_world_drafts(p_status text default 'pending', p_limit int default 50)
returns setof public.world_question_drafts language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  return query
    select d.* from public.world_question_drafts d
    where p_status is null or d.status = p_status
    order by d.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

create or replace function public.admin_count_world_drafts()
returns integer language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  return (select count(*)::int from public.world_question_drafts d
          where d.status = 'pending' and (d.valid_until is null or d.valid_until >= current_date));
end;
$$;

-- Category for a new current question: lane 1 'world'; sport keeps the
-- Party arena 'sport'; everything else the general pool's 'general'.
create or replace function public._world_category_for_topic(p_topic text)
returns text language sql immutable
as $$
  select case
    when public.daily_lane_for_topic(p_topic) = 1 then 'world'
    when p_topic = 'sport' then 'sport'
    else 'general'
  end;
$$;

-- p_action 'approve' (optional edits in p_fields: text_de/ar/en,
-- context_de/ar/en, answer_options (json array or null), topic,
-- question_type, valid_from, valid_until) -> creates the question, returns
-- its id. 'reject' (p_fields.note) -> returns null.
create or replace function public.admin_review_world_draft(
  p_draft_id uuid,
  p_action text,
  p_fields jsonb default '{}'::jsonb
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  d public.world_question_drafts%rowtype;
  f jsonb := coalesce(p_fields, '{}'::jsonb);
  v_qid uuid;
  v_topic text;
  v_type public.question_type;
  v_options jsonb;
  v_from date;
  v_until date;
  v_text_de text; v_text_ar text; v_text_en text;
  v_ctx_de text; v_ctx_ar text; v_ctx_en text;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('approve', 'reject') then
    raise exception 'Invalid action: %', p_action using errcode = '22023';
  end if;

  select * into d from public.world_question_drafts where id = p_draft_id for update;
  if not found then
    raise exception 'Draft not found' using errcode = 'P0002';
  end if;
  if d.status <> 'pending' then
    raise exception 'Draft already %', d.status using errcode = '55000';
  end if;

  if p_action = 'reject' then
    update public.world_question_drafts
    set status = 'rejected', reviewed_at = now(), reviewed_by = auth.uid(),
        review_note = nullif(btrim(f ->> 'note'), '')
    where id = d.id;
    return null;
  end if;

  v_text_de := coalesce(nullif(btrim(f ->> 'text_de'), ''), d.text_de);
  v_text_ar := coalesce(nullif(btrim(f ->> 'text_ar'), ''), d.text_ar);
  v_text_en := coalesce(nullif(btrim(f ->> 'text_en'), ''), d.text_en);
  v_ctx_de := case when f ? 'context_de' then nullif(btrim(f ->> 'context_de'), '') else d.context_de end;
  v_ctx_ar := case when f ? 'context_ar' then nullif(btrim(f ->> 'context_ar'), '') else d.context_ar end;
  v_ctx_en := case when f ? 'context_en' then nullif(btrim(f ->> 'context_en'), '') else d.context_en end;
  v_options := case when f ? 'answer_options' then nullif(f -> 'answer_options', 'null'::jsonb) else d.answer_options end;
  v_topic := coalesce(nullif(btrim(f ->> 'topic'), ''), d.topic);
  v_type := coalesce(nullif(btrim(f ->> 'question_type'), '')::public.question_type, d.question_type);
  v_from := coalesce(nullif(f ->> 'valid_from', '')::date, d.valid_from, current_date + 1);
  v_until := coalesce(nullif(f ->> 'valid_until', '')::date, d.valid_until, v_from + 2);

  if public.daily_lane_for_topic(v_topic) is null then
    raise exception 'Invalid topic: %', v_topic using errcode = '22023';
  end if;
  if v_until < current_date then
    raise exception 'Draft window is already over (%)', v_until using errcode = '22023';
  end if;
  if v_from > v_until then
    raise exception 'valid_from after valid_until' using errcode = '22023';
  end if;
  if not public.is_valid_answer_options(v_options) then
    raise exception 'Invalid answer options' using errcode = '22023';
  end if;

  insert into public.questions (
    text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily,
    question_type, topic, valid_from, valid_until,
    news_context_de, news_context_ar, news_context_en, news_source_name, news_source_url,
    content_key, answer_options
  ) values (
    v_text_de, v_text_ar, v_text_en, 'standard', public._world_category_for_topic(v_topic), true, true, false,
    v_type, v_topic, v_from, v_until,
    v_ctx_de, v_ctx_ar, v_ctx_en, d.source_name, d.source_url,
    d.content_key, v_options
  )
  returning id into v_qid;

  update public.world_question_drafts
  set status = 'approved', reviewed_at = now(), reviewed_by = auth.uid(), question_id = v_qid,
      text_de = v_text_de, text_ar = v_text_ar, text_en = v_text_en,
      context_de = v_ctx_de, context_ar = v_ctx_ar, context_en = v_ctx_en,
      answer_options = v_options, topic = v_topic, question_type = v_type,
      valid_from = v_from, valid_until = v_until
  where id = d.id;

  return v_qid;
end;
$$;

-- A current question written by hand. Required: topic (lane 1-3),
-- text_de/ar/en. Optional: question_type (hot_take), answer_options,
-- context_de/ar/en, source_name, source_url, valid_from (today),
-- valid_until (valid_from + 2).
create or replace function public.admin_create_world_question(p_fields jsonb)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  f jsonb := coalesce(p_fields, '{}'::jsonb);
  v_qid uuid;
  v_topic text := nullif(btrim(f ->> 'topic'), '');
  v_from date := coalesce(nullif(f ->> 'valid_from', '')::date, current_date);
  v_until date;
  v_options jsonb := nullif(f -> 'answer_options', 'null'::jsonb);
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only' using errcode = '42501';
  end if;
  v_until := coalesce(nullif(f ->> 'valid_until', '')::date, v_from + 2);
  if public.daily_lane_for_topic(v_topic) is null then
    raise exception 'Invalid topic: %', v_topic using errcode = '22023';
  end if;
  if coalesce(char_length(btrim(f ->> 'text_de')), 0) < 5
     or coalesce(char_length(btrim(f ->> 'text_ar')), 0) < 5
     or coalesce(char_length(btrim(f ->> 'text_en')), 0) < 5 then
    raise exception 'text_de, text_ar and text_en are required' using errcode = '22023';
  end if;
  if v_from > v_until or v_until < current_date then
    raise exception 'Invalid window % - %', v_from, v_until using errcode = '22023';
  end if;
  if not public.is_valid_answer_options(v_options) then
    raise exception 'Invalid answer options' using errcode = '22023';
  end if;

  insert into public.questions (
    text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily,
    question_type, topic, valid_from, valid_until,
    news_context_de, news_context_ar, news_context_en, news_source_name, news_source_url,
    content_key, answer_options
  ) values (
    btrim(f ->> 'text_de'), btrim(f ->> 'text_ar'), btrim(f ->> 'text_en'), 'standard',
    public._world_category_for_topic(v_topic), false, true, false,
    coalesce(nullif(btrim(f ->> 'question_type'), '')::public.question_type, 'hot_take'::public.question_type),
    v_topic, v_from, v_until,
    nullif(btrim(f ->> 'context_de'), ''), nullif(btrim(f ->> 'context_ar'), ''), nullif(btrim(f ->> 'context_en'), ''),
    nullif(btrim(f ->> 'source_name'), ''), nullif(btrim(f ->> 'source_url'), ''),
    'admin:' || gen_random_uuid()::text, v_options
  )
  returning id into v_qid;
  return v_qid;
end;
$$;

-- ============================================================
-- 9. Results: votes per option ("So sieht's die Welt")
-- ============================================================
-- Only today's publication when the day is known and answers.daily_date
-- exists (daily_answer_publication.sql); otherwise every daily answer to
-- the question. Never Party/room answers, Profile answers or hidden ones.
create or replace function public.get_daily_choice_split(p_question_id uuid, p_daily_date date default null)
returns table (choice smallint, votes integer)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if p_daily_date is not null and exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.answers'::regclass and a.attname = 'daily_date' and not a.attisdropped
  ) then
    return query
      select a.choice, count(*)::int
      from public.answers a
      where a.question_id = p_question_id
        and a.room_id is null
        and a.is_profile_question = false
        and a.is_flagged = false
        and a.choice is not null
        and a.daily_date = p_daily_date
      group by a.choice
      order by a.choice;
  else
    return query
      select a.choice, count(*)::int
      from public.answers a
      where a.question_id = p_question_id
        and a.room_id is null
        and a.is_profile_question = false
        and a.is_flagged = false
        and a.choice is not null
      group by a.choice
      order by a.choice;
  end if;
end;
$$;

-- ============================================================
-- 10. Rights
-- ============================================================
-- Internal helpers: no direct client access (Supabase's default
-- privileges grant EXECUTE to anon/authenticated on every new function —
-- "revoke from public" alone leaves them in, see daily_picker_exclusions
-- .sql). Admin RPCs: authenticated (is_admin() is checked inside).
-- Client RPCs: get_daily_choice_split, ensure_daily_questions (as before).
do $$
declare
  v_fn text;
  v_internal text[] := array[
    'public._pick_daily_fallback_candidate(date, public.question_type[])',
    'public._pick_daily_lane_candidate(date, smallint)',
    'public._daily_candidate_for_slot(date, smallint, smallint)',
    'public.enforce_answer_choice()',
    'public.log_daily_question_use()'];
  v_admin text[] := array[
    'public.admin_set_daily_slot(smallint, uuid)',
    'public.admin_confirm_daily_questions()',
    'public.admin_set_daily_slot_count(smallint)',
    'public.admin_pick_daily_candidate(smallint)',
    'public.admin_list_world_drafts(text, integer)',
    'public.admin_count_world_drafts()',
    'public.admin_review_world_draft(uuid, text, jsonb)',
    'public.admin_create_world_question(jsonb)'];
  v_client text[] := array[
    'public.ensure_daily_questions()',
    'public.get_daily_choice_split(uuid, date)'];
begin
  foreach v_fn in array v_internal || v_admin || v_client loop
    execute format('revoke all on function %s from public', v_fn);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', v_fn);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('revoke all on function %s from authenticated', v_fn);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    foreach v_fn in array v_admin || v_client loop
      execute format('grant execute on function %s to authenticated', v_fn);
    end loop;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    foreach v_fn in array v_client loop
      execute format('grant execute on function %s to anon', v_fn);
    end loop;
  end if;
end;
$$;

-- The real caller of the internal pickers must still reach them (both are
-- SECURITY DEFINER, checked against the owner).
do $$
declare
  v_owner oid := (select p.proowner from pg_proc p where p.oid = to_regprocedure('public.ensure_daily_questions()'));
begin
  if not has_function_privilege(v_owner, to_regprocedure('public._daily_candidate_for_slot(date, smallint, smallint)'), 'execute')
     or not has_function_privilege(v_owner, to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])'), 'execute') then
    raise exception 'daily_five: the owner of ensure_daily_questions() cannot execute the pickers';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_function_privilege('anon', to_regprocedure('public._pick_daily_lane_candidate(date, smallint)'), 'execute') then
    raise exception 'daily_five: anon can still execute an internal picker';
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
  select 1 as nr, 'Schalter angelegt (Karten pro Tag = 3 oder 5)'::text as pruefung,
    public.daily_slot_count() in (3, 5) as ok
  union all
  select 2, 'Neue Fragen-Spalten: Thema, Zeitraum, Kontext, Quelle, Antwortoptionen',
    (select count(*) = 10 from pg_attribute a where a.attrelid = 'public.questions'::regclass and not a.attisdropped
       and a.attname in ('topic', 'valid_from', 'valid_until', 'news_context_de', 'news_context_ar', 'news_context_en',
                         'news_source_name', 'news_source_url', 'content_key', 'answer_options'))
  union all
  select 3, 'Tagesfragen-Plätze 1–5 erlaubt',
    coalesce((select pg_get_constraintdef(c.oid) like '%daily_slot%5%' from pg_constraint c
              where c.conrelid = 'public.questions'::regclass and c.conname = 'questions_daily_slot_check'), false)
  union all
  select 4, 'answers.choice + Prüf-Trigger',
    exists (select 1 from pg_attribute a where a.attrelid = 'public.answers'::regclass and a.attname = 'choice' and not a.attisdropped)
    and exists (select 1 from pg_trigger t where t.tgrelid = 'public.answers'::regclass and t.tgname = 'enforce_answer_choice' and not t.tgisinternal)
  union all
  select 5, 'KI-Vorschläge: Tabelle gesperrt (RLS an, keine Client-Rechte)',
    coalesce((select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.world_question_drafts')), false)
    and not has_table_privilege('authenticated', 'public.world_question_drafts', 'SELECT')
    and not has_table_privilege('anon', 'public.world_question_drafts', 'SELECT')
  union all
  select 6, 'Interne Auswahl-Funktionen nicht von außen aufrufbar',
    not has_function_privilege('anon', to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])'), 'EXECUTE')
    and not has_function_privilege('authenticated', to_regprocedure('public._pick_daily_lane_candidate(date, smallint)'), 'EXECUTE')
    and not has_function_privilege('authenticated', to_regprocedure('public._daily_candidate_for_slot(date, smallint, smallint)'), 'EXECUTE')
  union all
  select 7, 'Admin-Funktionen nur für angemeldete (Admin-Prüfung innen)',
    has_function_privilege('authenticated', to_regprocedure('public.admin_set_daily_slot_count(smallint)'), 'EXECUTE')
    and not has_function_privilege('anon', to_regprocedure('public.admin_set_daily_slot_count(smallint)'), 'EXECUTE')
    and not has_function_privilege('anon', to_regprocedure('public.admin_review_world_draft(uuid, text, jsonb)'), 'EXECUTE')
  union all
  select 8, 'Heute-Funktionen für die App aufrufbar',
    has_function_privilege('anon', to_regprocedure('public.ensure_daily_questions()'), 'EXECUTE')
    and has_function_privilege('authenticated', to_regprocedure('public.get_daily_choice_split(uuid, date)'), 'EXECUTE')
    and has_function_privilege('anon', to_regprocedure('public.get_app_config()'), 'EXECUTE')
  union all
  select 9, 'Probelauf: Auswahl für alle 5 Karten liefert eine Frage',
    public._pick_daily_lane_candidate(current_date, 1::smallint) is not null
    and public._pick_daily_lane_candidate(current_date, 2::smallint) is not null
    and public._pick_daily_lane_candidate(current_date, 3::smallint) is not null
    and public._daily_candidate_for_slot(current_date, 4::smallint, 5::smallint) is not null
    and public._daily_candidate_for_slot(current_date, 5::smallint, 5::smallint) is not null
) checks
order by nr;
