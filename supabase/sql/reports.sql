-- Community answer reporting + moderation queue.
--
-- IMPORTANT — this does NOT start from a blank slate. public.reports
-- already exists (database/schema.sql, live and confirmed via
-- `npx supabase db query --linked` against pg_proc/information_schema
-- before writing this file):
--   reports(id, reporter_id, answer_id, reason report_reason, reviewed
--     boolean default false, created_at)
--   report_reason enum: 'spam','hate','nsfw','harassment','other'
-- RLS is enabled on it but has ZERO policies (so today it's readable/
-- writable by nobody except a service-role context), no unique
-- constraint, no report_count anywhere, and the table has 0 rows — it was
-- scaffolded at bootstrap and never actually wired up. That makes it safe
-- to alter in place rather than fight two tables with the same name:
--   - reporter_id is kept as-is (not renamed to reporter_user_id) — it
--     already matches this schema's own convention (votes.voter_id,
--     rooms.host_id) and an existing FK constraint already targets it.
--   - report_reason's value set is renamed in place ('hate'->'offensive',
--     'nsfw'->'inappropriate') to land on exactly the 5 requested values
--     without a disruptive drop/recreate of a column-backing type.
--   - reviewed (boolean) is replaced with status (text, checked), which is
--     what the moderation queue below actually needs (a report can be
--     dismissed without the answer being touched, or reviewed-and-removed
--     — a single boolean can't distinguish those).
--
-- Depends on supabase/sql/admin_setup.sql (public.is_admin()) — run that
-- first if this is a fresh project (it already is here).
--
-- Run this whole file in the Supabase dashboard's SQL editor (or via
-- `supabase db query`). Idempotent — every statement is safe to re-run.

-- ============================================================
-- 1. report_reason enum: rename in place to the 5 requested values.
--    Postgres ALTER TYPE ... RENAME VALUE requires each rename to be its
--    own statement (no transaction-batching restriction here, unlike ADD
--    VALUE) and errors if the old label doesn't exist — guarded so this
--    file is safe to run twice.
-- ============================================================
do $$
begin
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'report_reason' and e.enumlabel = 'hate') then
    alter type public.report_reason rename value 'hate' to 'offensive';
  end if;
  if exists (select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'report_reason' and e.enumlabel = 'nsfw') then
    alter type public.report_reason rename value 'nsfw' to 'inappropriate';
  end if;
end $$;

-- ============================================================
-- 2. reports table: add what's missing, replace reviewed with status.
-- ============================================================
alter table public.reports add column if not exists note text;

alter table public.reports add column if not exists status text;
-- Only meaningful (and only valid — the `reviewed` column may already be
-- dropped by an earlier run of this same file) while `reviewed` still
-- exists; guarded so this whole file stays safe to run twice, which the
-- unconditional version of this UPDATE was not.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reports' and column_name = 'reviewed') then
    update public.reports set status = case when reviewed then 'reviewed' else 'pending' end where status is null;
  end if;
end $$;
update public.reports set status = 'pending' where status is null;
alter table public.reports alter column status set not null;
alter table public.reports alter column status set default 'pending';
alter table public.reports drop column if exists reviewed;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'reports_status_check' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports add constraint reports_status_check
      check (status in ('pending', 'reviewed', 'dismissed'));
  end if;
end $$;

-- One report per (answer, reporter) — a second attempt from the same user
-- on the same answer is rejected gracefully by report_answer() below
-- (ON CONFLICT DO NOTHING), never a hard error surfaced to the client.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'reports_answer_reporter_unique' and conrelid = 'public.reports'::regclass
  ) then
    alter table public.reports add constraint reports_answer_reporter_unique
      unique (answer_id, reporter_id);
  end if;
end $$;

create index if not exists idx_reports_status on public.reports(status);
create index if not exists idx_reports_answer on public.reports(answer_id);

-- ============================================================
-- 3. answers.report_count — incremented by the trigger below, read by
--    the admin queue and by the auto-hide threshold.
-- ============================================================
alter table public.answers add column if not exists report_count integer not null default 0;

-- ============================================================
-- 4. RLS — matches question_submissions.sql's shape exactly: a user may
--    insert/read only their own report rows; is_admin() extends read
--    access to every row. No UPDATE policy for authenticated/anon — status
--    only ever transitions via admin_review_report below (SECURITY
--    DEFINER, bypasses RLS, re-checks is_admin() itself), same discipline
--    as admin_approve_submission/admin_reject_submission — a raw UPDATE
--    policy would let an admin flip status without the report_count/
--    is_flagged side effects that action requires staying in sync.
-- ============================================================
alter table public.reports enable row level security;

drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports
  for insert with check (auth.uid() = reporter_id);

drop policy if exists "reports_select_own_or_admin" on public.reports;
create policy "reports_select_own_or_admin" on public.reports
  for select using (auth.uid() = reporter_id or public.is_admin());

