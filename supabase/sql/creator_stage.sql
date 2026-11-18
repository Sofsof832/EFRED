-- supabase/sql/creator_stage.sql
-- Creator-Bühne: a creator asks ONE question during a TikTok/Instagram
-- live, viewers answer from the browser (efred.app/stage/<CODE>, no app,
-- no account), the creator sees every answer first and decides what is
-- shown (pre-moderation), and picks a winner.
--
-- Pieces:
--   stage_creators      who may open a stage (added by an admin, below)
--   stages              one row per live round (code, question, status)
--   stage_entries       viewer answers: pending -> shown | hidden
--   create_stage, close_stage, get_stage_host, moderate_stage_entry
--                       host side (signed-in creator, own stage only)
--   get_stage_public    viewer page: question + SHOWN answers only (anon)
--   stage_submit_entry  service_role only — called by the Edge Function
--                       stage-answer, which rate-limits per IP/device first
--   is_stage_creator    lets the app show the entry point
--
-- Nothing here touches answers, XP, streaks or the feed: stage entries are
-- their own table and never appear anywhere else in the app.
-- Old data: entries of stages closed more than 30 days ago can be removed
-- with the cleanup statement at the end (not scheduled automatically).
--
-- Needs (already in the project): public.users, public.admin_flags /
-- public.is_admin(), public.check_comment_text(text) (comments.sql),
-- public.check_and_increment_rate_limit (rate_limit.sql),
-- generate_room_code() (party_rooms.sql).
--
-- Run in the Supabase SQL editor (idempotent), then:
--   npx supabase functions deploy stage-answer --no-verify-jwt
-- Then make a creator (replace the username, keep the quotes):
--   insert into public.stage_creators (user_id)
--   select id from public.users where username = 'their_username'
--   on conflict do nothing;

begin;

do $pre$
declare
  v_missing text[] := '{}';
begin
  if to_regprocedure('public.is_admin()') is null then v_missing := v_missing || 'public.is_admin()'; end if;
  if to_regprocedure('public.check_comment_text(text)') is null then v_missing := v_missing || 'public.check_comment_text(text) (comments.sql)'; end if;
  if to_regprocedure('public.generate_room_code()') is null then v_missing := v_missing || 'public.generate_room_code() (party_rooms.sql)'; end if;
  if to_regprocedure('public.check_and_increment_rate_limit(uuid,text,integer,integer)') is null then v_missing := v_missing || 'check_and_increment_rate_limit (rate_limit.sql)'; end if;
  if array_length(v_missing, 1) > 0 then
    raise exception 'creator_stage.sql needs first: %', array_to_string(v_missing, ', ');
  end if;
end
$pre$;

create table if not exists public.stage_creators (
  user_id   uuid primary key references public.users(id) on delete cascade,
  added_at  timestamptz not null default now()
);
alter table public.stage_creators enable row level security;
-- No policies: read through is_stage_creator(), written by admins in SQL.

create table if not exists public.stages (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  host_user_id     uuid not null references public.users(id) on delete cascade,
  question         text not null check (char_length(btrim(question)) between 3 and 200),
  status           text not null default 'open' check (status in ('open', 'closed')),
  winner_entry_id  uuid,
  created_at       timestamptz not null default now(),
  closed_at        timestamptz
);
create index if not exists stages_host_idx on public.stages (host_user_id, created_at desc);
alter table public.stages enable row level security;

