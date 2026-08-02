-- Kategorie-Reisen (Category Journeys): thematic series of curated,
-- personal/open-ended questions (NOT the "Was wäre wenn" hypothetical
-- format — see supabase/sql/random_question_rpc.sql for that pool) that a
-- player works through at their own pace, one journey at a time, earning
-- XP + a badge on completion.
--
-- Depends on (run first if this is a fresh project):
--   - database/schema.sql              (public.users, uuid-ossp extension)
--   - supabase/sql/security_fix_xp_votes.sql (public.level_thresholds —
--     submit_journey_answer below awards journey-completion XP inline
--     rather than through award_xp_event, see section 11's comment)
--
-- Run this whole file in the Supabase dashboard's SQL editor. Idempotent —
-- every statement is safe to re-run.

-- ============================================================
-- 1. journeys — curated series metadata. title_de is treated as a
--    natural key purely so this seed block can be re-run without
--    duplicating rows (same idiom as time_capsule_questions.text_de in
--    supabase/sql/time_capsule.sql).
-- ============================================================
create table if not exists public.journeys (
  id              uuid primary key default uuid_generate_v4(),
  title_de        text not null,
  title_ar        text not null,
  title_en        text,
  description_de  text not null,
  description_ar  text not null,
  description_en  text,
  icon            text not null,
  color           text not null,
  total_questions int not null,
  order_index     int not null,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (title_de)
);

insert into public.journeys
  (title_de, title_ar, title_en, description_de, description_ar, description_en, icon, color, total_questions, order_index)
values
  ('Deine Kindheit', 'طفولتك', 'Your Childhood',
   'Erinnerungen, Spiele und Träume aus einer Zeit, die dich geformt hat.',
   'ذكريات وألعاب وأحلام من زمن شكّلك.',
   'Memories, games, and dreams from the time that shaped you.',
   '🧒', '#D97706', 8, 1),
  ('Wer du wirklich bist', 'من أنت حقاً', 'Who You Really Are',
   'Werte, Ängste und Stärken — ein ehrlicher Blick nach innen.',
   'القيم والمخاوف ونقاط القوة — نظرة صادقة إلى الداخل.',
   'Values, fears, and strengths — an honest look inward.',
   '🪞', '#6D28D9', 8, 2),
  ('Deine Zukunft', 'مستقبلك', 'Your Future',
   'Träume, Ziele und das Vermächtnis, das du hinterlassen willst.',
   'أحلام وأهداف والإرث الذي تريد تركه.',
   'Dreams, goals, and the legacy you want to leave behind.',
   '🔮', '#0F766E', 8, 3),
  ('Deine Beziehungen', 'علاقاتك', 'Your Relationships',
   'Liebe, Freundschaft und Familie — die Menschen, die dich prägen.',
   'الحب والصداقة والعائلة — الأشخاص الذين يشكّلونك.',
   'Love, friendship, and family — the people who shape you.',
   '❤️', '#BE185D', 8, 4),
  ('Deine Welt', 'عالمك', 'Your World',
   'Orte, Kulturen und das Gefühl von Zugehörigkeit.',
   'أماكن وثقافات وشعور الانتماء.',
   'Places, cultures, and the feeling of belonging.',
   '🌍', '#059669', 8, 5)
on conflict (title_de) do nothing;

-- ============================================================
-- 2. journey_questions — 8 curated prompts per journey, ordered.
--    unique(journey_id, order_index) is both the real structural
--    constraint (no two questions share a slot) and what makes the `on
--    conflict` seeding below idempotent.
-- ============================================================
create table if not exists public.journey_questions (
  id          uuid primary key default uuid_generate_v4(),
  journey_id  uuid not null references public.journeys(id) on delete cascade,
  question_de text not null,
  question_ar text not null,
  question_en text,
  order_index int not null,
  created_at  timestamptz not null default now(),
  unique (journey_id, order_index)
);

insert into public.journey_questions (journey_id, question_de, question_ar, question_en, order_index)
select j.id, v.question_de, v.question_ar, v.question_en, v.order_index
from public.journeys j
join (values
  (1, 'Was war dein liebstes Kindheitsspielzeug?', 'ما هي لعبتك المفضلة في طفولتك؟', 'What was your favorite childhood toy?'),
  (2, 'Welches Spiel konntest du stundenlang spielen?', 'ما اللعبة التي كنت تستطيع اللعب بها لساعات؟', 'Which game could you play for hours?'),
  (3, 'Was wolltest du als Kind unbedingt werden, wenn du groß bist?', 'ماذا كنت تريد أن تصبح عندما تكبر؟', 'What did you desperately want to be when you grew up?'),
  (4, 'An welchen Kindheitsgeruch oder -geschmack erinnerst du dich am liebsten?', 'ما رائحة أو طعم من طفولتك تتذكره بحب؟', 'Which childhood smell or taste do you remember most fondly?'),
  (5, 'Wer war dein bester Freund oder deine beste Freundin als Kind?', 'من كان أفضل صديق لك في طفولتك؟', 'Who was your best friend as a child?'),
  (6, 'Was hat dir als Kind am meisten Angst gemacht?', 'ما الذي كان يخيفك أكثر عندما كنت طفلاً؟', 'What scared you the most as a child?'),
  (7, 'Welcher Ort fühlte sich in deiner Kindheit am sichersten an?', 'أي مكان كان يشعرك بالأمان أكثر في طفولتك؟', 'Which place felt safest to you growing up?'),
  (8, 'Was würdest du deinem kindlichen Ich heute gerne sagen?', 'ماذا تودّ أن تقول لطفلك الداخلي اليوم؟', 'What would you like to tell your childhood self today?')
) as v(order_index, question_de, question_ar, question_en) on true
where j.title_de = 'Deine Kindheit'
on conflict (journey_id, order_index) do nothing;

insert into public.journey_questions (journey_id, question_de, question_ar, question_en, order_index)
select j.id, v.question_de, v.question_ar, v.question_en, v.order_index
from public.journeys j
join (values
  (1, 'Welcher Wert ist dir wichtiger als alles andere?', 'ما القيمة الأهم بالنسبة لك من أي شيء آخر؟', 'Which value matters to you more than anything else?'),
  (2, 'Wovor hast du am meisten Respekt in dir selbst?', 'ما الذي تحترمه أكثر في نفسك؟', 'What do you respect most about yourself?'),
  (3, 'Was ist deine größte Stärke, die andere oft übersehen?', 'ما أكبر نقطة قوة فيك يغفل عنها الآخرون غالباً؟', 'What''s your biggest strength that others often overlook?'),
  (4, 'Welche Angst begleitet dich schon dein ganzes Leben?', 'أي خوف رافقك طوال حياتك؟', 'Which fear has stayed with you your whole life?'),
  (5, 'Wann fühlst du dich am meisten wie du selbst?', 'متى تشعر أنك أقرب ما تكون لنفسك الحقيقية؟', 'When do you feel most like yourself?'),
  (6, 'Was würdest du nie gegen deine Überzeugungen tun?', 'ما الذي لن تفعله أبداً ضد قناعاتك؟', 'What would you never do against your own beliefs?'),
  (7, 'Welche Eigenschaft an dir hat sich am meisten verändert?', 'أي صفة فيك تغيّرت أكثر من غيرها؟', 'Which trait about you has changed the most?'),
  (8, 'Wie würdest du dich selbst in drei Worten beschreiben?', 'كيف تصف نفسك في ثلاث كلمات؟', 'How would you describe yourself in three words?')
) as v(order_index, question_de, question_ar, question_en) on true
where j.title_de = 'Wer du wirklich bist'
on conflict (journey_id, order_index) do nothing;

insert into public.journey_questions (journey_id, question_de, question_ar, question_en, order_index)
select j.id, v.question_de, v.question_ar, v.question_en, v.order_index
from public.journeys j
join (values
  (1, 'Wo siehst du dich in zehn Jahren?', 'أين ترى نفسك بعد عشر سنوات؟', 'Where do you see yourself in ten years?'),
  (2, 'Was möchtest du unbedingt noch erleben?', 'ما الذي تريد أن تختبره حتماً في حياتك؟', 'What do you absolutely want to experience someday?'),
  (3, 'Welche Spur möchtest du in der Welt hinterlassen?', 'أي أثر تريد أن تتركه في هذا العالم؟', 'What mark do you want to leave on the world?'),
  (4, 'Was wäre dein größter Erfolg, den du dir vorstellen kannst?', 'ما أعظم نجاح يمكنك تخيله لنفسك؟', 'What would be the greatest success you can imagine for yourself?'),
  (5, 'Welche Angewohnheit möchtest du dir für die Zukunft aneignen?', 'ما العادة التي تريد بناءها من أجل مستقبلك؟', 'Which habit do you want to build for your future?'),
  (6, 'Wovon träumst du, das andere vielleicht verrückt finden?', 'بم تحلم قد يراه الآخرون جنوناً؟', 'What do you dream of that others might find crazy?'),
  (7, 'Was möchtest du, dass man sich an dir erinnert, wenn du nicht mehr da bist?', 'بم تريد أن يتذكرك الناس بعد رحيلك؟', 'What do you want to be remembered for when you''re gone?'),
  (8, 'Wie sieht ein perfekter Tag in deiner Zukunft aus?', 'كيف يبدو يوم مثالي في مستقبلك؟', 'What does a perfect day in your future look like?')
) as v(order_index, question_de, question_ar, question_en) on true
where j.title_de = 'Deine Zukunft'
on conflict (journey_id, order_index) do nothing;

insert into public.journey_questions (journey_id, question_de, question_ar, question_en, order_index)
select j.id, v.question_de, v.question_ar, v.question_en, v.order_index
from public.journeys j
join (values
  (1, 'Was bedeutet Liebe für dich?', 'ماذا يعني لك الحب؟', 'What does love mean to you?'),
  (2, 'Wer hat dich gelehrt, was wahre Freundschaft ist?', 'من علّمك معنى الصداقة الحقيقية؟', 'Who taught you what true friendship is?'),
  (3, 'Welche Beziehung in deinem Leben hat dich am meisten geprägt?', 'أي علاقة في حياتك شكّلتك أكثر من غيرها؟', 'Which relationship in your life has shaped you the most?'),
  (4, 'Was schätzt du am meisten an den Menschen, die dir nahestehen?', 'ما الذي تقدّره أكثر في الأشخاص المقربين منك؟', 'What do you value most in the people close to you?'),
  (5, 'Wie zeigst du jemandem, dass er dir wichtig ist?', 'كيف تُظهر لشخص ما أنه مهم بالنسبة لك؟', 'How do you show someone they matter to you?'),
  (6, 'Welchen Streit oder Konflikt hast du nie vergessen?', 'أي خلاف أو نزاع لم تنسه أبداً؟', 'Which argument or conflict have you never forgotten?'),
  (7, 'Was hast du aus einer schwierigen Beziehung gelernt?', 'ماذا تعلمت من علاقة صعبة مررت بها؟', 'What did you learn from a difficult relationship?'),
  (8, 'Wem solltest du öfter sagen, wie viel er dir bedeutet?', 'من يجب أن تخبره أكثر بمدى أهميته بالنسبة لك؟', 'Who should you tell more often how much they mean to you?')
) as v(order_index, question_de, question_ar, question_en) on true
where j.title_de = 'Deine Beziehungen'
on conflict (journey_id, order_index) do nothing;

insert into public.journey_questions (journey_id, question_de, question_ar, question_en, order_index)
select j.id, v.question_de, v.question_ar, v.question_en, v.order_index
from public.journeys j
join (values
  (1, 'Welcher Ort auf der Welt fühlt sich für dich wie Zuhause an?', 'أي مكان في العالم تشعر أنه وطنك؟', 'Which place in the world feels like home to you?'),
  (2, 'Welche Kultur oder Tradition hat dich am meisten fasziniert?', 'أي ثقافة أو تقليد أدهشك أكثر من غيره؟', 'Which culture or tradition has fascinated you the most?'),
  (3, 'Wo warst du, als du dich am freiesten gefühlt hast?', 'أين كنت عندما شعرت بأكبر قدر من الحرية؟', 'Where were you when you felt the most free?'),
  (4, 'Was vermisst du an einem Ort, an dem du früher gelebt hast?', 'ما الذي تفتقده من مكان عشت فيه سابقاً؟', 'What do you miss about a place you used to live?'),
  (5, 'Welcher Ort steht ganz oben auf deiner Liste, die du noch sehen willst?', 'أي مكان في قمة قائمتك لم تره بعد؟', 'Which place is at the very top of your list to still see?'),
  (6, 'Wann hast du dich zuletzt wirklich zugehörig gefühlt?', 'متى شعرت آخر مرة بأنك تنتمي حقاً؟', 'When did you last truly feel like you belonged?'),
  (7, 'Was bedeutet Heimat für dich?', 'ماذا يعني لك "الوطن"؟', 'What does "home" mean to you?'),
  (8, 'Welcher Teil der Welt hat dich am meisten verändert?', 'أي جزء من العالم غيّرك أكثر من غيره؟', 'Which part of the world has changed you the most?')
) as v(order_index, question_de, question_ar, question_en) on true
where j.title_de = 'Deine Welt'
on conflict (journey_id, order_index) do nothing;

-- ============================================================
-- 3. journey_progress — one row per (user, journey) once they've
--    started it. current_question_index is which slot they'll answer
--    NEXT (0-based) — get_journey_questions' row at that order_index-1...
--    actually order_index is 1-based (see the seed above), so the
--    question the player answers next is the one with
--    order_index = current_question_index + 1. completed_at is null
--    until current_question_index reaches the journey's total_questions.
-- ============================================================
create table if not exists public.journey_progress (
  id                     uuid primary key default uuid_generate_v4(),
  user_id                uuid not null references public.users(id) on delete cascade,
  journey_id             uuid not null references public.journeys(id) on delete cascade,
  current_question_index int not null default 0,
  completed_at           timestamptz,
  xp_awarded             boolean not null default false,
  badge_awarded          boolean not null default false,
  created_at             timestamptz not null default now(),
  unique (user_id, journey_id)
);

create index if not exists idx_journey_progress_user on public.journey_progress(user_id);

alter table public.journey_progress enable row level security;

drop policy if exists "journey_progress_select_own" on public.journey_progress;
create policy "journey_progress_select_own" on public.journey_progress
  for select using (auth.uid() = user_id);

-- Actual writes go through submit_journey_answer (SECURITY DEFINER,
-- section 7) — these policies exist so RLS still holds even if security
-- definer weren't there, same discipline as time_capsule.sql/reactions.sql.
drop policy if exists "journey_progress_insert_own" on public.journey_progress;
create policy "journey_progress_insert_own" on public.journey_progress
  for insert with check (auth.uid() = user_id);

drop policy if exists "journey_progress_update_own" on public.journey_progress;
create policy "journey_progress_update_own" on public.journey_progress
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- 4. Column-change guard — the real defense behind
--    journey_progress_update_own. A plain "auth.uid() = user_id" update
--    policy would let a client directly reset completed_at/xp_awarded/
--    badge_awarded to null/false and replay submit_journey_answer for a
--    free repeated 50 XP + badge grant. This trigger only allows the
--    exact shape of update submit_journey_answer itself performs:
--    current_question_index advancing by exactly one, completed_at only
--    ever set (never cleared) once reached, and xp_awarded/badge_awarded
--    only ever flipping false -> true, only alongside completion.
-- ============================================================
create or replace function public.enforce_journey_progress_update()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.id is distinct from old.id
    or new.user_id is distinct from old.user_id
    or new.journey_id is distinct from old.journey_id
    or new.created_at is distinct from old.created_at
  then
    raise exception 'journey_progress: this field cannot be changed after creation';
  end if;

  if old.completed_at is not null then
    raise exception 'journey_progress: an already-completed journey cannot be updated further';
  end if;

  if new.current_question_index <> old.current_question_index + 1 then
    raise exception 'journey_progress: current_question_index can only advance by exactly one';
  end if;

  if old.xp_awarded and not new.xp_awarded then
    raise exception 'journey_progress: xp_awarded cannot be unset';
  end if;
  if old.badge_awarded and not new.badge_awarded then
    raise exception 'journey_progress: badge_awarded cannot be unset';
  end if;
  if (new.xp_awarded and not old.xp_awarded) and new.completed_at is null then
    raise exception 'journey_progress: xp can only be granted alongside completion';
  end if;
  if (new.badge_awarded and not old.badge_awarded) and new.completed_at is null then
    raise exception 'journey_progress: the badge can only be granted alongside completion';
  end if;

  return new;
end;
$$;

drop trigger if exists journey_progress_enforce_update on public.journey_progress;
create trigger journey_progress_enforce_update
  before update on public.journey_progress
  for each row execute procedure public.enforce_journey_progress_update();

-- The update trigger above only fires on UPDATE — without a matching
-- guard on INSERT, journey_progress_insert_own's plain "auth.uid() =
-- user_id" check would let a client directly INSERT a row that's
-- already marked completed/rewarded (for a journey they've never
-- started, so no existing row to conflict with), skipping
-- submit_journey_answer entirely. That path grants no real XP or badge
-- (those only ever get written by the RPC), but it would still fake a
-- "completed" progress row — this closes it by only allowing an insert
-- to start at the fresh state submit_journey_answer itself always
-- inserts.
create or replace function public.enforce_journey_progress_insert()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.current_question_index <> 0 or new.completed_at is not null or new.xp_awarded or new.badge_awarded then
    raise exception 'journey_progress: a new row must start at index 0, uncompleted, with no rewards granted';
  end if;
  return new;
end;
$$;

drop trigger if exists journey_progress_enforce_insert on public.journey_progress;
create trigger journey_progress_enforce_insert
  before insert on public.journey_progress
  for each row execute procedure public.enforce_journey_progress_insert();

-- ============================================================
-- 5. journey_answers — the player's own answers. Append-only (no update
--    policy): once submitted, an answer is a journal entry, not
--    something to edit — same "read/write" reading as "read/create"
--    used for time_capsule_entries' answer_text immutability.
-- ============================================================
create table if not exists public.journey_answers (
  id             uuid primary key default uuid_generate_v4(),
  user_id        uuid not null references public.users(id) on delete cascade,
  journey_id     uuid not null references public.journeys(id) on delete cascade,
  question_index int not null,
  answer_text    text not null check (char_length(answer_text) <= 500 and char_length(trim(answer_text)) > 0),
  created_at     timestamptz not null default now(),
  unique (user_id, journey_id, question_index)
);

