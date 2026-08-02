-- Zeitkapsel (Time Capsule): a solo mode where a player answers an
-- introspective question that gets sealed for 6 months, then resurfaces
-- so they can compare their past answer against a fresh one today.
--
-- Depends on (run first if this is a fresh project):
--   - database/schema.sql (public.users, uuid-ossp extension)
--
-- Run this whole file in the Supabase dashboard's SQL editor. Idempotent —
-- every statement is safe to re-run.

-- ============================================================
-- 1. time_capsule_questions — curated, introspective/open-ended prompts,
--    a separate pool from public.questions (whose "Was wäre wenn"
--    hypotheticals are the wrong tone for a capsule you re-read in 6
--    months). text_de is treated as a natural key purely so this seed
--    block can be re-run without duplicating rows.
-- ============================================================
create table if not exists public.time_capsule_questions (
  id         uuid primary key default uuid_generate_v4(),
  text_de    text not null,
  text_ar    text not null,
  text_en    text,
  category   text not null default 'time_capsule',
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  unique (text_de)
);

insert into public.time_capsule_questions (text_de, text_ar, text_en) values
  ('Wie würdest du dein Leben gerade in einem Satz beschreiben?', 'كيف تصف حياتك الآن في جملة واحدة؟', 'How would you describe your life right now in one sentence?'),
  ('Was macht dich gerade am meisten stolz?', 'ما الذي يجعلك فخوراً بنفسك أكثر الآن؟', 'What makes you most proud right now?'),
  ('Was war deine größte Lektion der letzten 6 Monate?', 'ما أكبر درس تعلمته في الأشهر الستة الماضية؟', 'What was your biggest lesson of the last 6 months?'),
  ('Wovor hast du gerade am meisten Angst?', 'ما أكثر شيء يخيفك الآن؟', 'What are you most afraid of right now?'),
  ('Was würdest du deinem Ich von vor 6 Monaten sagen wollen?', 'ماذا تريد أن تقول لنفسك قبل 6 أشهر؟', 'What would you want to tell yourself from 6 months ago?'),
  ('Was fehlt dir gerade am meisten in deinem Leben?', 'ما الذي تشعر أنه ينقص حياتك الآن أكثر من أي شيء؟', 'What do you feel is missing most in your life right now?'),
  ('Welchen Moment der letzten Wochen wirst du nie vergessen?', 'ما اللحظة من الأسابيع الماضية التي لن تنساها أبداً؟', 'Which moment from the past few weeks will you never forget?'),
  ('Was hast du dir selbst versprochen, aber noch nicht eingelöst?', 'ما الوعد الذي قطعته لنفسك ولم تفِ به بعد؟', 'What promise have you made to yourself but not kept yet?'),
  ('Wer hat dein Leben in letzter Zeit am meisten verändert?', 'من غيّر حياتك أكثر مؤخراً؟', 'Who has changed your life the most recently?'),
  ('Was würdest du gerade gerne loslassen?', 'ما الذي تودّ التخلي عنه الآن؟', 'What would you like to let go of right now?'),
  ('Wofür bist du dir gerade am dankbarsten?', 'لماذا أنت ممتن أكثر الآن؟', 'What are you most grateful for right now?'),
  ('Was ist gerade dein größter Traum?', 'ما أكبر حلم لديك الآن؟', 'What is your biggest dream right now?'),
  ('Welche Angewohnheit möchtest du in den nächsten 6 Monaten ändern?', 'ما العادة التي تريد تغييرها خلال الأشهر الستة القادمة؟', 'Which habit would you like to change in the next 6 months?'),
  ('Was bedeutet Glück für dich gerade in diesem Moment?', 'ماذا تعني لك السعادة الآن، في هذه اللحظة بالذات؟', 'What does happiness mean to you right now, in this moment?'),
  ('Was würdest du tun, wenn du wüsstest, dass es nicht schiefgehen kann?', 'ماذا كنت ستفعل لو علمت أن الأمور لن تسوء أبداً؟', 'What would you do if you knew it couldn''t go wrong?'),
  ('Wie hat sich deine Sicht auf dich selbst dieses Jahr verändert?', 'كيف تغيّرت نظرتك لنفسك هذا العام؟', 'How has your view of yourself changed this year?'),
  ('Was ist die ehrlichste Sache, die du gerade über dich sagen kannst?', 'ما أصدق شيء يمكنك قوله عن نفسك الآن؟', 'What''s the most honest thing you can say about yourself right now?'),
  ('Welche Entscheidung hat dein Leben zuletzt am meisten geprägt?', 'أي قرار شكّل حياتك أكثر مؤخراً؟', 'Which decision has shaped your life the most recently?'),
  ('Was würdest du dein zukünftiges Ich gerne fragen?', 'ماذا تودّ أن تسأل نفسك المستقبلية؟', 'What would you like to ask your future self?'),
  ('Wo siehst du dich in 6 Monaten?', 'أين ترى نفسك بعد 6 أشهر؟', 'Where do you see yourself in 6 months?')