-- ============================================================
-- 5. on_report_insert: increments answers.report_count and auto-hides
--    (is_flagged = true) once a single answer accumulates 3+ reports —
--    "heavily-reported content disappears pending admin review" without
--    waiting for an admin to be online. Fires only on an actual insert
--    (report_answer's ON CONFLICT DO NOTHING means a duplicate report
--    never reaches this trigger at all, so it can't double-count).
-- ============================================================
create or replace function public.on_report_insert()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  new_count integer;
begin
  update public.answers
  set report_count = report_count + 1
  where id = new.answer_id
  returning report_count into new_count;

  if new_count >= 3 then
    update public.answers set is_flagged = true where id = new.answer_id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_report_insert on public.reports;
create trigger on_report_insert
  after insert on public.reports
  for each row execute procedure public.on_report_insert();

-- ============================================================
-- 6. report_answer: the only way a row lands in reports. p_reason is
--    plain text (not the report_reason type) so the client never needs to
--    mirror/import the enum — an invalid value fails loudly with
--    Postgres's own enum-cast error instead of silently landing wrong.
--    ON CONFLICT DO NOTHING makes a repeat report on the same answer by
--    the same user a graceful no-op (still returns normally — the client
--    shows the same "thanks, we're reviewing" state either way, since
--    from the reporter's point of view a report is now on file regardless
--    of whether this exact call created it or an earlier one did).
-- ============================================================
drop function if exists public.report_answer(uuid, text, text);
create or replace function public.report_answer(p_answer_id uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if not exists (select 1 from public.answers where id = p_answer_id) then
    raise exception 'Answer not found';
  end if;

  insert into public.reports (reporter_id, answer_id, reason, note)
  values (caller_id, p_answer_id, p_reason::public.report_reason, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (answer_id, reporter_id) do nothing;
end;
$$;

revoke all on function public.report_answer(uuid, text, text) from public;
grant execute on function public.report_answer(uuid, text, text) to authenticated;

-- ============================================================
-- 7. get_pending_reports: the admin panel's "🚩 Meldungen" list. Joins in
--    the reported answer's text, its question, and the reporter's
--    username — everything the queue card needs with no client-side N+1.
--    One row per report (not per answer) — an answer reported by 3
--    different people surfaces as 3 rows, each independently
--    dismissable/actionable, while report_count on each row still shows
--    the answer's running total so the admin can see "this one's been
--    reported 3x" at a glance.
-- ============================================================
drop function if exists public.get_pending_reports();
create or replace function public.get_pending_reports()
returns table (
  id             uuid,
  answer_id      uuid,
  answer_text    text,
  report_count   integer,
  question_text_de text,
  question_text_ar text,
  reason         public.report_reason,
  note           text,
  reporter_username text,
  created_at     timestamptz
)
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  return query
  select
    r.id, r.answer_id, a.text, a.report_count,
    q.text_de, q.text_ar,
    r.reason, r.note,
    u.username,
    r.created_at
  from public.reports r
  join public.answers a on a.id = r.answer_id
  join public.questions q on q.id = a.question_id
  left join public.users u on u.id = r.reporter_id
  where r.status = 'pending'
  order by r.created_at asc;
end;
$$;

revoke all on function public.get_pending_reports() from public;
grant execute on function public.get_pending_reports() to authenticated;

-- ============================================================
-- 8. admin_review_report: the queue's two buttons.
--    'dismiss' ("Verwerfen") -> status='dismissed', AND the answer is
--       restored: is_flagged=false, report_count=0. Covers both "this was
--       never hidden, nothing to do" and "the 3-report auto-hide trigger
--       (on_report_insert above) hid this before any admin looked at
--       it" — without a reset here, an answer that crossed the threshold
--       on 3 false/pile-on reports would stay hidden forever, since
--       dismiss was previously a no-op on the answer itself and there was
--       no other path back to visible.
--    'remove'  ("Entfernen") -> status='reviewed', answer.is_flagged=true
--       (report_count is left as-is — it's a historical tally, not a
--       "currently hidden" flag, and only matters again if the answer
--       were ever unflagged, which 'remove' deliberately does not do).
--    This splits 'dismissed' from 'reviewed' by outcome (looked-at-and-
--    discarded vs. looked-at-and-acted-on) rather than using 'reviewed'
--    for both, so the two non-pending statuses stay distinguishable in
--    the data even though the admin queue itself only ever shows pending
--    rows.
--
--    The status flip is a single atomic UPDATE...WHERE status='pending'
--    (not a SELECT then UPDATE) — same idiom as close_round's
--    'playing'->'scoring' claim in room-actions/index.ts: if two admins
--    tap the same report at once, only one claims it and the other gets
--    a clean "already resolved" instead of both racing to act on it.
--
--    Dismissing ONE report on an answer that has several pending reports
--    (e.g. the 3 that triggered auto-hide) restores it and resets its
--    count immediately, even though the sibling reports are untouched
--    and still show up in the pending queue afterward — each is still
--    independently dismissable/removable; dismissing them is a no-op on
--    an already-restored answer, and removing any one of them re-hides
--    it.
-- ============================================================
drop function if exists public.admin_review_report(uuid, text);
create or replace function public.admin_review_report(report_id uuid, action text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  claimed_answer_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  if action not in ('dismiss', 'remove') then
    raise exception 'Invalid action: %', action;
  end if;

  update public.reports
  set status = case when action = 'remove' then 'reviewed' else 'dismissed' end
  where id = report_id and status = 'pending'
  returning answer_id into claimed_answer_id;

  if claimed_answer_id is null then
    raise exception 'Report not found or already resolved';
  end if;

  if action = 'remove' then
    update public.answers set is_flagged = true where id = claimed_answer_id;
  else
    update public.answers set is_flagged = false, report_count = 0 where id = claimed_answer_id;
  end if;
end;
$$;

revoke all on function public.admin_review_report(uuid, text) from public;
grant execute on function public.admin_review_report(uuid, text) to authenticated;