create index if not exists idx_journey_answers_user_journey on public.journey_answers(user_id, journey_id);

alter table public.journey_answers enable row level security;

drop policy if exists "journey_answers_select_own" on public.journey_answers;
create policy "journey_answers_select_own" on public.journey_answers
  for select using (auth.uid() = user_id);

-- Actual inserts go through submit_journey_answer (SECURITY DEFINER) —
-- kept consistent with the rest of this schema's discipline, not the
-- real enforcement.
drop policy if exists "journey_answers_insert_own" on public.journey_answers;
create policy "journey_answers_insert_own" on public.journey_answers
  for insert with check (auth.uid() = user_id);

-- ============================================================
-- 6. user_badges — generic earned-badge log, not journeys-specific by
--    design (badge_type is free text). For journey badges specifically,
--    badge_type is the journey's own id cast to text — get_user_badges
--    below (section 10) relies on that convention to join back to
--    journeys for display. Deliberately NO insert/update/delete policy
--    at all — every row is created exclusively by the SECURITY DEFINER
--    submit_journey_answer below, same "client can never forge this"
--    reasoning as notifications.sql's notifications table.
-- ============================================================
create table if not exists public.user_badges (
  id         uuid primary key default uuid_generate_v4(),
  user_id    uuid not null references public.users(id) on delete cascade,
  badge_type text not null,
  earned_at  timestamptz not null default now(),
  unique (user_id, badge_type)
);