on conflict (text_de) do nothing;

-- ============================================================
-- 2. time_capsule_entries — sealed answers. Cadence is enforced in
--    submit_time_capsule_entry below (at most one new entry per calendar
--    month), not by a DB constraint — a player can accumulate several
--    still-sealed entries over time (one per month they sealed one), each
--    unsealing independently 6 months after its own creation.
-- ============================================================
create table if not exists public.time_capsule_entries (
  id              uuid primary key default uuid_generate_v4(),
  user_id         uuid not null references public.users(id) on delete cascade,
  question_id     uuid not null references public.time_capsule_questions(id) on delete cascade,
  answer_text     text not null check (char_length(answer_text) <= 500 and char_length(trim(answer_text)) > 0),
  -- Filled in during the reveal flow, once sealed_until has passed — the
  -- player's "how would you answer today" reflection. Null until then.
  new_answer_text text check (new_answer_text is null or char_length(new_answer_text) <= 500),
  new_answer_at   timestamptz,
  sealed_until    timestamptz not null default (now() + interval '6 months'),
  -- Purely a UI marker ("has the player watched the unlock animation for
  -- this capsule yet") — answer_text is already visible once
  -- now() >= sealed_until regardless of this flag (see
  -- get_my_time_capsule_entries below). It is NOT a secrecy gate, so
  -- there is no security reason to hide answer_text behind it too.
  revealed_at     timestamptz,
  created_at      timestamptz not null default now()
);

-- Superseded by the monthly-cadence check in submit_time_capsule_entry —
-- a player answering one capsule per month for more than 20 months would
-- eventually run out of unanswered questions anyway (get_time_capsule_question
-- excludes those), so a per-question uniqueness constraint is no longer
-- the right cadence limiter. Drops the constraint on installs where this
-- file already ran under the old model; a no-op on a fresh install.
alter table public.time_capsule_entries drop constraint if exists time_capsule_entries_user_id_question_id_key;

create index if not exists idx_time_capsule_entries_user on public.time_capsule_entries(user_id);
-- submit_time_capsule_entry's monthly-cadence check below.
create index if not exists idx_time_capsule_entries_user_created on public.time_capsule_entries(user_id, created_at);

alter table public.time_capsule_entries enable row level security;

drop policy if exists "tc_entries_select_own" on public.time_capsule_entries;
create policy "tc_entries_select_own" on public.time_capsule_entries
  for select using (auth.uid() = user_id);

-- Actual inserts go through submit_time_capsule_entry (SECURITY DEFINER,
-- below) so sealed_until/uniqueness are computed and checked server-side
-- in one place — this policy exists so RLS still holds even if security
-- definer weren't there, same discipline as reactions.sql/comments.sql.
drop policy if exists "tc_entries_insert_own" on public.time_capsule_entries;
create policy "tc_entries_insert_own" on public.time_capsule_entries
  for insert with check (auth.uid() = user_id);

-- A plain "auth.uid() = user_id" update policy would let a client PATCH
-- sealed_until (or revealed_at, or answer_text) directly via PostgREST
-- and unseal their own capsule instantly — the entire feature is the
-- 6-month wait, so that's not a theoretical hole. The trigger below is
-- the actual gate; this policy only decides WHO may attempt an update at
-- all, same "kept consistent, not the real enforcement" pattern as
-- reactions.sql's update/delete policies.
drop policy if exists "tc_entries_update_own" on public.time_capsule_entries;
create policy "tc_entries_update_own" on public.time_capsule_entries
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- 3. Column-change guard — the real defense behind tc_entries_update_own.
--    Only two transitions are ever allowed on an update:
--      a) setting new_answer_text/new_answer_at (the reflection step),
--         only once the capsule is actually unsealed.
--      b) revealed_at flipping from null to now(), only once unsealed —
--         mirrors reveal_time_capsule_entry's own guard so the trigger
--         still holds even for that function's own UPDATE statement.
--    Any other column changing (answer_text, question_id, user_id,
--    sealed_until, created_at, or revealed_at/new_answer_text outside
--    those exact transitions) is rejected outright. Applies to every
--    UPDATE regardless of caller, including the SECURITY DEFINER RPCs
--    below — triggers are not bypassed by SECURITY DEFINER, only RLS is.
-- ============================================================
create or replace function public.enforce_time_capsule_entry_update()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.question_id is distinct from old.question_id
    or new.answer_text is distinct from old.answer_text
    or new.sealed_until is distinct from old.sealed_until
    or new.created_at is distinct from old.created_at
  then
    raise exception 'time_capsule_entries: this field cannot be changed after creation';
  end if;

  if new.revealed_at is distinct from old.revealed_at then
    if old.revealed_at is not null or new.revealed_at is null or old.sealed_until > now() then
      raise exception 'time_capsule_entries: revealed_at can only be set once, after sealed_until has passed';
    end if;
  end if;

  if new.new_answer_text is distinct from old.new_answer_text
    or new.new_answer_at is distinct from old.new_answer_at
  then
    if old.sealed_until > now() then
      raise exception 'time_capsule_entries: cannot write a reflection before sealed_until has passed';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists tc_entries_enforce_update on public.time_capsule_entries;
