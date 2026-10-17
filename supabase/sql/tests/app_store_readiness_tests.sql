-- supabase/sql/tests/app_store_readiness_tests.sql
--
-- Assertion tests for the App Store readiness fixes (2026-10-04):
--   account_deletion_profile_question_fix.sql
--   answer_content_filter.sql
--   block_enforcement.sql
--   user_suspension.sql
--   notification_block_visibility.sql
--   user_suspension_extend.sql
--
-- Run AFTER those four files, in the Supabase SQL editor. Everything runs
-- inside one transaction that is ROLLED BACK at the end — it creates three
-- throwaway users (…@readiness-test.invalid) and leaves nothing behind.
-- Any failed assertion raises an exception ("ASSERT FAILED: …") and aborts
-- the run; a clean run ends with the NOTICE "ALL READINESS TESTS PASSED".
--
-- Simulates a signed-in admin only where an RPC checks is_admin() (via the
-- request.jwt.claims setting auth.uid() reads); all other inserts run as the
-- SQL editor's role, so the BEFORE INSERT triggers under test fire exactly
-- as they do for app requests.

begin;

create temp table t_ids (k text primary key, v uuid not null) on commit drop;
insert into t_ids values
  ('a', gen_random_uuid()),   -- has a Profile Question; blocks B; gets deleted
  ('b', gen_random_uuid()),   -- blocked by A
  ('c', gen_random_uuid()),   -- bystander, later suspended
  ('pq', gen_random_uuid()),  -- A's Profile Question
  ('dq', gen_random_uuid()),  -- a regular (daily) question
  ('dq2', gen_random_uuid()), -- a second daily question: one daily answer per (question, user) — daily_answer_unique.sql
  ('room', gen_random_uuid());

create or replace function pg_temp.id(p_k text) returns uuid language sql as $$ select v from t_ids where k = p_k $$;

-- ── Fixtures (before any block exists) ───────────────────────────
insert into auth.users (id, email) select v, k || '@readiness-test.invalid' from t_ids where k in ('a','b','c');
insert into public.users (id, username, display_name)
  select v, 'zz_ready_' || k || '_' || left(v::text, 6), 'zz readiness ' || k from t_ids where k in ('a','b','c');

insert into public.questions (id, text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily, profile_owner_id, profile_question_date)
values (pg_temp.id('pq'), 'zz pq', 'zz pq', 'zz pq', 'standard', 'profile', false, true, false, pg_temp.id('a'), (now() at time zone 'utc')::date);
insert into public.questions (id, text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily)
values (pg_temp.id('dq'), 'zz dq', 'zz dq', 'zz dq', 'standard', 'mixed', false, false, false);
insert into public.questions (id, text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily)
values (pg_temp.id('dq2'), 'zz dq2', 'zz dq2', 'zz dq2', 'standard', 'mixed', false, false, false);
insert into public.rooms (id, code) values (pg_temp.id('room'), 'ZZ' || upper(left(md5(random()::text), 4)));

-- ============================================================
-- 1. Answer moderation (answer_content_filter.sql)
-- ============================================================
do $$
declare v_failed boolean;
begin
  -- normal text: Daily and Party accepted
  insert into public.answers (question_id, user_id, text, language) values (pg_temp.id('dq'), pg_temp.id('a'), 'zz a daily answer', 'de');
  insert into public.answers (question_id, user_id, room_id, text, language) values (pg_temp.id('dq'), pg_temp.id('a'), pg_temp.id('room'), 'zz a party answer', 'de');
  insert into public.answers (question_id, user_id, text, language) values (pg_temp.id('dq2'), pg_temp.id('a'), '(keine Antwort)', 'de');

  -- banned word: Daily rejected
  v_failed := false;
  begin
    insert into public.answers (question_id, user_id, text, language) values (pg_temp.id('dq'), pg_temp.id('a'), 'what the fuck', 'de');
  exception when others then
    v_failed := sqlerrm ilike '%disallowed language%';
  end;
  if not v_failed then raise exception 'ASSERT FAILED: daily answer with banned word was accepted'; end if;

  -- banned word: Party rejected
  v_failed := false;
  begin
    insert into public.answers (question_id, user_id, room_id, text, language) values (pg_temp.id('dq'), pg_temp.id('a'), pg_temp.id('room'), 'SCHEISSE', 'de');
  exception when others then
    v_failed := sqlerrm ilike '%disallowed language%';
  end;
  if not v_failed then raise exception 'ASSERT FAILED: party answer with banned word was accepted'; end if;

  -- the shared filter comments/Profile Questions use still works
  if not public.check_comment_text('du arschloch') then raise exception 'ASSERT FAILED: check_comment_text no longer flags banned words'; end if;
  if public.check_comment_text('ein ganz normaler kommentar') then raise exception 'ASSERT FAILED: check_comment_text flags clean text'; end if;
