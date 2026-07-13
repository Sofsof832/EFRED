-- Feed fix: the client query in social.getFeed (lib/supabase.ts) already
-- does the right thing — fetch follows.following_id for the current user,
-- then answers where user_id is in that list. If the Feed tab still shows
-- nothing after following someone who has actually answered, the cause is
-- almost always one of:
--   1) RLS on public.answers never actually allowing reads (re-asserted
--      below — this repo has no migration runner, so schema.sql's
--      "answers_read_all" policy may not be live on your database even
--      though it's in the source file).
--   2) There's genuinely no answer data yet for the people you follow —
--      only the Today screen's real-daily-question path writes rows into
--      answers (see syncAnswerToBackend in app/(tabs)/index.tsx); local
--      mock/bonus rounds and the Solo/Party/Fan-Bühne screens don't.
-- Run this after follows_table.sql, in the Supabase dashboard's SQL editor.

drop policy if exists "answers_select_public" on public.answers;
drop policy if exists "answers_read_all" on public.answers;
create policy "answers_read_all" on public.answers
  for select using (true);

-- Feed also joins questions (for question text) and users (for
-- username/avatar) on each answer row — both need to stay publicly
-- readable too.
drop policy if exists "questions_select_public" on public.questions;
create policy "questions_select_public" on public.questions
  for select using (true);

drop policy if exists "users_select_public" on public.users;
create policy "users_select_public" on public.users
  for select using (true);