create trigger tc_entries_enforce_update
  before update on public.time_capsule_entries
  for each row execute procedure public.enforce_time_capsule_entry_update();

-- ============================================================
-- 4. get_time_capsule_question — one active question the caller hasn't
--    already answered, random. Excludes every question with an existing
--    entry for this user across ALL of their entries, not scoped to the
--    current month — the monthly cadence (submit_time_capsule_entry
--    below) limits how often a player can seal a NEW capsule, it has no
--    bearing on which questions are still unseen. Same shape as
--    get_random_question in random_question_rpc.sql.
-- ============================================================
create or replace function public.get_time_capsule_question()
returns table (id uuid, text_de text, text_ar text, text_en text)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select q.id, q.text_de, q.text_ar, q.text_en
  from public.time_capsule_questions q
  where q.is_active = true
    and not exists (
      select 1 from public.time_capsule_entries e
      where e.user_id = auth.uid() and e.question_id = q.id
    )
  order by random()
  limit 1;
$$;

revoke all on function public.get_time_capsule_question() from public;
grant execute on function public.get_time_capsule_question() to authenticated;

-- ============================================================
-- 5. submit_time_capsule_entry — seals p_answer_text against
--    p_question_id for 6 months. Cadence is one NEW capsule per calendar
--    month (created_at >= date_trunc('month', now())), replacing the old
--    unique(user_id, question_id) constraint as the rate limiter — see
--    the time_capsule_entries comment above. Both exceptions below are
--    raised with a distinguishable prefix (MONTHLY_LIMIT_REACHED /
--    ALREADY_ANSWERED) so the write modal can react differently to each
--    instead of showing one generic failure.
-- ============================================================
create or replace function public.submit_time_capsule_entry(p_question_id uuid, p_answer_text text)
returns table (id uuid, sealed_until timestamptz)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  new_row public.time_capsule_entries;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_answer_text is null or char_length(trim(p_answer_text)) = 0 then
    raise exception 'Answer cannot be empty';
  end if;
  if char_length(p_answer_text) > 500 then
    raise exception 'Answer too long';
  end if;
  -- Table alias + qualified column required, not just style: this
  -- function's RETURNS TABLE (id uuid, …) implicitly declares `id` as a
  -- PL/pgSQL OUT-parameter variable for the whole function body, so a
  -- bare `id` here is ambiguous between that variable and
  -- time_capsule_questions' own id column (42702) — same bug class as
  -- category_journeys.sql's submit_journey_answer.
  if not exists (select 1 from public.time_capsule_questions tcq where tcq.id = p_question_id and tcq.is_active = true) then
    raise exception 'Unknown or inactive question';
  end if;
  -- One new capsule per calendar month — the client's write-prompt card
  -- already hides itself once this month's slot is used (see
  -- components/TimeCapsuleCard.tsx), so hitting this is realistically
  -- only a race (e.g. the same account open on two devices).
  if exists (
    select 1 from public.time_capsule_entries
    where user_id = caller_id and created_at >= date_trunc('month', now())
  ) then
    raise exception 'MONTHLY_LIMIT_REACHED: only one time capsule per calendar month';
  end if;
  -- Defense in depth against re-answering the same question: in normal
  -- use get_time_capsule_question already excludes it, so this only
  -- fires if a client held onto a stale question id across the boundary
  -- of the player answering it some other way.
  if exists (select 1 from public.time_capsule_entries where user_id = caller_id and question_id = p_question_id) then
    raise exception 'ALREADY_ANSWERED: this question is already sealed';
  end if;

  insert into public.time_capsule_entries (user_id, question_id, answer_text)
  values (caller_id, p_question_id, p_answer_text)
  returning * into new_row;

  return query select new_row.id, new_row.sealed_until;