create table if not exists public.stage_entries (
  id           uuid primary key default gen_random_uuid(),
  stage_id     uuid not null references public.stages(id) on delete cascade,
  viewer_name  text not null check (char_length(btrim(viewer_name)) between 1 and 24),
  text         text not null check (char_length(btrim(text)) between 1 and 200),
  user_id      uuid references public.users(id) on delete set null,
  device_key   text not null check (char_length(device_key) between 8 and 64),
  status       text not null default 'pending' check (status in ('pending', 'shown', 'hidden')),
  shown_at     timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists stage_entries_stage_idx on public.stage_entries (stage_id, created_at desc);
create index if not exists stage_entries_shown_idx on public.stage_entries (stage_id, shown_at desc) where status = 'shown';
alter table public.stage_entries enable row level security;
-- No policies on stages / stage_entries: every read and write goes through
-- the functions below.

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stages_winner_fk') then
    alter table public.stages add constraint stages_winner_fk
      foreign key (winner_entry_id) references public.stage_entries(id) on delete set null;
  end if;
end $$;

-- ── Who may host ─────────────────────────────────────────────
create or replace function public.is_stage_creator()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null and (
    exists (select 1 from public.stage_creators c where c.user_id = auth.uid())
    or public.is_admin()
  );
$$;
revoke all on function public.is_stage_creator() from public, anon;
grant execute on function public.is_stage_creator() to authenticated;

-- ── Host: open a stage (closes the host's other open stage) ───
create or replace function public.create_stage(p_question text)
returns table (id uuid, code text)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_id uuid;
  v_q text := btrim(coalesce(p_question, ''));
  i int;
begin
  if v_uid is null or not public.is_stage_creator() then
    raise exception 'not_creator' using errcode = '42501';
  end if;
  if char_length(v_q) not between 3 and 200 then
    raise exception 'bad_question' using errcode = '22023';
  end if;
  if public.check_comment_text(v_q) then
    raise exception 'disallowed' using errcode = '22023';
  end if;

  update public.stages s set status = 'closed', closed_at = now()
  where s.host_user_id = v_uid and s.status = 'open';

  for i in 1..8 loop
    v_code := generate_room_code();
    begin
      insert into public.stages (code, host_user_id, question)
      values (v_code, v_uid, v_q)
      returning stages.id into v_id;
      exit;
    exception when unique_violation then
      v_id := null;
    end;
  end loop;
  if v_id is null then raise exception 'no_code' using errcode = 'P0001'; end if;

  return query select v_id, v_code;
end;
$$;
revoke all on function public.create_stage(text) from public, anon;
grant execute on function public.create_stage(text) to authenticated;

-- ── Host: the open stage (if any), to resume after an app restart ──
create or replace function public.get_my_open_stage()
returns table (id uuid, code text, question text, created_at timestamptz)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select s.id, s.code, s.question, s.created_at
  from public.stages s
  where s.host_user_id = auth.uid() and s.status = 'open'
  order by s.created_at desc
  limit 1;
$$;
revoke all on function public.get_my_open_stage() from public, anon;
grant execute on function public.get_my_open_stage() to authenticated;

-- ── Host: everything, pending first ──────────────────────────
create or replace function public.get_stage_host(p_stage_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_stage public.stages%rowtype;
begin
  select * into v_stage from public.stages where id = p_stage_id;
  if not found or v_stage.host_user_id is distinct from auth.uid() then
    raise exception 'not_host' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'id', v_stage.id,
    'code', v_stage.code,
    'question', v_stage.question,
    'status', v_stage.status,
    'winner_entry_id', v_stage.winner_entry_id,
    'counts', (
      select jsonb_build_object(
        'total', count(*),
        'pending', count(*) filter (where e.status = 'pending'),
        'shown', count(*) filter (where e.status = 'shown'))
      from public.stage_entries e where e.stage_id = v_stage.id),
    'entries', coalesce((
      select jsonb_agg(x order by x.ord, x.created_at desc)
      from (
        select e.id, e.viewer_name, e.text, e.status, e.created_at,
               (e.user_id is not null) as has_account,
               case e.status when 'pending' then 0 when 'shown' then 1 else 2 end as ord
        from public.stage_entries e
        where e.stage_id = v_stage.id
        order by case e.status when 'pending' then 0 when 'shown' then 1 else 2 end, e.created_at desc
        limit 150
      ) x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_stage_host(uuid) from public, anon;
grant execute on function public.get_stage_host(uuid) to authenticated;

-- ── Host: show / hide / pick winner ──────────────────────────
create or replace function public.moderate_stage_entry(p_entry_id uuid, p_action text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_stage_id uuid;
begin
  select e.stage_id into v_stage_id
  from public.stage_entries e
  join public.stages s on s.id = e.stage_id
  where e.id = p_entry_id and s.host_user_id = auth.uid();
  if v_stage_id is null then raise exception 'not_host' using errcode = '42501'; end if;

  if p_action = 'show' then
    update public.stage_entries set status = 'shown', shown_at = coalesce(shown_at, now()) where id = p_entry_id;
  elsif p_action = 'hide' then
    update public.stage_entries set status = 'hidden' where id = p_entry_id;
    update public.stages set winner_entry_id = null where id = v_stage_id and winner_entry_id = p_entry_id;
  elsif p_action = 'winner' then
    update public.stage_entries set status = 'shown', shown_at = coalesce(shown_at, now()) where id = p_entry_id;
    update public.stages set winner_entry_id = p_entry_id where id = v_stage_id;
  else
    raise exception 'bad_action' using errcode = '22023';
  end if;
  return true;
end;
$$;
revoke all on function public.moderate_stage_entry(uuid, text) from public, anon;
grant execute on function public.moderate_stage_entry(uuid, text) to authenticated;

create or replace function public.close_stage(p_stage_id uuid)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  update public.stages set status = 'closed', closed_at = coalesce(closed_at, now())
  where id = p_stage_id and host_user_id = auth.uid();
  if not found then raise exception 'not_host' using errcode = '42501'; end if;
  return true;
end;
$$;
revoke all on function public.close_stage(uuid) from public, anon;
grant execute on function public.close_stage(uuid) to authenticated;

-- ── Viewers: question + shown answers (no pending, no hidden) ──
create or replace function public.get_stage_public(p_code text)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_stage public.stages%rowtype;
  v_host text;
begin
  select * into v_stage from public.stages where code = upper(btrim(coalesce(p_code, '')));
  if not found then return null; end if;
  select u.username into v_host from public.users u where u.id = v_stage.host_user_id;
  return jsonb_build_object(
    'code', v_stage.code,
    'question', v_stage.question,
    'status', v_stage.status,
    'host_username', v_host,
    'answer_count', (select count(*) from public.stage_entries e where e.stage_id = v_stage.id),
    'winner', (
      select jsonb_build_object('id', e.id, 'viewer_name', e.viewer_name, 'text', e.text)
      from public.stage_entries e where e.id = v_stage.winner_entry_id and e.status = 'shown'),
    'shown', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'viewer_name', x.viewer_name, 'text', x.text) order by x.shown_at desc)
      from (
        select e.id, e.viewer_name, e.text, e.shown_at
        from public.stage_entries e
        where e.stage_id = v_stage.id and e.status = 'shown'
        order by e.shown_at desc
        limit 30
      ) x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_stage_public(text) from public;
grant execute on function public.get_stage_public(text) to anon, authenticated;

-- ── Edge Function only: store a viewer answer ────────────────
-- Returns 'ok' | 'not_found' | 'closed' | 'disallowed' | 'full' | 'duplicate'.
create or replace function public.stage_submit_entry(
  p_code text, p_name text, p_text text, p_device_key text, p_user uuid default null
)
returns text
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_stage public.stages%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_text text := btrim(coalesce(p_text, ''));
begin
  select * into v_stage from public.stages where code = upper(btrim(coalesce(p_code, '')));
  if not found then return 'not_found'; end if;
  if v_stage.status <> 'open' then return 'closed'; end if;
  if char_length(v_name) not between 1 and 24 or char_length(v_text) not between 1 and 200 then
    return 'disallowed';
  end if;
  if public.check_comment_text(v_name) or public.check_comment_text(v_text) then
    return 'disallowed';
  end if;
  if (select count(*) from public.stage_entries e where e.stage_id = v_stage.id) >= 5000 then
    return 'full';
  end if;
  -- One device: at most 3 answers per stage, never the same text twice.
  if (select count(*) from public.stage_entries e where e.stage_id = v_stage.id and e.device_key = p_device_key) >= 3 then
    return 'full';
  end if;
  if exists (select 1 from public.stage_entries e
             where e.stage_id = v_stage.id and e.device_key = p_device_key and lower(e.text) = lower(v_text)) then
    return 'duplicate';
  end if;

  insert into public.stage_entries (stage_id, viewer_name, text, user_id, device_key)
  values (v_stage.id, v_name, v_text, p_user, p_device_key);
  return 'ok';
end;
$$;
revoke all on function public.stage_submit_entry(text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.stage_submit_entry(text, text, text, text, uuid) to service_role;

commit;

-- Optional cleanup (run by hand now and then):
--   delete from public.stages where status = 'closed' and closed_at < now() - interval '30 days';
