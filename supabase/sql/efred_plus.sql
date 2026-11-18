-- supabase/sql/efred_plus.sql
-- EFRED Plus (subscription): who is a subscriber, the companion looks
-- subscribers can set, and the Plus statistics.
--
-- Changes to existing behaviour (both approved 15 Nov 2026):
--   - streak: members get one forgiven day per month (record_answer_stats)
--   - questions: 14 new questions in a Plus deck (not in the mixed pool,
--     not in Heute)
-- XP, answers, the feed ranking and all existing questions stay as they are.
-- users.subscription (old, unused column) is NOT touched.
--
-- Pieces:
--   plus_entitlements      one row per subscriber, written ONLY by the
--                          Edge Function revenuecat-webhook (service role)
--   is_plus(uuid)          true while the subscription is active
--   get_plus_status()      own status for the app (plus, founder, expiry,
--                          look trial)
--   companion_looks        skin / aura / outfit / name colour per player
--   set_companion_look()   only for subscribers or during a 24 h look trial
--   get_companion_look()   anyone may read a player's look; it is only
--                          returned while that player has Plus (or a trial),
--                          so an expired subscription falls back to default
--   claim_look_trial()     24 h "try the looks" pass after a rewarded ad,
--                          at most once every 20 hours. The app calls it
--                          after the ad; it is not verified against the ad
--                          network (worst case: someone gets a cosmetic
--                          preview without watching).
--   get_plus_stats()       extended statistics, subscribers only
--   Streak-Schutz          one missed day per month is forgiven for members
--                          (replaces record_answer_stats(), see below)
--   plus_decks             Plus-first card decks + the first deck
--                          "Nachtgespräche" (14 questions, please read them)
--   plus_room_styles       colour + greeting for rooms a member hosts
--   plus_grants            Plus as a gift from an admin; admins themselves
--                          always have Plus. admin_grant_plus /
--                          admin_revoke_plus / admin_list_plus for the
--                          admin screen (app/admin-plus.tsx)
--
-- Founder: everyone whose first purchase is before 1 Jul 2027 keeps the
-- founder mark for as long as they are subscribed (change the date in
-- plus_founder_cutoff() if you want another window).
--
-- Run in the Supabase SQL editor (idempotent, one transaction), then:
--   npx supabase secrets set REVENUECAT_WEBHOOK_AUTH=<long random text>
--   npx supabase functions deploy revenuecat-webhook --no-verify-jwt
--   npx supabase functions deploy room-actions      (deck check for hosts)
--
-- Give yourself Plus for testing (replace the username):
--   insert into public.plus_entitlements (user_id, active, product_id, store, period_type, first_purchased_at)
--   select id, true, 'manual_test', 'MANUAL', 'PROMOTIONAL', now() from public.users where username = 'your_username'
--   on conflict (user_id) do update set active = true, expires_at = null;
-- Remove again:  delete from public.plus_entitlements where store = 'MANUAL';

begin;

do $pre$
declare
  v_missing text[] := '{}';
begin
  if to_regprocedure('public.check_comment_text(text)') is null then v_missing := v_missing || 'public.check_comment_text(text) (comments.sql)'; end if;
  if to_regprocedure('public.record_answer_stats()') is null then v_missing := v_missing || 'public.record_answer_stats() (record_answer_stats_rpc.sql)'; end if;
  if to_regclass('public.rooms') is null then v_missing := v_missing || 'public.rooms (party_rooms.sql)'; end if;
  if to_regclass('public.admin_flags') is null or to_regprocedure('public.is_admin()') is null then v_missing := v_missing || 'public.admin_flags / is_admin() (admin_setup.sql)'; end if;
  if array_length(v_missing, 1) > 0 then
    raise exception 'efred_plus.sql needs first: %', array_to_string(v_missing, ', ');
  end if;
end
$pre$;

