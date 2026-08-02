-- Comment system on answers, with three safety layers built in:
--   1. Profanity filter (banned_words + check_comment_text) — rejects a
--      comment before it's ever written.
--   2. Rate limiting (post_comment -> check_and_increment_rate_limit,
--      20/hour/user) — same pattern as room-actions' rate limiting.
--   3. Reporting + auto-hide (comment_reports, mirrors public.reports
--      exactly, same 3-report auto-hide trigger as reports.sql) — catches
--      what the filter doesn't.
-- Plus user-level blocking (blocked_users), which also hides a blocked
-- user's answers from Heute/Party voting (lib/supabase.ts's
-- answers.getForQuestion/getRecent) and Feed (get_feed, redefined at the
-- bottom of this file).
--
-- Depends on (run first if this is a fresh project):
--   - database/schema.sql            (public.users, public.answers)
--   - supabase/sql/admin_setup.sql   (public.is_admin())
--   - supabase/sql/reports.sql       (public.report_reason enum, in its
--                                      post-rename shape: spam/offensive/
--                                      harassment/inappropriate/other)
--   - supabase/sql/rate_limit.sql    (public.check_and_increment_rate_limit)
--   - supabase/sql/feed_optimization.sql (public.get_feed, redefined below)
--
-- Run this whole file in the Supabase dashboard's SQL editor. Idempotent —
-- every statement is safe to re-run.

-- ============================================================
-- 1. comments table
-- ============================================================
create table if not exists public.comments (
  id           uuid primary key default uuid_generate_v4(),
  answer_id    uuid not null references public.answers(id) on delete cascade,
  user_id      uuid references public.users(id) on delete cascade,
  -- Mirrors answers.guest_name (see guest_answers_fix.sql) for schema
  -- parity. Always null in practice today: post_comment below requires
  -- auth.uid() and never writes a guest_name, same as this file's RLS
  -- (insert policy requires auth.uid() = user_id). Kept so a future guest-
  -- comment path doesn't need a migration to add the column.
  guest_name   text,
  text         text not null check (char_length(text) <= 300 and char_length(btrim(text)) > 0),
  created_at   timestamptz not null default now(),
  is_flagged   boolean not null default false,
  report_count integer not null default 0
);

create index if not exists idx_comments_answer on public.comments(answer_id);
create index if not exists idx_comments_user   on public.comments(user_id);

alter table public.comments enable row level security;

-- Kept even though post_comment (SECURITY DEFINER, the only insert path)
-- bypasses RLS — same "defense in depth" discipline as reactions.sql.
drop policy if exists "comments_select_not_flagged" on public.comments;
create policy "comments_select_not_flagged" on public.comments
  for select using (is_flagged = false);

drop policy if exists "comments_insert_own" on public.comments;
create policy "comments_insert_own" on public.comments
  for insert with check (auth.uid() = user_id);

drop policy if exists "comments_delete_own" on public.comments;
create policy "comments_delete_own" on public.comments
  for delete using (auth.uid() = user_id);

-- ============================================================
-- 2. comment_reports table — mirrors public.reports exactly (see
--    reports.sql section 2), reusing the same report_reason enum.
-- ============================================================
create table if not exists public.comment_reports (
  id          uuid primary key default uuid_generate_v4(),
  reporter_id uuid not null references public.users(id),
  comment_id  uuid not null references public.comments(id) on delete cascade,
  reason      public.report_reason not null,
  note        text,
  status      text not null default 'pending' check (status in ('pending', 'reviewed', 'dismissed')),
  created_at  timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'comment_reports_comment_reporter_unique' and conrelid = 'public.comment_reports'::regclass
  ) then
    alter table public.comment_reports add constraint comment_reports_comment_reporter_unique
      unique (comment_id, reporter_id);
  end if;
end $$;

create index if not exists idx_comment_reports_status  on public.comment_reports(status);
create index if not exists idx_comment_reports_comment on public.comment_reports(comment_id);

alter table public.comment_reports enable row level security;