end $$;

-- more fixtures used below (still no block)
insert into public.answers (question_id, user_id, text, language, is_profile_question)
  values (pg_temp.id('pq'), pg_temp.id('b'), 'zz b answers a''s profile question', 'de', true);
insert into public.answers (question_id, user_id, text, language) values (pg_temp.id('dq'), pg_temp.id('b'), 'zz b daily answer', 'de');
insert into public.comments (answer_id, user_id, text)
  select a.id, pg_temp.id('a'), 'zz a comments on b' from public.answers a where a.user_id = pg_temp.id('b') and a.text = 'zz b daily answer';
insert into public.follows (follower_id, following_id) values (pg_temp.id('b'), pg_temp.id('a'));
insert into public.follows (follower_id, following_id) values (pg_temp.id('a'), pg_temp.id('c'));
insert into public.push_tokens (user_id, expo_push_token, platform) values (pg_temp.id('a'), 'ExponentPushToken[zz-readiness]', 'ios');
-- B reacts to A's answer BEFORE the block (later: the emoji switch must fail)
insert into public.reactions (answer_id, user_id, emoji)
  select id, pg_temp.id('b'), '😂' from public.answers where user_id = pg_temp.id('a') and text = 'zz a daily answer';
insert into public.xp_events (user_id, amount) values (pg_temp.id('a'), 10);