create table if not exists public.plus_entitlements (
  user_id            uuid primary key references public.users(id) on delete cascade,
  active             boolean not null default false,
  product_id         text,
  store              text,
  period_type        text,
  expires_at         timestamptz,
  will_renew         boolean not null default true,
  first_purchased_at timestamptz,
  last_event         text,
  last_event_at      timestamptz,
  updated_at         timestamptz not null default now()
);
alter table public.plus_entitlements enable row level security;
-- No policies: read through the functions below, written by service role.

-- Plus without a purchase: granted by an admin (friends, creators,
-- testers). expires_at null = until revoked. Kept apart from
-- plus_entitlements so store events never touch a gift.
create table if not exists public.plus_grants (
  user_id    uuid primary key references public.users(id) on delete cascade,
  granted_by uuid references public.users(id) on delete set null,
  expires_at timestamptz,
  note       text check (note is null or char_length(note) <= 120),
  created_at timestamptz not null default now()
);
alter table public.plus_grants enable row level security;

create or replace function public.plus_founder_cutoff()
returns timestamptz language sql immutable
as $$ select timestamptz '2027-07-01 00:00:00+00' $$;

create or replace function public.is_plus(p_user uuid default auth.uid())
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  -- a running subscription, a gift from an admin, or being an admin
  select exists (
    select 1 from public.plus_entitlements e
    where e.user_id = p_user and e.active
      and (e.expires_at is null or e.expires_at > now())
  ) or exists (
    select 1 from public.plus_grants g
    where g.user_id = p_user and (g.expires_at is null or g.expires_at > now())
  ) or exists (
    select 1 from public.admin_flags f where f.user_id = p_user and f.is_admin
  );
$$;
revoke all on function public.is_plus(uuid) from public;
grant execute on function public.is_plus(uuid) to anon, authenticated, service_role;

-- ── Webhook only: apply one RevenueCat event ─────────────────
-- Older events than the last applied one are ignored (webhooks can arrive
-- out of order). Returns 'applied' | 'stale' | 'unknown_user'.
create or replace function public.plus_apply_event(
  p_user uuid, p_event text, p_event_at timestamptz, p_active boolean,
  p_product text, p_store text, p_period text, p_expires timestamptz, p_will_renew boolean
)
returns text
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_last timestamptz;
begin
  if not exists (select 1 from public.users u where u.id = p_user) then return 'unknown_user'; end if;
  select e.last_event_at into v_last from public.plus_entitlements e where e.user_id = p_user for update;
  if v_last is not null and p_event_at < v_last then return 'stale'; end if;

  insert into public.plus_entitlements as e
    (user_id, active, product_id, store, period_type, expires_at, will_renew, first_purchased_at, last_event, last_event_at, updated_at)
  values
    (p_user, p_active, p_product, p_store, p_period, p_expires, p_will_renew,
     case when p_active then p_event_at end, p_event, p_event_at, now())
  on conflict (user_id) do update set
    active             = excluded.active,
    product_id         = coalesce(excluded.product_id, e.product_id),
    store              = coalesce(excluded.store, e.store),
    period_type        = coalesce(excluded.period_type, e.period_type),
    expires_at         = coalesce(excluded.expires_at, e.expires_at),
    will_renew         = excluded.will_renew,
    first_purchased_at = coalesce(e.first_purchased_at, excluded.first_purchased_at),
    last_event         = excluded.last_event,
    last_event_at      = excluded.last_event_at,
    updated_at         = now();
  return 'applied';