alter table public.user_badges enable row level security;

drop policy if exists "user_badges_select_own" on public.user_badges;
create policy "user_badges_select_own" on public.user_badges
  for select using (auth.uid() = user_id);

-- ============================================================
-- 7. get_active_journeys — every active journey with the caller's own
--    progress folded in (0/not-completed for a journey never started).
--    total_questions here is journeys.total_questions (display metadata
--    only, for the card's "X/N" progress label) — the actual completion
--    gate in submit_journey_answer counts journey_questions rows
--    directly, see that function's comment for why.
-- ============================================================
create or replace function public.get_active_journeys()
returns table (
  id                      uuid,
  title_de                text,
  title_ar                text,
  title_en                text,
  description_de          text,
  description_ar          text,
  description_en          text,
  icon                    text,
  color                   text,
  total_questions         int,
  order_index             int,
  current_question_index  int,
  is_completed            boolean
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    j.id, j.title_de, j.title_ar, j.title_en,
    j.description_de, j.description_ar, j.description_en,
    j.icon, j.color, j.total_questions, j.order_index,
    coalesce(p.current_question_index, 0),
    p.completed_at is not null
  from public.journeys j
  left join public.journey_progress p
    on p.journey_id = j.id and p.user_id = auth.uid()
  where j.is_active = true
  order by j.order_index;
$$;

revoke all on function public.get_active_journeys() from public;
grant execute on function public.get_active_journeys() to authenticated;

-- ============================================================
-- 8. get_journey_questions — every question in a journey, ordered.
--    Returns the full set (not just the unanswered one) — the client
--    decides which single question to actually show using the
--    current_question_index from get_active_journeys.
-- ============================================================
create or replace function public.get_journey_questions(p_journey_id uuid)
returns table (id uuid, question_de text, question_ar text, question_en text, order_index int)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select q.id, q.question_de, q.question_ar, q.question_en, q.order_index
  from public.journey_questions q
  join public.journeys j on j.id = q.journey_id
  where q.journey_id = p_journey_id and j.is_active = true
  order by q.order_index;
$$;

revoke all on function public.get_journey_questions(uuid) from public;
grant execute on function public.get_journey_questions(uuid) to authenticated;

-- ============================================================
-- 9. get_user_badges — the caller's earned badges, joined back to
--     journeys for display (icon/title) via the badge_type-is-a-journey-id
--     convention noted on user_badges above. A future non-journey badge
--     type simply wouldn't show here — this app has no other badge
--     source yet, so that's not reachable today.
-- ============================================================
create or replace function public.get_user_badges()
returns table (
  badge_type text,
  journey_id uuid,
  icon       text,
  title_de   text,
  title_ar   text,
  title_en   text,
  earned_at  timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select b.badge_type, j.id, j.icon, j.title_de, j.title_ar, j.title_en, b.earned_at
  from public.user_badges b
  join public.journeys j on j.id::text = b.badge_type
  where b.user_id = auth.uid()
  order by b.earned_at desc;
$$;

revoke all on function public.get_user_badges() from public;
grant execute on function public.get_user_badges() to authenticated;

-- ============================================================
-- 10. get_journey_answers — the caller's own answers for one journey,
--     in question order (e.g. for a completion/review screen).
-- ============================================================
create or replace function public.get_journey_answers(p_journey_id uuid)
returns table (question_index int, answer_text text, created_at timestamptz)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select a.question_index, a.answer_text, a.created_at
  from public.journey_answers a
  where a.user_id = auth.uid() and a.journey_id = p_journey_id
  order by a.question_index;
$$;

revoke all on function public.get_journey_answers(uuid) from public;
grant execute on function public.get_journey_answers(uuid) to authenticated;

-- ============================================================
-- 11. submit_journey_answer — saves one answer, advances progress by
--     one slot, and (only on reaching the journey's actual question
--     count) awards 50 XP and grants the journey badge, both exactly
--     once (guarded by journey_progress's own xp_awarded/badge_awarded
--     flags, enforced monotonic by the trigger in section 4).
--
--     XP is awarded inline here (a copy of award_xp_event's 50-XP-per-
--     level-lookup logic) rather than by calling
--     public.award_xp_event('journey') — award_xp_event is granted
--     directly to `authenticated` for the client's own answer/vote/win
--     self-reporting, and adding a 'journey' branch to it would make
--     that branch just as directly callable by any client at any time
--     (`supabase.rpc('award_xp_event', {event_type:'journey'})`, no
--     completed journey required), unlike answer/vote/win this one has
--     exactly one legitimate caller (this function), so it doesn't
--     belong in the open event-type surface at all.
--
--     v_total is read as an actual count of journey_questions rows,
--     not journeys.total_questions — the seed above is `on conflict do
--     nothing`, so if a journey's question count is ever changed by
--     re-running this file with edited seed data, the stored column
--     would silently drift from reality and this function would
--     complete the journey one step early/late forever. Counting the
--     real rows means the column is display-only metadata and can never
--     desync from what actually gates completion.
--
--     p_question_index must equal the caller's current
--     current_question_index — this is the anti-replay/out-of-order
--     guard (also means a double-tap race just raises, rather than
--     silently double-submitting; the client already disables its
--     submit button while busy, same pattern as every other write flow
--     in this app).
-- ============================================================
create or replace function public.submit_journey_answer(p_journey_id uuid, p_question_index int, p_answer_text text)
returns table (new_index int, is_completed boolean, xp_awarded boolean, badge_awarded boolean)
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  caller_id uuid := auth.uid();
  v_current_index int;
  v_completed_at timestamptz;
  v_xp_awarded boolean;
  v_badge_awarded boolean;
  v_total int;
  v_new_index int;
  v_now_complete boolean;
  v_current_xp integer;
  v_new_xp integer;
  v_new_level integer;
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
  if not exists (select 1 from public.journeys where id = p_journey_id and is_active = true) then
    raise exception 'Unknown or inactive journey';
  end if;

  select count(*) into v_total from public.journey_questions where journey_id = p_journey_id;
  if v_total = 0 then
    raise exception 'Journey has no questions';
  end if;

  -- Table alias + qualified columns are required here, not just style:
  -- this function's RETURNS TABLE (…, xp_awarded boolean, badge_awarded
  -- boolean) implicitly declares xp_awarded/badge_awarded as PL/pgSQL
  -- OUT-parameter variables for the whole function body, so bare
  -- `xp_awarded`/`badge_awarded` in a SELECT list is ambiguous between
  -- that variable and journey_progress's own columns of the same name
  -- (42702). current_question_index/completed_at aren't OUT parameter
  -- names so they weren't actually ambiguous, but are qualified too for
  -- consistency and to stay safe if the return signature ever grows a
  -- column with one of those names.
  select jp.current_question_index, jp.completed_at, jp.xp_awarded, jp.badge_awarded
  into v_current_index, v_completed_at, v_xp_awarded, v_badge_awarded
  from public.journey_progress jp
  where jp.user_id = caller_id and jp.journey_id = p_journey_id
  for update;

  if not found then
    insert into public.journey_progress (user_id, journey_id) values (caller_id, p_journey_id);
    v_current_index := 0;
    v_completed_at := null;
    v_xp_awarded := false;
    v_badge_awarded := false;
  end if;

  if v_completed_at is not null then
    raise exception 'Journey already completed';
  end if;
  if p_question_index <> v_current_index then
    raise exception 'Question index mismatch — progress has moved on';
  end if;

  insert into public.journey_answers (user_id, journey_id, question_index, answer_text)
  values (caller_id, p_journey_id, p_question_index, p_answer_text);

  v_new_index := v_current_index + 1;
  v_now_complete := v_new_index >= v_total;

  if v_now_complete and not v_xp_awarded then
    select xp into v_current_xp from public.users where id = caller_id;
    v_new_xp := coalesce(v_current_xp, 0) + 50;
    select level into v_new_level
    from public.level_thresholds
    where xp_required <= v_new_xp
    order by xp_required desc
    limit 1;
    update public.users set xp = v_new_xp, level = coalesce(v_new_level, 1), updated_at = now()
    where id = caller_id;
    v_xp_awarded := true;
  end if;

  if v_now_complete and not v_badge_awarded then
    insert into public.user_badges (user_id, badge_type)
    values (caller_id, p_journey_id::text)
    on conflict (user_id, badge_type) do nothing;
    v_badge_awarded := true;
  end if;

  update public.journey_progress
  set current_question_index = v_new_index,
      completed_at = case when v_now_complete then now() else null end,
      xp_awarded = v_xp_awarded,
      badge_awarded = v_badge_awarded
  where user_id = caller_id and journey_id = p_journey_id;

  return query select v_new_index, v_now_complete, (v_now_complete and v_xp_awarded), (v_now_complete and v_badge_awarded);
end;
$$;

revoke all on function public.submit_journey_answer(uuid, int, text) from public;
grant execute on function public.submit_journey_answer(uuid, int, text) to authenticated;