-- ============================================================
-- 2. Blocking (block_enforcement.sql) — A blocks B
-- ============================================================
-- The fixtures above ran the real notification triggers (B follows A, B
-- answers A's Profile Question, B reacts to A, A comments on B) — those
-- notifications are HISTORY from before the block and stay in the table.
-- Snapshot them: the rule under test is "no NEW notification after the
-- block", not "history is deleted".
create temp table t_pre_block_notifs on commit drop as
  select n.id from public.notifications n
   where (n.recipient_user_id = pg_temp.id('a') and n.actor_user_id = pg_temp.id('b'))
      or (n.recipient_user_id = pg_temp.id('b') and n.actor_user_id = pg_temp.id('a'));

insert into public.blocked_users (blocker_user_id, blocked_user_id) values (pg_temp.id('a'), pg_temp.id('b'));

do $$
declare
  v_failed boolean;
  v_a_answer uuid;
  v_b_answer uuid;
  v_a_comment uuid;
  v_n int;
begin
  select id into v_a_answer from public.answers where user_id = pg_temp.id('a') and text = 'zz a daily answer';
  select id into v_b_answer from public.answers where user_id = pg_temp.id('b') and text = 'zz b daily answer';
  select id into v_a_comment from public.comments where user_id = pg_temp.id('a') limit 1;

  -- the block removed B's existing follow of A
  if exists (select 1 from public.follows where follower_id = pg_temp.id('b') and following_id = pg_temp.id('a')) then
    raise exception 'ASSERT FAILED: follow B->A survived the block';
  end if;

  -- B can't comment on A's answer
  v_failed := false;
  begin insert into public.comments (answer_id, user_id, text) values (v_a_answer, pg_temp.id('b'), 'zz b comments on a');
  exception when others then v_failed := sqlerrm ilike '%interaction blocked%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: blocked user could comment'; end if;

  -- ... and not the other way round either (both directions)
  v_failed := false;
  begin insert into public.comments (answer_id, user_id, text) values (v_b_answer, pg_temp.id('a'), 'zz a comments on b again');
  exception when others then v_failed := sqlerrm ilike '%interaction blocked%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: blocker could still comment on the blocked user'; end if;

  -- B can't react to A's answer
  v_failed := false;
  begin insert into public.reactions (answer_id, user_id, emoji) values (v_a_answer, pg_temp.id('b'), '😂');
  exception when others then v_failed := sqlerrm ilike '%interaction blocked%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: blocked user could react'; end if;

  -- ... and can't switch the emoji of a reaction made before the block
  v_failed := false;
  begin update public.reactions set emoji = '🔥' where answer_id = v_a_answer and user_id = pg_temp.id('b');
  exception when others then v_failed := sqlerrm ilike '%interaction blocked%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: blocked user could switch an existing reaction'; end if;

  -- B can't react to A's comment
  v_failed := false;
  begin insert into public.comment_reactions (comment_id, user_id, emoji) values (v_a_comment, pg_temp.id('b'), '🔥');
  exception when others then v_failed := sqlerrm ilike '%interaction blocked%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: blocked user could react to a comment'; end if;

  -- B can't follow A
  v_failed := false;
  begin insert into public.follows (follower_id, following_id) values (pg_temp.id('b'), pg_temp.id('a'));
  exception when others then v_failed := sqlerrm ilike '%interaction blocked%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: blocked user could follow'; end if;

  -- B can't answer A's Profile Question again
  v_failed := false;
  begin insert into public.answers (question_id, user_id, text, language, is_profile_question) values (pg_temp.id('pq'), pg_temp.id('b'), 'zz again', 'de', true);
  exception when others then v_failed := sqlerrm ilike '%interaction blocked%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: blocked user could answer the blocker''s Profile Question'; end if;

  -- No NEW notification after the block, in either direction: neither via
  -- the rejected interactions above (their notify triggers never fire) nor
  -- via a direct insert (central guard drops it). Covers B->A and A->B.
  insert into public.notifications (recipient_user_id, actor_user_id, type) values (pg_temp.id('a'), pg_temp.id('b'), 'follow');
  insert into public.notifications (recipient_user_id, actor_user_id, type) values (pg_temp.id('b'), pg_temp.id('a'), 'follow');
  insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id) values (pg_temp.id('a'), pg_temp.id('b'), 'reaction', v_a_answer);
  insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id) values (pg_temp.id('b'), pg_temp.id('a'), 'reaction', v_b_answer);
  select count(*) into v_n from public.notifications n
   where ((n.recipient_user_id = pg_temp.id('a') and n.actor_user_id = pg_temp.id('b'))
       or (n.recipient_user_id = pg_temp.id('b') and n.actor_user_id = pg_temp.id('a')))
     and n.id not in (select id from t_pre_block_notifs);
  if v_n <> 0 then raise exception 'ASSERT FAILED: % new notification(s) between blocked users after the block', v_n; end if;

  -- History is kept (no retroactive deletion) ...
  if (select count(*) from public.notifications where id in (select id from t_pre_block_notifs))
     <> (select count(*) from t_pre_block_notifs) then
    raise exception 'ASSERT FAILED: pre-block notifications were deleted';
  end if;
  -- ... but hidden from the blocked pair's list and badge
  -- (notification_block_visibility.sql), in both directions.
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('a'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id('a')::text, true);
  if exists (select 1 from public.get_notifications(100) g where g.actor_user_id = pg_temp.id('b')) then
    raise exception 'ASSERT FAILED: A still sees notifications from blocked B';
  end if;
  if public.get_unread_notification_count() <> (select count(*) from public.notifications
       where recipient_user_id = pg_temp.id('a') and is_read = false and actor_user_id <> pg_temp.id('b')) then
    raise exception 'ASSERT FAILED: A''s unread badge still counts blocked B';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('b'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id('b')::text, true);
  if exists (select 1 from public.get_notifications(100) g where g.actor_user_id = pg_temp.id('a')) then
    raise exception 'ASSERT FAILED: B still sees notifications from A (block works both ways)';
  end if;

  -- an unrelated user (C) is unaffected
  insert into public.comments (answer_id, user_id, text) values (v_a_answer, pg_temp.id('c'), 'zz c comments on a');
  insert into public.reactions (answer_id, user_id, emoji) values (v_a_answer, pg_temp.id('c'), '🤝');
  insert into public.notifications (recipient_user_id, actor_user_id, type) values (pg_temp.id('a'), pg_temp.id('c'), 'follow');
  -- routing for non-blocked users is unchanged: C's notifications reach A
  -- and show up in A's list (the comment + reaction above notified A via
  -- the normal triggers, the follow via the direct insert)
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('a'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id('a')::text, true);
  select count(*) into v_n from public.get_notifications(100) g where g.actor_user_id = pg_temp.id('c');
  if v_n < 1 then raise exception 'ASSERT FAILED: notifications from an unblocked user are missing'; end if;
  -- self-notifications (evolution / answer_removed / comment_removed use
  -- actor = recipient) still work
  insert into public.notifications (recipient_user_id, actor_user_id, type) values (pg_temp.id('b'), pg_temp.id('b'), 'evolution');
  select count(*) into v_n from public.notifications where recipient_user_id = pg_temp.id('b') and actor_user_id = pg_temp.id('b');
  if v_n <> 1 then raise exception 'ASSERT FAILED: self-notification was dropped'; end if;