end;
$$;
revoke all on function public.plus_apply_event(uuid, text, timestamptz, boolean, text, text, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.plus_apply_event(uuid, text, timestamptz, boolean, text, text, text, timestamptz, boolean) to service_role;

-- ── Looks ────────────────────────────────────────────────────
create table if not exists public.companion_looks (
  user_id    uuid primary key references public.users(id) on delete cascade,
  aura       text check (aura   is null or aura   in ('gold','rose','ice','emerald','violet','ember','moon')),
  emblem     text check (emblem is null or emblem in ('crown','shades','tophat','star','flower','headset','moon','diamond')),
  frame      text check (frame  is null or frame  in ('gold','aurora','sunset','ocean')),
  updated_at timestamptz not null default now()
);
alter table public.companion_looks enable row level security;
-- Skins (whole-figure looks) came after the first version of this file.
alter table public.companion_looks
  add column if not exists skin text check (skin is null or skin in ('gold','kosmos','frost','midnight','neon','sakura','prisma'));

create table if not exists public.look_trials (
  user_id    uuid primary key references public.users(id) on delete cascade,
  expires_at timestamptz not null,
  claimed_at timestamptz not null default now()
);
alter table public.look_trials enable row level security;

create or replace function public.has_look_access(p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select public.is_plus(p_user)
      or exists (select 1 from public.look_trials t where t.user_id = p_user and t.expires_at > now());
$$;
revoke all on function public.has_look_access(uuid) from public, anon, authenticated;

create or replace function public.get_plus_status()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'plus', public.is_plus(auth.uid()),
    'founder', coalesce((select e.first_purchased_at < public.plus_founder_cutoff() and public.is_plus(auth.uid())
                         from public.plus_entitlements e where e.user_id = auth.uid()), false),
    'expires_at', (select e.expires_at from public.plus_entitlements e where e.user_id = auth.uid() and e.active),
    'will_renew', coalesce((select e.will_renew from public.plus_entitlements e where e.user_id = auth.uid() and e.active), false),
    'look_trial_until', (select t.expires_at from public.look_trials t where t.user_id = auth.uid() and t.expires_at > now())
  );
$$;
revoke all on function public.get_plus_status() from public, anon;
grant execute on function public.get_plus_status() to authenticated;

drop function if exists public.set_companion_look(text, text, text);
create or replace function public.set_companion_look(p_skin text, p_aura text, p_emblem text, p_frame text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  if not public.has_look_access(v_uid) then raise exception 'plus_required' using errcode = '42501'; end if;
  insert into public.companion_looks (user_id, skin, aura, emblem, frame)
  values (v_uid, nullif(p_skin, ''), nullif(p_aura, ''), nullif(p_emblem, ''), nullif(p_frame, ''))
  on conflict (user_id) do update
    set skin = excluded.skin, aura = excluded.aura, emblem = excluded.emblem, frame = excluded.frame, updated_at = now();
  return true;
exception when check_violation then
  raise exception 'bad_look' using errcode = '22023';
end;
$$;
revoke all on function public.set_companion_look(text, text, text, text) from public, anon;
grant execute on function public.set_companion_look(text, text, text, text) to authenticated;

create or replace function public.get_companion_look(p_user uuid)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'plus', public.is_plus(p_user),
    'founder', coalesce((select e.first_purchased_at < public.plus_founder_cutoff() and public.is_plus(p_user)
                         from public.plus_entitlements e where e.user_id = p_user), false),
    'skin',   case when public.has_look_access(p_user) then (select l.skin   from public.companion_looks l where l.user_id = p_user) end,
    'aura',   case when public.has_look_access(p_user) then (select l.aura   from public.companion_looks l where l.user_id = p_user) end,
    'emblem', case when public.has_look_access(p_user) then (select l.emblem from public.companion_looks l where l.user_id = p_user) end,
    'frame',  case when public.has_look_access(p_user) then (select l.frame  from public.companion_looks l where l.user_id = p_user) end
  );
$$;
revoke all on function public.get_companion_look(uuid) from public;
grant execute on function public.get_companion_look(uuid) to anon, authenticated;

create or replace function public.claim_look_trial()
returns timestamptz
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_until timestamptz := now() + interval '24 hours';
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  if exists (select 1 from public.look_trials t where t.user_id = v_uid and t.claimed_at > now() - interval '20 hours') then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  insert into public.look_trials (user_id, expires_at, claimed_at) values (v_uid, v_until, now())
  on conflict (user_id) do update set expires_at = excluded.expires_at, claimed_at = now();
  return v_until;
end;
$$;
revoke all on function public.claim_look_trial() from public, anon;
grant execute on function public.claim_look_trial() to authenticated;

-- ── Plus statistics (own data only) ──────────────────────────
-- p_tz_minutes: the phone's offset from UTC in minutes (Dubai = 240), so
-- "best hour" and weekdays are in the player's own time.
create or replace function public.get_plus_stats(p_tz_minutes integer default 0)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_tz interval := make_interval(mins => greatest(-840, least(840, coalesce(p_tz_minutes, 0))));
  v_out jsonb;
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  if not public.is_plus(v_uid) then raise exception 'plus_required' using errcode = '42501'; end if;

  with mine as (
    select a.id, a.text, a.created_at + v_tz as local_at, a.vote_count, a.is_winner, a.language::text as language,
           a.room_id, q.category
    from public.answers a
    left join public.questions q on q.id = a.question_id
    where a.user_id = v_uid and not a.is_flagged
  ),
  days as (select distinct local_at::date as d from mine),
  runs as (select d, d - (row_number() over (order by d))::int as grp from days),
  rx as (
    select r.emoji, count(*)::int as n
    from public.reactions r join mine m on m.id = r.answer_id
    where r.user_id is distinct from v_uid
    group by r.emoji
  ),
  rx_per_answer as (
    select m.id, count(r.id)::int as n
    from mine m left join public.reactions r on r.answer_id = m.id and r.user_id is distinct from v_uid
    group by m.id
  ),
  weeks as (
    select g::date as week_start
    from generate_series(date_trunc('week', (now() + v_tz))::date - 77, date_trunc('week', (now() + v_tz))::date, interval '7 days') g
  )
  select jsonb_build_object(
    'answers', (select count(*) from mine),
    'active_days', (select count(*) from days),
    'longest_streak', coalesce((select max(c) from (select count(*)::int as c from runs group by grp) x), 0),
    'votes_received', coalesce((select sum(vote_count) from mine), 0),
    'wins', (select count(*) from mine where is_winner),
    'room_answers', (select count(*) from mine where room_id is not null),
    'reactions_received', coalesce((select sum(n) from rx), 0),
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('emoji', emoji, 'n', n) order by n desc) from (select * from rx order by n desc limit 6) t), '[]'::jsonb),
    'best_hour', (select extract(hour from local_at)::int from mine group by 1 order by count(*) desc, 1 limit 1),
    'weekdays', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'n', n) order by dow)
                 from (select extract(isodow from local_at)::int as dow, count(*)::int as n from mine group by 1) t), '[]'::jsonb),
    'weeks', (select jsonb_agg(jsonb_build_object('start', w.week_start, 'n',
                 (select count(*) from mine m where m.local_at::date >= w.week_start and m.local_at::date < w.week_start + 7)) order by w.week_start)
              from weeks w),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'n', n) order by n desc)
                   from (select category, count(*)::int as n from mine where category is not null group by 1 order by 2 desc limit 5) t), '[]'::jsonb),
    'languages', coalesce((select jsonb_agg(jsonb_build_object('language', language, 'n', n) order by n desc)
                  from (select language, count(*)::int as n from mine group by 1) t), '[]'::jsonb),
    'top_answer', (select jsonb_build_object('text', left(m.text, 280), 'votes', m.vote_count, 'reactions', p.n)
                   from mine m join rx_per_answer p on p.id = m.id
                   where m.vote_count + p.n > 0
                   order by m.vote_count + p.n desc, m.local_at desc limit 1),
    'xp_percentile', (select case when count(*) < 20 then null
                             else round(100.0 * count(*) filter (where u.xp < me.xp) / count(*))::int end
                      from public.users u, (select xp from public.users where id = v_uid) me)
  ) into v_out;
  return v_out;
