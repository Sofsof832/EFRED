-- content_removed_notifications.sql
--
-- Feature (2026-09-26): when reported content is actually REMOVED, its owner
-- gets a notification ("Deine Antwort / Dein Kommentar wurde entfernt").
-- Not when a report is merely submitted.
--
-- Existing delete/moderation flow (unchanged in behavior, only extended):
--   Answers  — report_answer -> reports row (pending); 3 reports auto-hide
--              the answer (on_report_insert, is_flagged=true) but that is
--              PROVISIONAL: an admin's "Verwerfen" restores it. The actual
--              removal is the admin queue's "Entfernen"
--              (app/(tabs)/admin/index.tsx -> admin_review_report(id,'remove'),
--              reports.sql), which marks the report 'reviewed' and keeps the
--              answer is_flagged=true for good (soft delete — the row stays,
--              every read path filters is_flagged). -> notify HERE.
--   Comments — report_comment -> comment_reports row; the 3rd report hides
--              the comment (on_comment_report_insert, is_flagged=true). There
--              is no admin queue and no restore path for comments, so that
--              hide IS the final removal. -> notify on the comments.is_flagged
--              false -> true transition (trigger below), which also covers any
--              future admin removal path automatically.
--   A user deleting their OWN comment/answer is not moderation and never
--   notifies anyone.
--
-- Notification shape (reuses public.notifications + get_notifications as-is):
--   'answer_removed'  answer_id  = the removed answer (preview = owner's own text)
--   'comment_removed' comment_id = the removed comment, answer_id = its parent
--   actor_user_id = the OWNER themself (same "system event" convention as
--   'evolution'): the admin's / reporter's identity must never leak through
--   get_notifications' actor_username join. The client renders these types
--   without an actor name.
-- Never a self-notification in the moderation sense: skipped when the caller
-- (admin / reporter) is the content owner. At most one row per removed answer /
-- comment (dedupe on type + answer_id / comment_id).
--
-- Push: same client-invoked split as every other type — lib/supabase.ts's
-- admin.reviewReport / comments.reportComment call notify-engagement only when
-- these RPCs return true (= a removal notification was created by THIS call).
-- The edge function re-verifies everything server-side.
--
-- RUN ORDER: notifications_check_fix.sql first (guarded below).
-- Run in the Supabase dashboard's SQL editor. Idempotent.

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.notifications'::regclass
      and conname = 'notifications_payload_check'
      and pg_get_constraintdef(oid) ilike '%comment_removed%'
  ) then
    raise exception 'notifications constraint not updated yet — run notifications_check_fix.sql first.';
  end if;
end $$;

-- ============================================================
-- 1. Answers — admin_review_report now returns whether a removal
--    notification was created. Body otherwise identical to reports.sql
--    (the only definition of this function in the repo). Return type
--    changes void -> boolean, so drop first (drops grants too — re-granted
--    below).
-- ============================================================
drop function if exists public.admin_review_report(uuid, text);
create or replace function public.admin_review_report(report_id uuid, action text)
returns boolean language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  claimed_answer_id uuid;
  v_owner_id uuid;
  v_notified boolean := false;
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

    -- Notify the owner — own savepoint, a notification problem must never
    -- undo the moderation action itself.
    begin
      select a.user_id into v_owner_id from public.answers a where a.id = claimed_answer_id;

      if v_owner_id is not null
         and v_owner_id is distinct from auth.uid()
         and not exists (
           select 1 from public.notifications n
           where n.type = 'answer_removed' and n.answer_id = claimed_answer_id
         )
      then
        insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id)
        values (v_owner_id, v_owner_id, 'answer_removed', claimed_answer_id);
        v_notified := true;
      end if;
    exception when others then
      raise warning 'admin_review_report: answer_removed notification for % failed: % (%)',
        claimed_answer_id, sqlerrm, sqlstate;
      v_notified := false;
    end;
  else
    update public.answers set is_flagged = false, report_count = 0 where id = claimed_answer_id;
  end if;

  return v_notified;
end;
$$;

revoke all on function public.admin_review_report(uuid, text) from public;
grant execute on function public.admin_review_report(uuid, text) to authenticated;

-- ============================================================
-- 2. Comments — trigger on the is_flagged false -> true transition.
--    Inside report_comment's transaction auth.uid() is the reporter, so
--    a self-report that hides your own comment never notifies you.
-- ============================================================
create or replace function public.on_comment_removed_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  begin
    if new.user_id is not null
       and new.user_id is distinct from auth.uid()
       and not exists (
         select 1 from public.notifications n
         where n.type = 'comment_removed' and n.comment_id = new.id
       )
    then
      insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id, comment_id)
      values (new.user_id, new.user_id, 'comment_removed', new.answer_id, new.id);
    end if;
  exception when others then
    raise warning 'on_comment_removed_notify: comment % failed: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;

drop trigger if exists on_comment_removed_notify on public.comments;
create trigger on_comment_removed_notify
  after update of is_flagged on public.comments
  for each row
  when (old.is_flagged = false and new.is_flagged = true)
  execute procedure public.on_comment_removed_notify();

-- report_comment now returns whether THIS report removed the comment and
-- created its removal notification (so exactly one client — the reporter
-- whose report crossed the threshold — sends the push). Body otherwise
-- identical to comments.sql. void -> boolean, so drop first.
drop function if exists public.report_comment(uuid, text, text);
create or replace function public.report_comment(p_comment_id uuid, p_reason text, p_note text default null)
returns boolean language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  v_was_flagged boolean;
  v_inserted integer;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;

  select c.is_flagged into v_was_flagged from public.comments c where c.id = p_comment_id;
  if v_was_flagged is null then
    raise exception 'Comment not found';
  end if;

  insert into public.comment_reports (reporter_id, comment_id, reason, note)
  values (caller_id, p_comment_id, p_reason::public.report_reason, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (comment_id, reporter_id) do nothing;
  get diagnostics v_inserted = row_count;

  return v_inserted > 0
    and not v_was_flagged
    and exists (
      select 1 from public.notifications n
      where n.type = 'comment_removed' and n.comment_id = p_comment_id
    );
end;
$$;

revoke all on function public.report_comment(uuid, text, text) from public;
grant execute on function public.report_comment(uuid, text, text) to authenticated;

-- ============================================================
-- Verification — run after applying:
-- 1. select proname, pg_get_function_result(oid) from pg_proc
--    where proname in ('admin_review_report', 'report_comment');  -- both boolean
-- 2. select tgname from pg_trigger where tgname = 'on_comment_removed_notify'; -- 1 row
-- 3. Admin "Entfernen" on a reported answer of user X:
--      select * from public.notifications where type = 'answer_removed'
--      order by created_at desc limit 5;   -- one row, recipient = X
--    "Verwerfen" must NOT create a row. A second "Entfernen" on another
--    report for the same answer must NOT create a second row.
-- 4. Third distinct report on user Y's comment -> one 'comment_removed' row
--    for Y; reports 1 and 2 create nothing.
-- ============================================================
