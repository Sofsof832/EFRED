-- supabase/sql/regional_cards.sql
-- Ramadan- und Regional-Karten (Baustein "weltweit"). DRAFT FOR REVIEW:
-- please read the 44 questions below (DE/AR/EN; Arabic ideally checked by
-- a native speaker) before running. Nothing here changes XP, streaks,
-- answers, the feed ranking or any existing question.
--
-- What it does:
-- 1. seasonal_windows: per seasonal category, the days it is "on" (UTC).
--    Ramadan 1448 (2027) is PROJECTED to start on 8 Feb 2027 (Umm al-Qura
--    calendar; moon sighting can move it by a day) with Eid al-Fitr on
--    9 or 10 Mar 2027. The window below runs 1 Feb – 12 Mar 2027 so the
--    deck is there for the run-up and the Eid days. Adjust with:
--      update public.seasonal_windows set starts_on = '…', ends_on = '…'
--      where category = 'ramadan';
--      select public.sync_seasonal_questions();
-- 2. sync_seasonal_questions(): switches questions of a seasonal category
--    on inside their window and off outside it (questions.is_active), so
--    Ramadan cards never turn up in "Gemischt", Party or Heute
--    off-season. Scheduled daily at 00:01 UTC with pg_cron (before
--    ensure-daily-questions at 00:05) when pg_cron is installed.
-- 3. active_seasonal_categories(): which seasonal decks are on today — the
--    app shows the 🌙 Ramadan deck in the category step only then
--    (lib/regionalArenas.ts, lib/useArenas.ts).
-- 4. 44 new questions in the new categories below (questions.source is
--    left as it is: that column belongs to the daily publishing):
--      ramadan        14  (seasonal, off until the window starts)
--      region_gulf    10  🏜️ Golf-Edition
--      region_levant  10  🫒 Levante-Edition
--      region_dach    10  🥨 Leben in Deutschland
--    tier 'standard', not AI-generated. Re-running inserts nothing twice
--    (same category + same German text = skipped).
--
-- Good to know: the regional decks are normal active questions, so — like
-- every 'standard' question — they can also come up in "Gemischt" and as a
-- Heute card. They are written so anyone in the EFRED audience can answer
-- them. If you want them ONLY in their deck, say so: that needs a small
-- change to get_random_question and the daily picker.
--
-- Run in the Supabase SQL editor. Idempotent, one transaction.
-- Remove again:
--   delete from public.questions q
--   where q.category in ('ramadan', 'region_gulf', 'region_levant', 'region_dach')
--     and not exists (select 1 from public.answers a where a.question_id = q.id);

begin;

create table if not exists public.seasonal_windows (
  category   text primary key check (category ~ '^[a-z_]{2,40}$'),
  starts_on  date not null,
  ends_on    date not null,
  note       text,
  updated_at timestamptz not null default now(),
  check (starts_on <= ends_on)
);
alter table public.seasonal_windows enable row level security;
-- No policies: read through active_seasonal_categories().

insert into public.seasonal_windows (category, starts_on, ends_on, note)
values ('ramadan', date '2027-02-01', date '2027-03-12',
        'Ramadan 1448: projected 8 Feb 2027 (Umm al-Qura), Eid al-Fitr 9/10 Mar 2027. Confirm after moon sighting.')
on conflict (category) do nothing;

create or replace function public.active_seasonal_categories()
returns text[]
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(w.category order by w.category), '{}')
  from public.seasonal_windows w
  where (now() at time zone 'utc')::date between w.starts_on and w.ends_on;
$$;
revoke all on function public.active_seasonal_categories() from public;
grant execute on function public.active_seasonal_categories() to anon, authenticated;

create or replace function public.sync_seasonal_questions()
returns integer
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_changed integer;
  v_today date := (now() at time zone 'utc')::date;
begin
  update public.questions q
  set is_active = (v_today between w.starts_on and w.ends_on)
  from public.seasonal_windows w
  where q.category = w.category
    and q.is_active is distinct from (v_today between w.starts_on and w.ends_on);
  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;
revoke all on function public.sync_seasonal_questions() from public, anon, authenticated;