end;
$$;
revoke all on function public.get_plus_stats(integer) from public, anon;
grant execute on function public.get_plus_stats(integer) to authenticated;

-- ═════════════════════════════════════════════════════════════
-- Streak-Schutz: once per calendar month a Plus member may miss ONE day
-- without losing the streak. Applied when they answer again.
-- This REPLACES record_answer_stats() (record_answer_stats_rpc.sql): for
-- everyone without Plus, and for members who already used this month's
-- save, it behaves exactly as before.
-- ═════════════════════════════════════════════════════════════
create table if not exists public.plus_streak_saves (
  user_id    uuid not null references public.users(id) on delete cascade,
  month      date not null,
  used_on    date not null default current_date,
  missed_day date not null,
  primary key (user_id, month)
);
alter table public.plus_streak_saves enable row level security;

create or replace function public.streak_save_available(p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select public.is_plus(p_user)
     and not exists (select 1 from public.plus_streak_saves s
                     where s.user_id = p_user and s.month = date_trunc('month', current_date)::date);
$$;
revoke all on function public.streak_save_available(uuid) from public, anon, authenticated;

create or replace function public.record_answer_stats()
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_last date;
  v_days integer;
  v_saved boolean := false;
begin
  if v_uid is null then return; end if;
  select u.streak_last, u.streak_days into v_last, v_days from public.users u where u.id = v_uid for update;
  if not found then return; end if;

  if v_last = current_date - 2 and coalesce(v_days, 0) > 0 and public.streak_save_available(v_uid) then
    insert into public.plus_streak_saves (user_id, month, used_on, missed_day)
    values (v_uid, date_trunc('month', current_date)::date, current_date, current_date - 1)
    on conflict do nothing;
    v_saved := found;
  end if;

  update public.users set
    streak_days = case
      when streak_last = current_date - 1 then streak_days + 1
      when streak_last = current_date then streak_days
      when v_saved then streak_days + 1
      else 1
    end,
    streak_last = current_date,
    total_answers = total_answers + 1,
    updated_at = now()
  where id = v_uid;
end;
$$;

-- Status again, now with the streak save (replaces the version above).
create or replace function public.get_plus_status()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'plus', public.is_plus(auth.uid()),
    'founder', coalesce((select e.first_purchased_at < public.plus_founder_cutoff() and public.is_plus(auth.uid())
                         from public.plus_entitlements e where e.user_id = auth.uid()), false),
    'expires_at', coalesce(
      (select e.expires_at from public.plus_entitlements e where e.user_id = auth.uid() and e.active and (e.expires_at is null or e.expires_at > now())),
      (select g.expires_at from public.plus_grants g where g.user_id = auth.uid() and (g.expires_at is null or g.expires_at > now()))),
    'will_renew', coalesce((select e.will_renew from public.plus_entitlements e where e.user_id = auth.uid() and e.active), false),
    -- where Plus comes from: 'store' (paid), 'gift' (admin grant), 'admin'
    'source', case
      when exists (select 1 from public.plus_entitlements e where e.user_id = auth.uid() and e.active and (e.expires_at is null or e.expires_at > now())) then 'store'
      when exists (select 1 from public.plus_grants g where g.user_id = auth.uid() and (g.expires_at is null or g.expires_at > now())) then 'gift'
      when exists (select 1 from public.admin_flags f where f.user_id = auth.uid() and f.is_admin) then 'admin'
    end,
    'look_trial_until', (select t.expires_at from public.look_trials t where t.user_id = auth.uid() and t.expires_at > now()),
    'streak_save_available', public.streak_save_available(auth.uid()),
    'streak_save_used_on', (select s.used_on from public.plus_streak_saves s
                            where s.user_id = auth.uid() and s.month = date_trunc('month', current_date)::date)
  );