end $$;

-- ============================================================
-- 3. Suspension (user_suspension.sql)
-- ============================================================
insert into public.admin_flags (user_id, is_admin) values (pg_temp.id('a'), true);

do $$
declare
  v_failed boolean;
  v_report uuid;
  v_ok boolean;
begin
  -- Report -> admin removes -> author gets the answer_removed notification
  insert into public.reports (answer_id, reporter_id, reason)
    select id, pg_temp.id('c'), 'spam' from public.answers where text = 'zz b daily answer'
    returning id into v_report;
  -- a non-admin can't review
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('c'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id('c')::text, true);
  v_failed := false;
  begin perform public.admin_review_report(v_report, 'remove');
  exception when others then v_failed := sqlerrm ilike '%forbidden%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: non-admin could review a report'; end if;
  -- the admin can
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('a'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id('a')::text, true);
  v_ok := public.admin_review_report(v_report, 'remove');
  if not exists (select 1 from public.answers where text = 'zz b daily answer' and is_flagged) then
    raise exception 'ASSERT FAILED: removed answer is not hidden (is_flagged)';
  end if;
  if not v_ok or not exists (select 1 from public.notifications n join public.answers a on a.id = n.answer_id
                where n.type = 'answer_removed' and n.recipient_user_id = pg_temp.id('b') and a.text = 'zz b daily answer') then
    raise exception 'ASSERT FAILED: author got no answer_removed notification';
  end if;

  -- admin (A) suspends the author (C) of a reported answer
  insert into public.answers (question_id, user_id, text, language) values (pg_temp.id('dq'), pg_temp.id('c'), 'zz c reported answer', 'de');
  insert into public.reports (answer_id, reporter_id, reason)
    select id, pg_temp.id('b'), 'offensive' from public.answers where text = 'zz c reported answer'
    returning id into v_report;
  v_ok := public.admin_suspend_report_author(v_report, 'readiness test');
  if not v_ok then raise exception 'ASSERT FAILED: admin_suspend_report_author returned false'; end if;

  v_failed := false;
  begin insert into public.answers (question_id, user_id, text, language) values (pg_temp.id('dq2'), pg_temp.id('c'), 'zz c after suspension', 'de');
  exception when others then v_failed := sqlerrm ilike '%account suspended%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: suspended user could post an answer'; end if;

  v_failed := false;
  begin insert into public.follows (follower_id, following_id) values (pg_temp.id('c'), pg_temp.id('b'));
  exception when others then v_failed := sqlerrm ilike '%account suspended%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: suspended user could follow'; end if;

  -- user_suspension_extend.sql: no room creation, joining, voting, couple
  -- agreement or question submission while suspended (C is suspended here)
  v_failed := false;
  begin insert into public.rooms (code, host_id) values ('ZZSUSP', pg_temp.id('c'));
  exception when others then v_failed := sqlerrm ilike '%account suspended%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: suspended user could create a room'; end if;

  v_failed := false;
  begin insert into public.room_participants (room_id, user_id) values (pg_temp.id('room'), pg_temp.id('c'));
  exception when others then v_failed := sqlerrm ilike '%account suspended%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: suspended user could join a room'; end if;

  v_failed := false;
  begin insert into public.votes (answer_id, voter_id, room_id)
    select id, pg_temp.id('c'), pg_temp.id('room') from public.answers where text = 'zz a party answer';
  exception when others then v_failed := sqlerrm ilike '%account suspended%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: suspended user could vote'; end if;

  v_failed := false;
  begin insert into public.couple_agreements (room_id, round_number, user_id, agreed) values (pg_temp.id('room'), 1, pg_temp.id('c'), true);
  exception when others then v_failed := sqlerrm ilike '%account suspended%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: suspended user could create a couple agreement'; end if;

  v_failed := false;
  begin insert into public.question_submissions (user_id, text_de, category) values (pg_temp.id('c'), 'zz', 'general');
  exception when others then v_failed := sqlerrm ilike '%account suspended%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: suspended user could submit a question'; end if;

  -- a NOT suspended user (B) still can do all of these
  insert into public.room_participants (room_id, user_id) values (pg_temp.id('room'), pg_temp.id('b'));
  insert into public.question_submissions (user_id, text_de, category) values (pg_temp.id('b'), 'zz', 'general');

  -- admin (A, claims set above): list shows C; direct suspend + unsuspend
  if not exists (select 1 from public.admin_list_suspensions() l where l.user_id = pg_temp.id('c')) then
    raise exception 'ASSERT FAILED: admin_list_suspensions misses the suspended user';
  end if;
  perform public.admin_suspend_user(pg_temp.id('b'), 'readiness test');
  if not public.is_user_suspended(pg_temp.id('b')) then raise exception 'ASSERT FAILED: admin_suspend_user had no effect'; end if;
  perform public.admin_suspend_user(pg_temp.id('b'), 'again');  -- idempotent, no error
  perform public.admin_unsuspend_user(pg_temp.id('b'));
  if public.is_user_suspended(pg_temp.id('b')) then raise exception 'ASSERT FAILED: admin_unsuspend_user had no effect'; end if;
  v_failed := false;
  begin perform public.admin_suspend_user(pg_temp.id('a'), 'self');
  exception when others then v_failed := sqlerrm ilike '%cannot suspend yourself%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: admin could suspend themselves'; end if;

  -- a non-admin can't suspend anyone
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('b'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id('b')::text, true);
  v_failed := false;
  begin perform public.admin_suspend_report_author(v_report, 'nope');
  exception when others then v_failed := sqlerrm ilike '%not authorized%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: non-admin could suspend'; end if;
  v_failed := false;
  begin perform public.admin_suspend_user(pg_temp.id('a'), 'nope');
  exception when others then v_failed := sqlerrm ilike '%not authorized%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: non-admin could suspend directly'; end if;
  v_failed := false;
  begin perform * from public.admin_list_suspensions();
  exception when others then v_failed := sqlerrm ilike '%not authorized%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: non-admin could list suspensions'; end if;
  v_failed := false;
  begin perform public.admin_unsuspend_user(pg_temp.id('c'));
  exception when others then v_failed := sqlerrm ilike '%not authorized%'; end;
  if not v_failed then raise exception 'ASSERT FAILED: non-admin could unsuspend'; end if;
  -- anon/authenticated privileges on the admin RPCs and internal helpers
  if has_function_privilege('anon', 'public.admin_suspend_user(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.admin_list_suspensions()', 'execute')
     or has_function_privilege('anon', 'public.admin_unsuspend_user(uuid)', 'execute') then
    raise exception 'ASSERT FAILED: anon can execute an admin suspension RPC';
  end if;
  if has_function_privilege('authenticated', 'public.is_user_suspended(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.enforce_not_suspended()', 'execute') then
    raise exception 'ASSERT FAILED: users can execute internal suspension helpers';
  end if;

  -- admin lifts it -> C can post again
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('a'), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.id('a')::text, true);
  perform public.admin_unsuspend_user(pg_temp.id('c'));
  insert into public.answers (question_id, user_id, text, language) values (pg_temp.id('dq2'), pg_temp.id('c'), 'zz c after unsuspend', 'de');