end;
$$;

revoke all on function public.submit_time_capsule_entry(uuid, text) from public;
grant execute on function public.submit_time_capsule_entry(uuid, text) to authenticated;

-- ============================================================
-- 6. get_my_time_capsule_entries — every capsule the caller has ever
--    sealed, newest first. answer_text is redacted server-side (not just
--    hidden client-side) while still sealed — the actual secrecy
--    boundary, per the revealed_at comment on the table above.
-- ============================================================
create or replace function public.get_my_time_capsule_entries()
returns table (
  id               uuid,
  question_id      uuid,
  question_text_de text,
  question_text_ar text,
  question_text_en text,
  answer_text      text,
  new_answer_text  text,
  is_sealed        boolean,
  sealed_until     timestamptz,
  revealed_at      timestamptz,
  created_at       timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    e.id,
    e.question_id,
    q.text_de,
    q.text_ar,
    q.text_en,
    case when now() < e.sealed_until then null else e.answer_text end,
    e.new_answer_text,
    now() < e.sealed_until as is_sealed,
    e.sealed_until,
    e.revealed_at,
    e.created_at
  from public.time_capsule_entries e
  join public.time_capsule_questions q on q.id = e.question_id
  where e.user_id = auth.uid()
  order by e.created_at desc;
$$;

revoke all on function public.get_my_time_capsule_entries() from public;
grant execute on function public.get_my_time_capsule_entries() to authenticated;

-- ============================================================
-- 7. reveal_time_capsule_entry — flips the "seen the unlock animation"
--    marker. Only callable once sealed_until has passed; a no-op-by-
--    exception on an already-revealed or still-sealed entry.
-- ============================================================
create or replace function public.reveal_time_capsule_entry(p_entry_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;

  update public.time_capsule_entries
  set revealed_at = now()
  where id = p_entry_id
    and user_id = caller_id
    and sealed_until <= now()
    and revealed_at is null;

  if not found then
    raise exception 'Entry not found, not yours, still sealed, or already revealed';
  end if;
end;
$$;

revoke all on function public.reveal_time_capsule_entry(uuid) from public;
grant execute on function public.reveal_time_capsule_entry(uuid) to authenticated;

-- ============================================================
-- 8. submit_time_capsule_reflection — the "how would you answer today"
--    step. Not in the original spec's RPC list, added because the
--    reveal flow needs somewhere to persist the fresh answer for the
--    past-vs-present comparison, and RLS alone can't safely allow a
--    direct client UPDATE of new_answer_text without also risking the
--    other columns (see tc_entries_update_own above) — routing it
--    through a SECURITY DEFINER RPC keeps the write surface to exactly
--    this one field, same reasoning as every other RPC in this file.
-- ============================================================
create or replace function public.submit_time_capsule_reflection(p_entry_id uuid, p_new_answer_text text)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_new_answer_text is null or char_length(trim(p_new_answer_text)) = 0 then
    raise exception 'Answer cannot be empty';
  end if;
  if char_length(p_new_answer_text) > 500 then
    raise exception 'Answer too long';
  end if;

  update public.time_capsule_entries
  set new_answer_text = p_new_answer_text, new_answer_at = now()
  where id = p_entry_id
    and user_id = caller_id
    and sealed_until <= now();

  if not found then
    raise exception 'Entry not found, not yours, or still sealed';
  end if;
end;
$$;

revoke all on function public.submit_time_capsule_reflection(uuid, text) from public;
grant execute on function public.submit_time_capsule_reflection(uuid, text) to authenticated;