$$;
revoke all on function public.get_plus_status() from public, anon;
grant execute on function public.get_plus_status() to authenticated;

-- ═════════════════════════════════════════════════════════════
-- Plus decks: card decks that are Plus-only until exclusive_until, then
-- open to everyone. A member who hosts unlocks the deck for the whole
-- room. Deck questions use tier 'adult' ONLY as a technical marker: the
-- mixed pool (get_random_question without a category) and the Heute
-- picker both skip that tier, so deck cards never leak out of their deck.
-- New deck later: insert a row here + its questions with that category.
-- ═════════════════════════════════════════════════════════════
create table if not exists public.plus_decks (
  category        text primary key check (category ~ '^plusdeck_[a-z0-9_]{2,40}$'),
  icon            text not null,
  name_de         text not null,
  name_ar         text not null,
  name_en         text not null,
  exclusive_until date not null,
  created_at      timestamptz not null default now()
);
alter table public.plus_decks enable row level security;

create or replace function public.plus_decks_list()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'category', d.category, 'icon', d.icon,
    'names', jsonb_build_object('de', d.name_de, 'ar', d.name_ar, 'en', d.name_en),
    'exclusive', current_date <= d.exclusive_until,
    'unlocked', current_date > d.exclusive_until or public.is_plus(auth.uid())
  ) order by d.created_at desc), '[]'::jsonb)
  from public.plus_decks d;