end $$;

-- ============================================================
-- 4. Account deletion with a published Profile Question
--    (account_deletion_profile_question_fix.sql) — the failing case
-- ============================================================
do $$
declare v_n int;
begin
  -- what delete-account does: personal data in one call, then the auth
  -- user (auth.admin.deleteUser) whose cascade removes public.users
  perform public.delete_user_account_data(pg_temp.id('a'));
  delete from auth.users where id = pg_temp.id('a');

  if exists (select 1 from public.users where id = pg_temp.id('a')) then
    raise exception 'ASSERT FAILED: public.users row survived';
  end if;

  -- Profile Question: kept (B's answer hangs off it), fully anonymised
  select count(*) into v_n from public.questions
   where id = pg_temp.id('pq') and profile_owner_id is null and profile_question_date is null and is_active = false;
  if v_n <> 1 then raise exception 'ASSERT FAILED: Profile Question not anonymised'; end if;
  if not exists (select 1 from public.answers where question_id = pg_temp.id('pq') and user_id = pg_temp.id('b')) then
    raise exception 'ASSERT FAILED: another user''s answer to the Profile Question was lost';
  end if;

  -- A's own answers survive anonymised (FK ON DELETE SET NULL)
  if exists (select 1 from public.answers where user_id = pg_temp.id('a')) then
    raise exception 'ASSERT FAILED: answers still reference the deleted user';
  end if;

  -- personal data gone
  if exists (select 1 from public.comments where user_id = pg_temp.id('a')) then raise exception 'ASSERT FAILED: comments left'; end if;
  if exists (select 1 from public.follows where follower_id = pg_temp.id('a') or following_id = pg_temp.id('a')) then raise exception 'ASSERT FAILED: follows left'; end if;
  if exists (select 1 from public.notifications where recipient_user_id = pg_temp.id('a') or actor_user_id = pg_temp.id('a')) then raise exception 'ASSERT FAILED: notifications left'; end if;
  if exists (select 1 from public.push_tokens where user_id = pg_temp.id('a')) then raise exception 'ASSERT FAILED: push tokens left'; end if;
  if exists (select 1 from public.xp_events where user_id = pg_temp.id('a')) then raise exception 'ASSERT FAILED: xp events left'; end if;
  if exists (select 1 from public.blocked_users where blocker_user_id = pg_temp.id('a')) then raise exception 'ASSERT FAILED: block rows left'; end if;

  -- idempotent: running it again for the (now gone) user is a no-op
  perform public.delete_user_account_data(pg_temp.id('a'));

  -- a user WITHOUT a Profile Question still deletes fine (no regression)
  perform public.delete_user_account_data(pg_temp.id('c'));
  delete from auth.users where id = pg_temp.id('c');
  if exists (select 1 from public.users where id = pg_temp.id('c')) then raise exception 'ASSERT FAILED: user C not deleted'; end if;

  raise notice 'ALL READINESS TESTS PASSED';
end $$;

rollback;