drop policy if exists "comment_reports_insert_own" on public.comment_reports;
create policy "comment_reports_insert_own" on public.comment_reports
  for insert with check (auth.uid() = reporter_id);

drop policy if exists "comment_reports_select_own_or_admin" on public.comment_reports;
create policy "comment_reports_select_own_or_admin" on public.comment_reports
  for select using (auth.uid() = reporter_id or public.is_admin());

-- on_comment_report_insert: same auto-hide-at-3 shape as reports.sql's
-- on_report_insert, targeting comments.report_count/is_flagged instead of
-- answers'. Only fires on an actual insert — a duplicate report never
-- reaches this trigger (report_comment's ON CONFLICT DO NOTHING below), so
-- it can't double-count.
create or replace function public.on_comment_report_insert()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  new_count integer;
begin
  update public.comments
  set report_count = report_count + 1
  where id = new.comment_id
  returning report_count into new_count;

  if new_count >= 3 then
    update public.comments set is_flagged = true where id = new.comment_id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_comment_report_insert on public.comment_reports;
create trigger on_comment_report_insert
  after insert on public.comment_reports
  for each row execute procedure public.on_comment_report_insert();

-- report_comment: the only way a row lands in comment_reports. Same shape
-- as reports.sql's report_answer — p_reason is plain text so the client
-- never needs to import the enum; ON CONFLICT DO NOTHING makes a repeat
-- report a graceful no-op.
drop function if exists public.report_comment(uuid, text, text);
create or replace function public.report_comment(p_comment_id uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if not exists (select 1 from public.comments where id = p_comment_id) then
    raise exception 'Comment not found';
  end if;

  insert into public.comment_reports (reporter_id, comment_id, reason, note)
  values (caller_id, p_comment_id, p_reason::public.report_reason, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (comment_id, reporter_id) do nothing;
end;
$$;

revoke all on function public.report_comment(uuid, text, text) from public;
grant execute on function public.report_comment(uuid, text, text) to authenticated;

-- ============================================================
-- 3. blocked_users table — one-directional mute: blocker no longer sees
--    blocked's answers/comments. No RPC needed for the write path (unlike
--    follows_table.sql's pattern, this is exactly the same shape — a
--    direct insert/delete against a table whose RLS already restricts it
--    to the caller's own rows).
-- ============================================================
create table if not exists public.blocked_users (
  id               uuid primary key default uuid_generate_v4(),
  blocker_user_id  uuid not null references public.users(id) on delete cascade,
  blocked_user_id  uuid not null references public.users(id) on delete cascade,
  created_at       timestamptz not null default now(),
  unique(blocker_user_id, blocked_user_id),
  check (blocker_user_id <> blocked_user_id)
);

create index if not exists idx_blocked_users_blocker on public.blocked_users(blocker_user_id);

alter table public.blocked_users enable row level security;

drop policy if exists "blocked_users_select_own" on public.blocked_users;
create policy "blocked_users_select_own" on public.blocked_users
  for select using (auth.uid() = blocker_user_id);

drop policy if exists "blocked_users_insert_own" on public.blocked_users;
create policy "blocked_users_insert_own" on public.blocked_users
  for insert with check (auth.uid() = blocker_user_id);

drop policy if exists "blocked_users_delete_own" on public.blocked_users;
create policy "blocked_users_delete_own" on public.blocked_users
  for delete using (auth.uid() = blocker_user_id);

-- ============================================================
-- 4. banned_words + check_comment_text — a fixed word list, never shipped
--    to clients (RLS enabled, zero select policies — only the SECURITY
--    DEFINER function below can read it, same "service_role/definer-only"
--    discipline as rate_limit.sql's request_counts).
-- ============================================================
create table if not exists public.banned_words (
  id   uuid primary key default uuid_generate_v4(),
  word text not null unique
);

alter table public.banned_words enable row level security;
-- No policies — never directly readable/writable by authenticated or anon.

-- Starter seed: short, deliberately limited to unambiguous profanity/
-- slurs, not borderline words (see comments.sql's task spec). Case-
-- insensitive substring matching happens in check_comment_text below, so
-- these are stored lowercase.
insert into public.banned_words (word) values
  ('fuck'), ('shit'), ('bitch'), ('asshole'), ('cunt'),
  ('scheisse'), ('hurensohn'), ('wichser'), ('arschloch'), ('fotze'),
  ('كسمك'), ('شرموطة'), ('ابن الكلب')
on conflict (word) do nothing;

-- check_comment_text: true if p_text contains any banned word as a
-- case-insensitive substring. strpos/lower, not ILIKE, so a banned word
-- containing a literal '%' or '_' can never be misread as a LIKE wildcard.
-- No grant to authenticated/anon below (mirrors rate_limit.sql) — this is
-- only ever called from inside post_comment, which runs as this
-- function's owner regardless of the caller's own grants.
create or replace function public.check_comment_text(p_text text)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.banned_words w
    where strpos(lower(p_text), lower(w.word)) > 0
  );
$$;

revoke all on function public.check_comment_text(text) from public;

-- ============================================================
-- 5. post_comment — the only insert path into public.comments. Enforces
--    the 300-char limit (also a table CHECK, belt-and-suspenders), the
--    profanity filter, and rate limiting (20/hour/user, reusing
--    check_and_increment_rate_limit from rate_limit.sql). That function is
--    granted to service_role only — the call below still succeeds because
--    post_comment is SECURITY DEFINER: a nested function call's EXECUTE
--    privilege is checked against the DEFINER's role (whichever role owns
--    this function, normally the SQL-editor's postgres role), not the
--    calling authenticated user. Verify this end-to-end after running this
--    file — don't assume it from reading the code.
-- ============================================================
drop function if exists public.post_comment(uuid, text);
create or replace function public.post_comment(p_answer_id uuid, p_text text)
returns table (id uuid, created_at timestamptz)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id       uuid := auth.uid();
  trimmed         text := btrim(coalesce(p_text, ''));
  new_id          uuid;
  new_created_at  timestamptz;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if trimmed = '' then
    raise exception 'Comment text is empty';
  end if;
  if char_length(trimmed) > 300 then
    raise exception 'Comment exceeds 300 characters';
  end if;
  -- Aliased/qualified for the same reason as the RETURNING clause below:
  -- post_comment's own OUT parameters (RETURNS TABLE above) declare `id`,
  -- which is in scope for the whole function body — an unqualified `id`
  -- here is ambiguous between that OUT parameter and answers.id (Postgres
  -- error 42702), not just stylistically unclear.
  if not exists (select 1 from public.answers a where a.id = p_answer_id) then
    raise exception 'Answer not found';
  end if;
  if not public.check_and_increment_rate_limit(caller_id, 'post_comment', 20, 3600) then
    raise exception 'Rate limit exceeded: too many comments, try again later';
  end if;
  if public.check_comment_text(trimmed) then
    raise exception 'Comment contains disallowed language';
  end if;

  -- Table-qualified on purpose: this function's OUT parameters are named
  -- id/created_at too (see the RETURNS TABLE above), and plpgsql resolves
  -- a bare, unqualified `id`/`created_at` here as those OUT variables
  -- (both still null at this point) rather than the just-inserted row,
  -- silently returning nulls instead of raising anything. Qualifying with
  -- the target table's name disambiguates it to the actual inserted row.
  insert into public.comments (answer_id, user_id, text)
  values (p_answer_id, caller_id, trimmed)
  returning comments.id, comments.created_at into new_id, new_created_at;

  return query select new_id, new_created_at;
end;
$$;

revoke all on function public.post_comment(uuid, text) from public;
grant execute on function public.post_comment(uuid, text) to authenticated;

-- ============================================================
-- 6. get_comments_for_answer — excludes flagged comments and comments from
--    anyone the caller (auth.uid(), never a client-supplied id — otherwise
--    one user could probe another's block list) has blocked. Callable by
--    anon too (guests can read comments, same as they can read answers/
--    votes), in which case the block filter is simply a no-op.
-- ============================================================
drop function if exists public.get_comments_for_answer(uuid);
create or replace function public.get_comments_for_answer(p_answer_id uuid)
returns table (
  id         uuid,
  user_id    uuid,
  guest_name text,
  username   text,
  avatar_url text,
  text       text,
  created_at timestamptz,
  is_own     boolean
)
-- language sql (not plpgsql) deliberately — this function's own OUT
-- parameters are named id/user_id/text/created_at, identical to several
-- of comments' column names; plpgsql would treat those as variables and
-- risk resolving an unqualified reference to the wrong one (see the
-- caution in post_comment above). A pure SQL function body has no such
-- variable-substitution step, so every reference below is just an
-- ordinary (already alias-qualified) column reference — same reasoning as
-- get_feed/get_answer_reactions, both also `language sql`.
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    c.id, c.user_id, c.guest_name, u.username, u.avatar_url, c.text, c.created_at,
    (auth.uid() is not null and c.user_id = auth.uid()) as is_own
  from public.comments c
  left join public.users u on u.id = c.user_id
  where c.answer_id = p_answer_id
    and c.is_flagged = false
    and (
      auth.uid() is null
      or c.user_id is null
      or not exists (
        select 1 from public.blocked_users b
        where b.blocker_user_id = auth.uid() and b.blocked_user_id = c.user_id
      )
    )
  order by c.created_at asc;
$$;

revoke all on function public.get_comments_for_answer(uuid) from public;
grant execute on function public.get_comments_for_answer(uuid) to authenticated;
grant execute on function public.get_comments_for_answer(uuid) to anon;

-- ============================================================
-- 7. Blocking effect elsewhere: get_feed (feed_optimization.sql) redefined
--    here to also exclude answers from anyone p_user_id has blocked.
--    Signature-identical redefinition (create or replace), so every
--    existing caller (social.getFeed in lib/supabase.ts) needs no change.
--    Heute/Party voting go through answers.getForQuestion/getRecent
--    instead (plain PostgREST table reads, not an RPC) — those get the
--    same exclusion client-side, via a fetched blocked-id set, in
--    lib/supabase.ts.
--
--    Also redefined (2026-08) to add `a.room_id is null`: Feed is meant
--    to be the global daily/solo answer stream only. Daily/solo answers
--    (app/(tabs)/index.tsx's answersApi.submit — no room_id in that call
--    at all) always have room_id null; Party AND Couple mode answers
--    (app/(tabs)/play/party.tsx and couple.tsx's submit calls) both pass
--    room_id: currentRoom.id, so this single filter excludes both the
--    same way — there was never a need for a mode-specific check, just
--    this one column. Before this, get_feed had no room_id filter at
--    all, so Party/Couple answers from anyone p_user_id follows leaked
--    into their Feed.
-- ============================================================
create or replace function get_feed(p_user_id uuid, p_limit int default 20)
returns table (
  id                uuid,
  text              text,
  style             public.answer_style,
  vote_count        integer,
  is_winner         boolean,
  created_at        timestamptz,
  user_id           uuid,
  question_text_de  text,
  question_text_ar  text,
  username          text,
  avatar_url        text,
  level             integer
)
language sql
security definer
as $$
  select
    a.id,
    a.text,
    a.style,
    a.vote_count,
    a.is_winner,
    a.created_at,
    a.user_id,
    q.text_de as question_text_de,
    q.text_ar as question_text_ar,
    u.username,
    u.avatar_url,
    u.level
  from public.answers a
  join public.questions q on q.id = a.question_id
  join public.users u on u.id = a.user_id
  where a.user_id in (
    select following_id from public.follows where follower_id = p_user_id
  )
  and a.is_flagged = false
  and a.room_id is null
  and not exists (
    select 1 from public.blocked_users b
    where b.blocker_user_id = p_user_id and b.blocked_user_id = a.user_id
  )
  order by a.created_at desc
  limit p_limit;
$$;