$$;
revoke all on function public.plus_decks_list() from public;
grant execute on function public.plus_decks_list() to anon, authenticated;

-- Edge Function room-actions: may this host open a room with this deck?
create or replace function public.plus_deck_allowed(p_category text, p_user uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select case
    when p_category is null or p_category not like 'plusdeck\_%' then true
    else exists (select 1 from public.plus_decks d
                 where d.category = p_category
                   and (current_date > d.exclusive_until or public.is_plus(p_user)))
  end;
$$;
revoke all on function public.plus_deck_allowed(text, uuid) from public, anon, authenticated;
grant execute on function public.plus_deck_allowed(text, uuid) to service_role;

-- First deck: "Nachtgespräche", Plus-only for 60 days from the day this runs.
insert into public.plus_decks (category, icon, name_de, name_ar, name_en, exclusive_until)
values ('plusdeck_nachtgespraeche', '🌌', 'Nachtgespräche', 'أحاديث الليل', 'Late-Night Talks', current_date + 60)
on conflict (category) do nothing;

with new_questions (question_type, text_de, text_ar, text_en) as (values
  ('confession', 'Welchen Gedanken hast du nur nachts, wenn alle schlafen?', 'ما الفكرة التي لا تخطر لك إلا ليلًا والجميع نائمون؟', 'What thought do you only have at night when everyone''s asleep?'),
  ('memory', 'Welche Nacht deines Lebens würdest du sofort noch einmal erleben?', 'أي ليلة في حياتك تتمنى أن تعيشها مرة أخرى فورًا؟', 'Which night of your life would you relive right away?'),
  ('hypothetical', 'Wenn du heute Nacht einer Person eine ehrliche Nachricht schicken müsstest – an wen?', 'لو كان عليك أن ترسل الليلة رسالة صادقة إلى شخص واحد، فمن يكون؟', 'If you had to send one honest message tonight, who would get it?'),
  ('confession', 'Was hast du dir schon lange vorgenommen und schiebst es trotzdem jede Woche weiter?', 'ما الشيء الذي قررته منذ زمن وما زلت تؤجله كل أسبوع؟', 'What have you been meaning to do for ages but keep putting off every week?'),
  ('perspective', 'Was verstehst du heute, was dein jüngeres Ich nie geglaubt hätte?', 'ما الذي تفهمه اليوم ولم يكن ليصدّقه نفسك الأصغر؟', 'What do you understand today that your younger self would never have believed?'),
  ('dilemma', 'Lieber eine Nacht lang die Wahrheit über dich hören oder nie erfahren, was andere denken?', 'هل تفضّل أن تسمع الحقيقة عن نفسك ليلة كاملة أم ألّا تعرف أبدًا ما يظنه الآخرون؟', 'Would you rather hear the truth about yourself for one night, or never know what others think?'),
  ('memory', 'Welches Gespräch um drei Uhr morgens hat etwas in dir verändert?', 'أي حديث في الثالثة فجرًا غيّر شيئًا فيك؟', 'Which 3 a.m. conversation changed something in you?'),
  ('hot_take', 'Welche Regel, an die sich alle halten, findest du eigentlich unnötig?', 'ما القاعدة التي يلتزم بها الجميع وتراها أنت غير ضرورية؟', 'Which rule that everyone follows do you actually find pointless?'),
  ('confession', 'Wofür bist du zu stolz, um Hilfe zu bitten?', 'ما الشيء الذي يمنعك كبرياؤك من طلب المساعدة فيه؟', 'What are you too proud to ask for help with?'),
  ('hypothetical', 'Wenn du morgen irgendwo neu anfangen könntest – wo wachst du auf?', 'لو استطعت أن تبدأ من جديد غدًا في أي مكان، فأين ستستيقظ؟', 'If you could start over anywhere tomorrow, where do you wake up?'),
  ('superlative', 'Wer in dieser Runde gibt nachts die besten Ratschläge – und wer die schlechtesten?', 'من في هذه المجموعة يقدّم أفضل النصائح ليلًا – ومن يقدّم أسوأها؟', 'Who in this group gives the best late-night advice – and who the worst?'),
  ('judgment', 'Ist es okay, eine Freundschaft einfach leise auslaufen zu lassen?', 'هل من المقبول أن تترك صداقة تنتهي بهدوء دون كلام؟', 'Is it okay to just let a friendship fade out quietly?'),
  ('prediction', 'Worüber wirst du in zehn Jahren lachen, obwohl es dich heute wach hält?', 'ما الذي ستضحك عليه بعد عشر سنوات مع أنه يؤرقك اليوم؟', 'What will you laugh about in ten years even though it keeps you up tonight?'),
  ('perspective', 'Was würdest du dir sagen, wenn du dein eigener bester Freund wärst?', 'ماذا كنت ستقول لنفسك لو كنت أنت أعزّ أصدقائك؟', 'What would you tell yourself if you were your own best friend?')

)
insert into public.questions (text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily, question_type)
select n.text_de, n.text_ar, n.text_en, 'adult', 'plusdeck_nachtgespraeche', false, true, false, n.question_type::public.question_type
from new_questions n
where not exists (
  select 1 from public.questions q where q.category = 'plusdeck_nachtgespraeche' and q.text_de = n.text_de
);

-- ═════════════════════════════════════════════════════════════
-- Raum-Design: a member's rooms greet players with their colour and a
-- short line. Read by room code; only returned while the host has Plus.
-- ═════════════════════════════════════════════════════════════
create table if not exists public.plus_room_styles (
  user_id    uuid primary key references public.users(id) on delete cascade,
  theme      text not null default 'gold' check (theme in ('gold','aurora','sunset','ocean')),
  greeting   text check (greeting is null or char_length(greeting) <= 80),
  updated_at timestamptz not null default now()
);
alter table public.plus_room_styles enable row level security;

create or replace function public.set_room_style(p_theme text, p_greeting text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_greeting text := nullif(btrim(coalesce(p_greeting, '')), '');
begin
  if v_uid is null then raise exception 'unauthorized' using errcode = '42501'; end if;
  if not public.is_plus(v_uid) then raise exception 'plus_required' using errcode = '42501'; end if;
  if v_greeting is not null and (char_length(v_greeting) > 80 or public.check_comment_text(v_greeting)) then
    raise exception 'disallowed' using errcode = '22023';
  end if;
  insert into public.plus_room_styles (user_id, theme, greeting) values (v_uid, p_theme, v_greeting)
  on conflict (user_id) do update set theme = excluded.theme, greeting = excluded.greeting, updated_at = now();
  return true;
exception when check_violation then
  raise exception 'disallowed' using errcode = '22023';
end;
$$;
revoke all on function public.set_room_style(text, text) from public, anon;
grant execute on function public.set_room_style(text, text) to authenticated;

create or replace function public.get_my_room_style()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object('theme', s.theme, 'greeting', s.greeting)
  from public.plus_room_styles s where s.user_id = auth.uid();
$$;
revoke all on function public.get_my_room_style() from public, anon;
grant execute on function public.get_my_room_style() to authenticated;

create or replace function public.get_room_style(p_code text)
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object('theme', coalesce(s.theme, 'gold'), 'greeting', s.greeting, 'host', u.username)
  from public.rooms r
  join public.users u on u.id = r.host_id
  left join public.plus_room_styles s on s.user_id = r.host_id
  where r.code = upper(btrim(coalesce(p_code, ''))) and public.is_plus(r.host_id)
  limit 1;
$$;
revoke all on function public.get_room_style(text) from public;
grant execute on function public.get_room_style(text) to anon, authenticated;

-- ═════════════════════════════════════════════════════════════
-- Admin: give Plus to a player, take it back, see who has it.
-- Only for accounts with admin_flags.is_admin. Admins themselves always
-- have Plus (is_plus above) and need no grant.
-- ═════════════════════════════════════════════════════════════
create or replace function public.admin_grant_plus(p_user uuid, p_days integer default null, p_note text default null)
returns timestamptz
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_until timestamptz := case when p_days is null then null else now() + make_interval(days => p_days) end;
begin
  if not public.is_admin() then raise exception 'Forbidden: admin only' using errcode = '42501'; end if;
  if p_days is not null and (p_days < 1 or p_days > 3650) then raise exception 'bad_days' using errcode = '22023'; end if;
  if not exists (select 1 from public.users u where u.id = p_user) then raise exception 'unknown_user' using errcode = 'P0002'; end if;
  insert into public.plus_grants (user_id, granted_by, expires_at, note)
  values (p_user, auth.uid(), v_until, nullif(left(btrim(coalesce(p_note, '')), 120), ''))
  on conflict (user_id) do update
    set granted_by = excluded.granted_by, expires_at = excluded.expires_at, note = excluded.note, created_at = now();
  return v_until;
end;
$$;
revoke all on function public.admin_grant_plus(uuid, integer, text) from public, anon;
grant execute on function public.admin_grant_plus(uuid, integer, text) to authenticated;

create or replace function public.admin_revoke_plus(p_user uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'Forbidden: admin only' using errcode = '42501'; end if;
  delete from public.plus_grants where user_id = p_user;
  return found;
end;
$$;
revoke all on function public.admin_revoke_plus(uuid) from public, anon;
grant execute on function public.admin_revoke_plus(uuid) to authenticated;

-- Everyone with a gift (newest first) + how many pay through the stores.
create or replace function public.admin_list_plus()
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'Forbidden: admin only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'paying', (select count(*) from public.plus_entitlements e where e.active and (e.expires_at is null or e.expires_at > now())),
    'grants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', g.user_id, 'username', u.username, 'expires_at', g.expires_at, 'note', g.note,
        'active', g.expires_at is null or g.expires_at > now(),
        'granted_by', (select a.username from public.users a where a.id = g.granted_by),
        'created_at', g.created_at) order by g.created_at desc)
      from public.plus_grants g join public.users u on u.id = g.user_id), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.admin_list_plus() from public, anon;
grant execute on function public.admin_list_plus() to authenticated;

-- Is this one player a member, and why? (admin search result)
create or replace function public.admin_plus_of(p_user uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then raise exception 'Forbidden: admin only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'plus', public.is_plus(p_user),
    'store', exists (select 1 from public.plus_entitlements e where e.user_id = p_user and e.active and (e.expires_at is null or e.expires_at > now())),
    'gift', exists (select 1 from public.plus_grants g where g.user_id = p_user and (g.expires_at is null or g.expires_at > now())),
    'admin', exists (select 1 from public.admin_flags f where f.user_id = p_user and f.is_admin)
  );
end;
$$;
revoke all on function public.admin_plus_of(uuid) from public, anon;
grant execute on function public.admin_plus_of(uuid) to authenticated;

commit;