with new_questions (category, question_type, text_de, text_ar, text_en) as (values
  ('ramadan', 'memory', 'Welche Ramadan-Erinnerung aus deiner Kindheit vergisst du nie?', 'ما ذكرى رمضان من طفولتك التي لا تنساها أبدًا؟', 'Which Ramadan memory from your childhood will you never forget?'),
  ('ramadan', 'hot_take', 'Welches Gericht gehört für dich unbedingt auf den Iftar-Tisch?', 'ما الطبق الذي لا بدّ أن يكون على مائدة الإفطار عندك؟', 'Which dish absolutely has to be on your iftar table?'),
  ('ramadan', 'dilemma', 'Suhoor: lieber länger schlafen oder aufstehen und richtig essen?', 'السحور: تفضّل أن تنام أكثر أم أن تستيقظ وتأكل وجبة كاملة؟', 'Suhoor: sleep in, or get up and eat properly?'),
  ('ramadan', 'superlative', 'Wer in deiner Familie ist kurz vor dem Iftar am ungeduldigsten?', 'من في عائلتك الأكثر نفادًا للصبر قبل الإفطار بدقائق؟', 'Who in your family is the most impatient right before iftar?'),
  ('ramadan', 'hypothetical', 'Wenn du dieses Jahr eine Ramadan-Serie drehen könntest – worum ginge es?', 'لو كان بإمكانك تصوير مسلسل رمضاني هذا العام، فعمّ سيكون؟', 'If you could make a Ramadan series this year, what would it be about?'),
  ('ramadan', 'perspective', 'Was würdest du jemandem sagen, der zum ersten Mal mit dir fastet?', 'ماذا ستقول لشخص يصوم معك لأول مرة؟', 'What would you tell someone who is fasting with you for the first time?'),
  ('ramadan', 'confession', 'Ehrlich: Was vermisst du tagsüber im Ramadan am meisten?', 'بصراحة: ما أكثر ما تفتقده خلال النهار في رمضان؟', 'Honestly: what do you miss most during the day in Ramadan?'),
  ('ramadan', 'dilemma', 'Iftar zu Hause mit der Familie oder unterwegs mit Freunden – was fühlt sich mehr nach Ramadan an?', 'الإفطار في البيت مع العائلة أم في الخارج مع الأصدقاء – أيهما أقرب إلى روح رمضان؟', 'Iftar at home with family or out with friends – which feels more like Ramadan?'),
  ('ramadan', 'memory', 'Welche gute Tat aus einem Ramadan ist dir im Kopf geblieben?', 'ما العمل الطيب في رمضان الذي بقي في ذاكرتك؟', 'Which good deed from a Ramadan has stayed with you?'),
  ('ramadan', 'prediction', 'Was wird dieses Jahr der große Ramadan-Trend auf TikTok?', 'ما الترند الرمضاني الذي سينتشر على تيك توك هذا العام؟', 'What will this year''s big Ramadan trend on TikTok be?'),
  ('ramadan', 'hot_take', 'Welche Ramadan-Süßigkeit wird komplett überschätzt?', 'ما حلوى رمضان التي يبالغ الناس في تقديرها؟', 'Which Ramadan sweet is completely overrated?'),
  ('ramadan', 'hypothetical', 'Wenn du heute Abend irgendwen zum Iftar einladen könntest – wer wäre es?', 'لو استطعت أن تدعو أي شخص إلى الإفطار الليلة، فمن سيكون؟', 'If you could invite anyone to iftar tonight, who would it be?'),
  ('ramadan', 'perspective', 'Ramadan fern von zu Hause oder zu Hause – was ist anders?', 'رمضان بعيدًا عن الوطن ورمضان في الوطن – ما الفرق؟', 'Ramadan away from home vs. at home – what''s different?'),
  ('ramadan', 'dilemma', 'Eid-Geld: sofort ausgeben oder sparen?', 'العيدية: تصرفها فورًا أم تدّخرها؟', 'Eid money: spend it right away or save it?'),
  ('region_gulf', 'hot_take', 'Kabsa oder Machbous – was gewinnt?', 'الكبسة أم المجبوس – أيهما يفوز؟', 'Kabsa or machboos – which one wins?'),
  ('region_gulf', 'superlative', 'Was ist der beste Plan für den ersten Abend, an dem es endlich kühler wird?', 'ما أفضل خطة لأول سهرة يصبح فيها الجو أخيرًا ألطف؟', 'What''s the best plan for the first evening when it finally cools down?'),
  ('region_gulf', 'dilemma', 'Camping in der Wüste oder Abend am Strand – wo fühlst du dich mehr zu Hause?', 'مخيم في البر أم سهرة على البحر – أين تشعر أنك في بيتك أكثر؟', 'Desert camp or a night at the beach – where do you feel more at home?'),
  ('region_gulf', 'memory', 'Welcher Ort in deiner Stadt hat sich in den letzten Jahren am meisten verändert?', 'ما المكان في مدينتك الذي تغيّر أكثر من غيره في السنوات الأخيرة؟', 'Which place in your city has changed the most in recent years?'),
  ('region_gulf', 'hot_take', 'Karak oder arabischer Kaffee – und mit wem trinkst du ihn?', 'شاي كرك أم قهوة عربية – ومع من تشربها؟', 'Karak or Arabic coffee – and who do you drink it with?'),
  ('region_gulf', 'perspective', 'Was würdest du einem Besuch in deinem Land als Erstes zeigen?', 'ما أول شيء ستُريه لضيف يزور بلدك؟', 'What would you show a visitor to your country first?'),
  ('region_gulf', 'hot_take', 'Welchen Trend aus dem Golf sollte die ganze Welt übernehmen?', 'ما الترند الخليجي الذي يستحق أن ينتشر في العالم كله؟', 'Which trend from the Gulf should the whole world adopt?'),
  ('region_gulf', 'superlative', 'Wer in deiner Runde kommt immer zu spät – und was war seine beste Ausrede?', 'من في شلّتك يتأخر دائمًا – وما أفضل عذر سمعته منه؟', 'Who in your group is always late – and what was their best excuse?'),
  ('region_gulf', 'prediction', 'Wie sieht deine Stadt in 20 Jahren aus?', 'كيف ستبدو مدينتك بعد عشرين عامًا؟', 'What will your city look like in 20 years?'),
  ('region_gulf', 'dilemma', 'Abend in der Mall oder Majlis mit der Familie – was wählst du am Wochenende?', 'سهرة في المول أم مجلس مع العائلة – ماذا تختار في نهاية الأسبوع؟', 'A night at the mall or majlis with family – what do you pick at the weekend?'),
  ('region_levant', 'hot_take', 'Wer macht die besten Manakish – und wo?', 'من يصنع أطيب منقوشة – وأين؟', 'Who makes the best manakish – and where?'),
  ('region_levant', 'superlative', 'Welches Lied läuft bei euch auf jeder Hochzeit?', 'ما الأغنية التي لا تغيب عن أي عرس عندكم؟', 'Which song plays at every wedding where you''re from?'),
  ('region_levant', 'memory', 'Welcher Geruch bedeutet für dich Zuhause?', 'ما الرائحة التي تعني لك البيت؟', 'What smell means home to you?'),
  ('region_levant', 'hot_take', 'Shawarma: Huhn oder Fleisch – und welche Soße ist Pflicht?', 'الشاورما: دجاج أم لحمة – وأي صلصة لا غنى عنها؟', 'Shawarma: chicken or meat – and which sauce is a must?'),
  ('region_levant', 'memory', 'Welches Sprichwort deiner Oma benutzt du heute noch?', 'ما المثل الذي كانت تقوله جدتك وما زلت تستخدمه اليوم؟', 'Which of your grandma''s sayings do you still use today?'),
  ('region_levant', 'confession', 'Dabke: Kannst du es wirklich – oder tust du nur so?', 'الدبكة: هل تتقنها فعلًا أم تتظاهر فقط؟', 'Dabke: can you actually do it, or do you just fake it?'),
  ('region_levant', 'hypothetical', 'Wenn du ein Café in deiner Heimatstadt eröffnen würdest – wie hieße es?', 'لو فتحت مقهى في مدينتك الأم، فماذا ستسمّيه؟', 'If you opened a café in your hometown, what would you call it?'),
  ('region_levant', 'confession', 'Welche Kleinigkeit aus der Heimat vermisst du, die sonst niemand versteht?', 'ما الشيء الصغير من بلدك الذي تشتاق إليه ولا يفهمه أحد غيرك؟', 'What small thing from home do you miss that nobody else gets?'),
  ('region_levant', 'hot_take', 'Kaffee mit Kardamom oder ohne – gibt es da überhaupt eine Diskussion?', 'قهوة بالهيل أم بدونه – هل في الموضوع نقاش أصلًا؟', 'Coffee with cardamom or without – is that even a debate?'),
  ('region_levant', 'prediction', 'Was würdest du in zehn Jahren gern in deiner Heimatstadt sehen?', 'ماذا تتمنى أن ترى في مدينتك الأم بعد عشر سنوات؟', 'What would you love to see in your hometown in ten years?'),
  ('region_dach', 'confession', 'Was war dein größter Kulturschock in Deutschland?', 'ما أكبر صدمة ثقافية عشتها في ألمانيا؟', 'What was your biggest culture shock in Germany?'),
  ('region_dach', 'superlative', 'Welches deutsche Wort lässt sich nicht übersetzen, aber du benutzt es ständig?', 'ما الكلمة الألمانية التي لا تُترجم لكنك تستخدمها طوال الوقت؟', 'Which German word can''t be translated but you use it all the time?'),
  ('region_dach', 'dilemma', 'Pünktlichkeit: deutsche Zeit oder arabische Zeit – was lebst du?', 'المواعيد: توقيت ألماني أم توقيت عربي – أيهما تعيش؟', 'Being on time: German time or Arab time – which do you live by?'),
  ('region_dach', 'hot_take', 'Döner: Wo gibt es den besten in deiner Stadt?', 'الدونر: أين تجد الأطيب في مدينتك؟', 'Döner: where''s the best one in your city?'),
  ('region_dach', 'perspective', 'Was an Deutschland verstehen deine Eltern bis heute nicht?', 'ما الشيء في ألمانيا الذي لا يفهمه أهلك حتى اليوم؟', 'What about Germany do your parents still not get?'),
  ('region_dach', 'confession', 'Welche deutsche Gewohnheit hast du übernommen, ohne es zu merken?', 'ما العادة الألمانية التي اكتسبتها دون أن تنتبه؟', 'Which German habit did you pick up without noticing?'),
  ('region_dach', 'dilemma', 'Sonntag in Deutschland: Ruhe genießen oder genervt sein, weil alles zu ist?', 'يوم الأحد في ألمانيا: تستمتع بالهدوء أم تنزعج لأن كل شيء مغلق؟', 'Sunday in Germany: enjoy the quiet, or annoyed that everything is closed?'),
  ('region_dach', 'perspective', 'Zwischen zwei Sprachen: In welcher träumst du?', 'بين لغتين: بأي لغة تحلم؟', 'Between two languages: which one do you dream in?'),
  ('region_dach', 'hypothetical', 'Welche Situation auf dem Amt würdest du gern als Sketch sehen?', 'ما الموقف في الدوائر الرسمية الذي تتمنى أن تراه في مشهد كوميدي؟', 'Which moment at a government office would you love to see as a comedy sketch?'),
  ('region_dach', 'judgment', 'Was sollte Deutschland von deiner Heimat lernen?', 'ما الذي يجب أن تتعلمه ألمانيا من بلدك الأم؟', 'What should Germany learn from where you''re from?')
)
insert into public.questions (
  text_de, text_ar, text_en, tier, category, ai_generated, is_active, is_daily, question_type
)
select n.text_de, n.text_ar, n.text_en, 'standard', n.category, false,
       n.category not in (select w.category from public.seasonal_windows w),
       false, n.question_type::public.question_type
from new_questions n
where not exists (
  select 1 from public.questions q where q.category = n.category and q.text_de = n.text_de
);

-- Bring seasonal questions in line with today right away.
select public.sync_seasonal_questions();

-- Daily at 00:01 UTC, before ensure-daily-questions (00:05).
do $$
declare
  v_job bigint;
begin
  if to_regclass('cron.job') is null then
    raise notice 'pg_cron not installed: run select public.sync_seasonal_questions(); on the first and the day after the last Ramadan day.';
    return;
  end if;
  select jobid into v_job from cron.job where jobname = 'sync-seasonal-questions';
  if v_job is not null then perform cron.unschedule(v_job); end if;
  perform cron.schedule('sync-seasonal-questions', '1 0 * * *', 'select public.sync_seasonal_questions();');
end;
$$;

commit;

-- Check after running:
--   select category, count(*), bool_or(is_active) as any_active
--   from public.questions
--   where category in ('ramadan', 'region_gulf', 'region_levant', 'region_dach')
--   group by 1 order by 1;
--   -- ramadan: 14, any_active = false (until 1 Feb 2027); the three regions: 10 each, true
--   select public.active_seasonal_categories();   -- {} today, {ramadan} from 1 Feb 2027
