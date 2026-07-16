# REVIEW_E_sql.md

## supabase/sql/avatars_storage.sql

```sql
-- Profile photo upload: Storage bucket + policies for avatars, uploaded to
-- "<user_id>/avatar.jpg" (see auth.uploadAvatar in lib/supabase.ts). Public
-- bucket so avatar_url can be read directly by anyone (Feed, public
-- profiles, answer cards); writes are restricted to a user's own folder.
-- Run this in the Supabase dashboard's SQL editor.

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

drop policy if exists "avatars_public_read" on storage.objects;
create policy "avatars_public_read" on storage.objects
  for select using (bucket_id = 'avatars');

-- (storage.foldername(name))[1] is the first path segment — the user_id
-- the client uploads to as "<user_id>/avatar.jpg".
drop policy if exists "avatars_insert_own" on storage.objects;
create policy "avatars_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own" on storage.objects
  for update using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_delete_own" on storage.objects
  for delete using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
```

---

## supabase/sql/debate_questions_seed.sql

```sql
-- Seed: first 100 debate questions from EFRED_Debatten_Fragen.sql
-- (source file has 111 rows total; only the first 100 are included here,
-- per request). Category: 'debate' — select * from questions where category='debate'
--
-- Verified before writing this file:
--   - all 100 rows have balanced single quotes (English apostrophes are
--     doubled, e.g. "Trump''s", "country''s", "women''s and men''s")
--   - all 100 text_ar values start with 'افرض مثلا'
--   - 'standard'/'adult' both satisfy the question_tier enum
--     (create type question_tier as enum ('junior','standard','adult'))
-- Run this in the Supabase dashboard's SQL editor.

alter table public.questions add column if not exists text_en text;

insert into public.questions (id, text_de, text_ar, text_en, tier, category, is_daily, is_active, ai_generated)
values
  ('eff94ba7-ea3a-424c-ad40-894624059813', 'Was wäre wenn du einen Tag lang Trumps Job hättest — was machst du zuerst?', 'افرض مثلا قعدت مكان ترامب يوم واحد — أول حاجة تعملها إيه؟', 'What if you had Trump''s job for one day — what would you do first?', 'standard', 'debate', false, true, false),
  ('90b8875d-0e5e-465e-83f4-af65dfbd5926', 'Was wäre wenn Trump ein Tier wäre — welches?', 'افرض مثلا ترامب كان حيوان — يبقى إيه؟', 'What if Trump was an animal — which one?', 'standard', 'debate', false, true, false),
  ('1099ee4b-b530-4678-966d-f5f42a1e7ed5', 'Was wäre wenn Trump TikToker geworden wäre statt Präsident?', 'افرض مثلا ترامب بقى تيك توكر بدل رئيس؟', 'What if Trump had become a TikToker instead of president?', 'standard', 'debate', false, true, false),
  ('03f42867-50e2-4882-99e5-6a71a2482ddb', 'Was wäre wenn Trump und Elon Musk für eine Woche die Jobs tauschen würden?', 'افرض مثلا ترامب وإيلون ماسك بدلوا شغلهم أسبوع؟', 'What if Trump and Elon Musk swapped jobs for a week?', 'standard', 'debate', false, true, false),
  ('0c68aad5-9d14-4815-a8bc-825fa649fc90', 'Was wäre wenn dein Präsident dein Mitbewohner wäre?', 'افرض مثلا رئيس بلدك ساكن معاك في الشقة؟', 'What if your president was your roommate?', 'standard', 'debate', false, true, false),
  ('63fecfd7-37cc-4db7-ae66-275e2820a09f', 'Was wäre wenn Politiker den Mindestlohn ihres Landes verdienen müssten?', 'افرض مثلا السياسيين ياخدوا الحد الأدنى للأجور؟', 'What if politicians had to earn their country''s minimum wage?', 'standard', 'debate', false, true, false),
  ('7fb17911-5ca0-4754-9b90-9b7b95316f54', 'Was wäre wenn Politiker ihre Wahlversprechen rechtlich einhalten müssten?', 'افرض مثلا السياسيين ملزمين قانونيا بوعودهم الانتخابية؟', 'What if politicians were legally bound to their campaign promises?', 'standard', 'debate', false, true, false),
  ('3f5f0b6a-5fc6-4f74-a682-07b9d56cc137', 'Was wäre wenn jeder Bürger einen Tag im Jahr regieren dürfte?', 'افرض مثلا كل مواطن يحكم يوم واحد في السنة؟', 'What if every citizen got to govern one day per year?', 'standard', 'debate', false, true, false),
  ('37b8b843-1b74-4334-8f83-6e75ef451200', 'Was wäre wenn Wahlkampf nur noch mit Memes erlaubt wäre?', 'افرض مثلا الدعاية الانتخابية بالميمز بس؟', 'What if election campaigns were only allowed with memes?', 'standard', 'debate', false, true, false),
  ('4ef959e2-aa39-448e-8e29-415ae7f9d405', 'Was wäre wenn alle Weltführer zusammen in einer WG leben müssten?', 'افرض مثلا كل زعماء العالم يسكنوا في شقة واحدة؟', 'What if all world leaders had to live in one shared apartment?', 'standard', 'debate', false, true, false),
  ('b90416e7-a5f7-4894-8dba-90d06b1bda81', 'Was wäre wenn Kriege durch Fußballspiele entschieden würden?', 'افرض مثلا الحروب تتحسم بماتشات كورة؟', 'What if wars were decided by football matches?', 'standard', 'debate', false, true, false),
  ('2d65b10c-2b3e-47e9-939a-7e3bde8e6602', 'Was wäre wenn Politiker während Reden einen Lügendetektor tragen müssten?', 'افرض مثلا السياسيين يلبسوا جهاز كشف كذب في الخطابات؟', 'What if politicians had to wear a lie detector during speeches?', 'standard', 'debate', false, true, false),
  ('0331ff40-9bb1-4e33-b826-320968ee96c7', 'Was wäre wenn du ein einziges Gesetz weltweit erlassen könntest?', 'افرض مثلا تقدر تصدر قانون واحد للعالم كله؟', 'What if you could pass one single law worldwide?', 'standard', 'debate', false, true, false),
  ('3445f1ba-22b1-4e59-8e3c-0475803e7506', 'Was wäre wenn Wählen ab 16 Jahren weltweit erlaubt wäre?', 'افرض مثلا التصويت من سن 16 في العالم كله؟', 'What if voting was allowed from age 16 worldwide?', 'standard', 'debate', false, true, false),
  ('4558c57e-6044-4696-b290-2ab308dbcd23', 'Was wäre wenn Politiker maximal 40 Jahre alt sein dürften?', 'افرض مثلا السياسيين أقصى عمر ليهم 40 سنة؟', 'What if politicians could be maximum 40 years old?', 'standard', 'debate', false, true, false),
  ('2c799ebd-6d50-4f86-bdc3-37f2fdeff7a5', 'Was wäre wenn die UN nur aus Müttern bestehen würde?', 'افرض مثلا الأمم المتحدة كلها أمهات؟', 'What if the UN consisted only of mothers?', 'standard', 'debate', false, true, false),
  ('b401d0c6-8d6d-461b-85cf-a6686abd99a1', 'Was wäre wenn jedes Land von seinem beliebtesten Komiker regiert würde?', 'افرض مثلا كل بلد يحكمها أشهر كوميديان فيها؟', 'What if every country was ruled by its most popular comedian?', 'standard', 'debate', false, true, false),
  ('47de0148-e890-432b-99ba-ad428eca25d5', 'Was wäre wenn Weltpolitik in einer WhatsApp-Gruppe entschieden würde?', 'افرض مثلا سياسة العالم تتقرر في جروب واتساب؟', 'What if world politics was decided in a WhatsApp group?', 'standard', 'debate', false, true, false),
  ('70905b0d-0b23-46f3-a99a-b3a924951812', 'Was wäre wenn Präsidenten ein Praktikum als normale Bürger machen müssten?', 'افرض مثلا الرؤساء لازم يعملوا تدريب كمواطنين عاديين؟', 'What if presidents had to do an internship as normal citizens?', 'standard', 'debate', false, true, false),
  ('eb77e2cb-6c46-4c03-bb92-2648b16a7985', 'Was wäre wenn Trump den Friedensnobelpreis gewinnen würde?', 'افرض مثلا ترامب كسب جايزة نوبل للسلام؟', 'What if Trump won the Nobel Peace Prize?', 'adult', 'debate', false, true, false),
  ('f47a615e-7d23-44a6-a1d9-c22a5b16b4cc', 'Was wäre wenn Politik ein Schulfach wäre das Kinder unterrichten?', 'افرض مثلا السياسة مادة والأطفال هما اللي بيدرسوها؟', 'What if politics was a school subject taught by children?', 'standard', 'debate', false, true, false),
  ('94978e4c-d424-4336-bb3a-5c23b6a007ab', 'Was wäre wenn du den Nahost-Konflikt mit einem einzigen Gesetz lösen müsstest?', 'افرض مثلا لازم تحل صراع الشرق الأوسط بقانون واحد بس؟', 'What if you had to solve the Middle East conflict with one single law?', 'adult', 'debate', false, true, false),
  ('a36c9c91-26b3-4bd6-bfb6-889dad9a6987', 'Was wäre wenn morgen Frieden im Nahen Osten wäre — was wäre dein erster Tag?', 'افرض مثلا بكرة في سلام في الشرق الأوسط — أول يوم ليك هيبقى عامل إزاي؟', 'What if there was peace in the Middle East tomorrow — what would your first day look like?', 'adult', 'debate', false, true, false),
  ('258bdc8f-acdf-4110-a6a3-caa548f6da5d', 'Was wäre wenn alle Kinder im Nahen Osten zusammen zur Schule gehen würden?', 'افرض مثلا كل أطفال الشرق الأوسط يروحوا نفس المدارس؟', 'What if all children in the Middle East went to school together?', 'standard', 'debate', false, true, false),
  ('87874696-9564-4483-84e6-b07d0152df8c', 'Was wäre wenn Wasser im Nahen Osten unbegrenzt verfügbar wäre?', 'افرض مثلا الميه في الشرق الأوسط بلا حدود؟', 'What if water was unlimited in the Middle East?', 'standard', 'debate', false, true, false),
  ('bf3d2511-80a3-4e66-b514-c471623d60dd', 'Was wäre wenn der Nahe Osten das Silicon Valley der Welt würde?', 'افرض مثلا الشرق الأوسط بقى وادي السيليكون بتاع العالم؟', 'What if the Middle East became the Silicon Valley of the world?', 'standard', 'debate', false, true, false),
  ('9757f759-cedc-48ee-ad72-49ea77ce9b26', 'Was wäre wenn alle Grenzen der Region für einen Monat offen wären?', 'افرض مثلا كل حدود المنطقة مفتوحة لمدة شهر؟', 'What if all borders in the region were open for one month?', 'adult', 'debate', false, true, false),
  ('f97cc560-6085-46c5-a2ad-a4a16091249c', 'Was wäre wenn ein arabisches Land die Fußball-WM gewinnen würde?', 'افرض مثلا بلد عربي كسب كاس العالم؟', 'What if an Arab country won the World Cup?', 'standard', 'debate', false, true, false),
  ('9aa3fe03-a248-4324-8799-a2ef619edab3', 'Was wäre wenn die arabische Welt eine gemeinsame Währung hätte?', 'افرض مثلا العالم العربي عنده عملة موحدة؟', 'What if the Arab world had one common currency?', 'standard', 'debate', false, true, false),
  ('e81437b2-bd24-4d23-bc2b-3b46bf9dba49', 'Was wäre wenn die arabische Jugend die Region führen würde?', 'افرض مثلا شباب العرب هما اللي بيقودوا المنطقة؟', 'What if Arab youth led the region?', 'standard', 'debate', false, true, false),
  ('2c6ddd85-caed-4a70-ab6d-4f6157a096b5', 'Was wäre wenn du eine Milliarde Dollar nur für Wiederaufbau ausgeben müsstest?', 'افرض مثلا معاك مليار دولار لازم تصرفه على إعادة الإعمار بس؟', 'What if you had to spend one billion dollars only on rebuilding?', 'adult', 'debate', false, true, false),
  ('8cd83281-5b4a-4aea-8dc9-356c00f398e8', 'Was wäre wenn Diaspora-Araber alle gleichzeitig zurückkehren würden?', 'افرض مثلا كل عرب المهجر رجعوا في نفس الوقت؟', 'What if all diaspora Arabs returned at the same time?', 'standard', 'debate', false, true, false),
  ('19be8594-9167-4774-945d-97b8ddae94fe', 'Was wäre wenn die Region ihre Geschichte gemeinsam neu schreiben dürfte?', 'افرض مثلا المنطقة تكتب تاريخها من جديد مع بعض؟', 'What if the region could rewrite its history together?', 'adult', 'debate', false, true, false),
  ('0a2e26c4-ec0b-4d1a-9f0a-b6cd2fa6ebcd', 'Was wäre wenn KI dein Chef wäre?', 'افرض مثلا الذكاء الاصطناعي بقى مديرك؟', 'What if AI was your boss?', 'standard', 'debate', false, true, false),
  ('05e2110f-d34b-4575-a7bb-ad60d00bdb88', 'Was wäre wenn KI-Richter Urteile sprechen würden?', 'افرض مثلا القاضي ذكاء اصطناعي؟', 'What if AI judges delivered verdicts?', 'standard', 'debate', false, true, false),
  ('363f98a8-6a6d-48cb-a1cd-21bcdb7f3354', 'Was wäre wenn KI deinen Ehepartner auswählen würde?', 'افرض مثلا الذكاء الاصطناعي يختارلك شريك حياتك؟', 'What if AI chose your spouse?', 'standard', 'debate', false, true, false),
  ('e44ffb81-57a7-43dc-941c-930e57d9b865', 'Was wäre wenn KI-Politiker ehrlicher wären als menschliche?', 'افرض مثلا سياسيين الذكاء الاصطناعي أصدق من البشر؟', 'What if AI politicians were more honest than human ones?', 'standard', 'debate', false, true, false),
  ('b93d60b1-7e1c-4126-9b0d-effdb92dd9b0', 'Was wäre wenn Social Media erst ab 18 erlaubt wäre?', 'افرض مثلا السوشيال ميديا ممنوعة تحت 18 سنة؟', 'What if social media was only allowed from age 18?', 'standard', 'debate', false, true, false),
  ('15be3c11-490b-40f5-8c19-918364b02dd8', 'Was wäre wenn dein Handy dich erziehen würde statt deine Eltern?', 'افرض مثلا موبايلك هو اللي مربيك مش أهلك؟', 'What if your phone raised you instead of your parents?', 'standard', 'debate', false, true, false),
  ('138c8d3b-3dd4-41b0-b866-c4d0e88415eb', 'Was wäre wenn KI alle Lehrer ersetzen würde?', 'افرض مثلا الذكاء الاصطناعي بدل كل المدرسين؟', 'What if AI replaced all teachers?', 'standard', 'debate', false, true, false),
  ('15c828bf-53c6-4de7-bee8-d535fafed684', 'Was wäre wenn Roboter Rente und Urlaub bekommen würden?', 'افرض مثلا الروبوتات ليها معاش وأجازات؟', 'What if robots got pensions and vacations?', 'standard', 'debate', false, true, false),
  ('59120745-4838-43c2-952a-cc0f1138e357', 'Was wäre wenn Elon Musk dir einen Platz zum Mars anbietet — gehst du?', 'افرض مثلا إيلون ماسك عرض عليك مقعد للمريخ — هتروح؟', 'What if Elon Musk offered you a seat to Mars — would you go?', 'standard', 'debate', false, true, false),
  ('6ab6f0db-5a93-4c58-8fe7-0bb10fb63cac', 'Was wäre wenn KI deine Gedanken für Werbung lesen dürfte?', 'افرض مثلا الذكاء الاصطناعي يقرأ أفكارك عشان الإعلانات؟', 'What if AI could read your thoughts for advertising?', 'adult', 'debate', false, true, false),
  ('95d5649f-84dd-41f7-9e8d-035a9d730f8a', 'Was wäre wenn Deepfakes von jedem legal wären?', 'افرض مثلا الديب فيك قانوني للكل؟', 'What if deepfakes of anyone were legal?', 'adult', 'debate', false, true, false),
  ('ccd42b36-f399-44dd-94cf-11e6a4a14373', 'Was wäre wenn WhatsApp weltweit einen Monat ausfallen würde?', 'افرض مثلا الواتساب وقع في العالم كله شهر؟', 'What if WhatsApp went down worldwide for a month?', 'standard', 'debate', false, true, false),
  ('b3a49d2b-3d48-47fe-a1cf-cbd8bf654fd5', 'Was wäre wenn KI entscheiden würde wer einen Kredit bekommt?', 'افرض مثلا الذكاء الاصطناعي يقرر مين ياخد قرض؟', 'What if AI decided who gets a loan?', 'standard', 'debate', false, true, false),
  ('4a454503-686a-4ae9-8aa9-4db89fe68d25', 'Was wäre wenn dein digitaler Zwilling für dich arbeiten gehen würde?', 'افرض مثلا نسختك الرقمية تروح الشغل بدالك؟', 'What if your digital twin went to work for you?', 'standard', 'debate', false, true, false),
  ('74052328-7c8b-4e79-8ee5-7efd3934b4e2', 'Was wäre wenn Kinder KI-Nannys hätten statt Babysitter?', 'افرض مثلا الأطفال عندهم مربيات ذكاء اصطناعي؟', 'What if children had AI nannies instead of babysitters?', 'standard', 'debate', false, true, false),
  ('4dda0b1d-25d6-43d1-bb7e-471312b2b367', 'Was wäre wenn dein Algorithmus dich besser kennt als deine Mutter?', 'افرض مثلا الخوارزمية تعرفك أحسن من أمك؟', 'What if your algorithm knew you better than your mother?', 'standard', 'debate', false, true, false),
  ('5a04fd02-9380-4a0d-8d74-9670a54c1fc7', 'Was wäre wenn es ein Recht auf Offline-Leben gäbe?', 'افرض مثلا في حق قانوني تعيش أوفلاين؟', 'What if there was a legal right to live offline?', 'standard', 'debate', false, true, false),
  ('4dd54d07-3fef-4e3f-89d8-00f8211e0190', 'Was wäre wenn Screenshots verboten wären?', 'افرض مثلا السكرين شوت ممنوع؟', 'What if screenshots were forbidden?', 'standard', 'debate', false, true, false),
  ('37a12e0b-d719-451e-81b8-56a0b4cdc267', 'Was wäre wenn jeder Mensch bedingungsloses Grundeinkommen bekäme?', 'افرض مثلا كل إنسان ياخد دخل أساسي من غير شروط؟', 'What if everyone received unconditional basic income?', 'standard', 'debate', false, true, false),
  ('bef07ccf-5e88-4b1f-ae09-d2074ba232cc', 'Was wäre wenn Erben komplett verboten wäre?', 'افرض مثلا الميراث ممنوع تماما؟', 'What if inheritance was completely banned?', 'adult', 'debate', false, true, false),
  ('afd54516-7127-4d28-bbe0-b330b12e11ec', 'Was wäre wenn Mieten gesetzlich halbiert würden?', 'افرض مثلا الإيجارات تتنصف بالقانون؟', 'What if rents were legally cut in half?', 'standard', 'debate', false, true, false),
  ('176bfda8-1c58-49e4-b3c8-e71018c477e9', 'Was wäre wenn die 4-Tage-Woche weltweit Pflicht wäre?', 'افرض مثلا أسبوع الشغل 4 أيام إجباري عالميا؟', 'What if the 4-day work week was mandatory worldwide?', 'standard', 'debate', false, true, false),
  ('52e4a202-869e-4861-9913-ce94c9d3a31d', 'Was wäre wenn alle Gehälter öffentlich einsehbar wären?', 'افرض مثلا كل المرتبات معلنة للجميع؟', 'What if all salaries were publicly visible?', 'standard', 'debate', false, true, false),
  ('49ab0af0-f9d8-4174-9f9d-460985868136', 'Was wäre wenn Hausarbeit als richtiger Job bezahlt würde?', 'افرض مثلا شغل البيت يتدفع أجره كوظيفة حقيقية؟', 'What if housework was paid as a real job?', 'standard', 'debate', false, true, false),
  ('0fe4c35f-fe37-4943-b858-503ff0965aca', 'Was wäre wenn Influencer Steuern zahlen müssten wie Konzerne?', 'افرض مثلا الإنفلونسرز يدفعوا ضرايب زي الشركات؟', 'What if influencers had to pay taxes like corporations?', 'standard', 'debate', false, true, false),
  ('9ac559a2-607f-4f0c-b449-6ef47f0fd7e7', 'Was wäre wenn Bargeld komplett abgeschafft würde?', 'افرض مثلا الكاش اتلغى تماما؟', 'What if cash was completely abolished?', 'standard', 'debate', false, true, false),
  ('20b8bcf8-1407-439a-bcb7-3ad8cbdd2f64', 'Was wäre wenn Schulen Investieren lehren würden statt Gedichte auswendig?', 'افرض مثلا المدارس تعلم الاستثمار بدل حفظ القصايد؟', 'What if schools taught investing instead of memorizing poems?', 'standard', 'debate', false, true, false),
  ('bc84a024-5d56-41c4-8bc4-4f570e67a43a', 'Was wäre wenn Rente mit 50 weltweit gelten würde?', 'افرض مثلا المعاش من سن 50 في العالم كله؟', 'What if retirement at 50 applied worldwide?', 'standard', 'debate', false, true, false),
  ('8bc39b38-d531-43dd-a8cc-876bf9591695', 'Was wäre wenn jeder Mensch bei Geburt 100.000 Dollar bekäme?', 'افرض مثلا كل إنسان ياخد 100 ألف دولار يوم ولادته؟', 'What if every person received 100,000 dollars at birth?', 'standard', 'debate', false, true, false),
  ('671bab3f-0379-4674-849b-e6c42fb6ef4f', 'Was wäre wenn niemand mehr als eine Milliarde besitzen dürfte?', 'افرض مثلا محدش يقدر يمتلك أكتر من مليار؟', 'What if no one could own more than one billion?', 'adult', 'debate', false, true, false),
  ('42b22e3d-f87e-4611-b4e3-0aa44f5bebad', 'Was wäre wenn Hochzeiten maximal 50 Gäste haben dürften?', 'افرض مثلا الأفراح أقصاها 50 معزوم؟', 'What if weddings could have maximum 50 guests?', 'standard', 'debate', false, true, false),
  ('0279749a-711a-491e-bb57-d751ea00ef77', 'Was wäre wenn Männer und Frauen exakt gleich verdienen würden?', 'افرض مثلا الرجالة والستات ياخدوا نفس المرتب بالظبط؟', 'What if men and women earned exactly the same?', 'standard', 'debate', false, true, false),
  ('c6708d44-7aee-4ccf-ad6a-aba88b94b5b1', 'Was wäre wenn Werbung für Kinder komplett verboten wäre?', 'افرض مثلا الإعلانات للأطفال ممنوعة تماما؟', 'What if advertising to children was completely banned?', 'standard', 'debate', false, true, false),
  ('aa0443fe-7f00-45f8-b6bc-30a3816ae3e1', 'Was wäre wenn Fast Fashion verboten würde?', 'افرض مثلا الموضة السريعة اتمنعت؟', 'What if fast fashion was banned?', 'standard', 'debate', false, true, false),
  ('5bfdf274-18e2-4fc0-930b-a9f24b57f9db', 'Was wäre wenn dein CO2-Verbrauch dein Kontostand wäre?', 'افرض مثلا استهلاكك للكربون هو رصيدك البنكي؟', 'What if your carbon footprint was your bank balance?', 'adult', 'debate', false, true, false),
  ('28571215-0ed2-4e80-933c-43734ef5fc63', 'Was wäre wenn Überstunden illegal wären?', 'افرض مثلا الشغل الإضافي غير قانوني؟', 'What if overtime was illegal?', 'standard', 'debate', false, true, false),
  ('e5dc63fa-b814-4bd8-8064-afbe75a82721', 'Was wäre wenn Messi und Ronaldo im selben Team gespielt hätten?', 'افرض مثلا ميسي ورونالدو لعبوا في نفس الفريق؟', 'What if Messi and Ronaldo had played on the same team?', 'standard', 'debate', false, true, false),
  ('e4436228-137d-4e3c-a4ad-e4f9765a09dd', 'Was wäre wenn Mo Salah Präsident von Ägypten würde?', 'افرض مثلا محمد صلاح بقى رئيس مصر؟', 'What if Mo Salah became president of Egypt?', 'standard', 'debate', false, true, false),
  ('901d15cd-1d71-4029-9f6f-700ba991feb2', 'Was wäre wenn die WM jedes Jahr stattfinden würde?', 'افرض مثلا كاس العالم كل سنة؟', 'What if the World Cup happened every year?', 'standard', 'debate', false, true, false),
  ('2066ce72-311e-4eaa-a243-0181003911dc', 'Was wäre wenn Fußballer Lehrergehälter und Lehrer Fußballergehälter bekämen?', 'افرض مثلا اللاعيبة ياخدوا مرتبات مدرسين والمدرسين مرتبات لاعيبة؟', 'What if footballers earned teacher salaries and teachers earned footballer salaries?', 'standard', 'debate', false, true, false),
  ('8023b74d-5f9a-4e54-b1c2-d0b0090ca82f', 'Was wäre wenn der VAR wieder abgeschafft würde?', 'افرض مثلا الفار اتلغى تاني؟', 'What if VAR was abolished again?', 'standard', 'debate', false, true, false),
  ('d8102242-978d-42a1-bfd6-d1212654cedf', 'Was wäre wenn dein Verein komplett von Fans geführt würde?', 'افرض مثلا فريقك يديره الجمهور بالكامل؟', 'What if your club was run entirely by fans?', 'standard', 'debate', false, true, false),
  ('e6f02eb4-1925-4523-8f31-352bb3c450b1', 'Was wäre wenn Frauen- und Männerfußball gleich bezahlt würden?', 'افرض مثلا كورة الستات والرجالة بنفس الفلوس؟', 'What if women''s and men''s football were paid equally?', 'standard', 'debate', false, true, false),
  ('50f5df97-b83d-4ad1-829e-0d45dab9c1da', 'Was wäre wenn das Ölgeld aus dem Fußball verschwinden würde?', 'افرض مثلا فلوس البترول اختفت من الكورة؟', 'What if oil money disappeared from football?', 'adult', 'debate', false, true, false),
  ('4a37b3c3-fcfe-4cd0-bc5d-1f7214a7e2f4', 'Was wäre wenn ein arabischer Klub die Champions League gewinnen würde?', 'افرض مثلا نادي عربي كسب دوري الأبطال؟', 'What if an Arab club won the Champions League?', 'standard', 'debate', false, true, false),
  ('6313cfc6-c1a6-4976-b7b6-0036d2f14b5a', 'Was wäre wenn Ronaldo nie Fußballer geworden wäre — was wäre er heute?', 'افرض مثلا رونالدو ما بقاش لاعب كورة — كان بقى إيه دلوقتي؟', 'What if Ronaldo had never become a footballer — what would he be today?', 'standard', 'debate', false, true, false),
  ('7d41069d-6e03-4aee-96ff-a551d9f111c6', 'Was wäre wenn Fußballtickets nur noch Reiche sich leisten könnten?', 'افرض مثلا تذاكر الكورة للأغنيا بس؟', 'What if only the rich could afford football tickets?', 'standard', 'debate', false, true, false),
  ('f6d93777-19e4-400d-9e94-2404f7bef9f7', 'Was wäre wenn du Nationaltrainer deines Landes für ein Turnier wärst?', 'افرض مثلا بقيت مدرب منتخب بلدك في بطولة؟', 'What if you were your country''s national coach for one tournament?', 'standard', 'debate', false, true, false),
  ('ccdca991-922d-48df-a5b2-692053ff5476', 'Was wäre wenn Doping legal wäre und alle es wüssten?', 'افرض مثلا المنشطات قانونية والكل عارف؟', 'What if doping was legal and everyone knew?', 'adult', 'debate', false, true, false),
  ('d53a3fcd-4c5c-4e43-8eaa-aa23d9bd94c3', 'Was wäre wenn Olympia für immer in einem einzigen Land bliebe?', 'افرض مثلا الأولمبياد في بلد واحدة للأبد؟', 'What if the Olympics stayed in one country forever?', 'standard', 'debate', false, true, false),
  ('df977ce8-00a6-40ad-a744-a6e597d8be76', 'Was wäre wenn MrBeast Bürgermeister deiner Stadt wäre?', 'افرض مثلا مستر بيست بقى عمدة مدينتك؟', 'What if MrBeast was the mayor of your city?', 'standard', 'debate', false, true, false),
  ('040ce3d8-0e5a-4c45-bc3f-0a897290b477', 'Was wäre wenn Influencer einen Führerschein für Meinungen bräuchten?', 'افرض مثلا الإنفلونسرز محتاجين رخصة عشان آرائهم؟', 'What if influencers needed a license for opinions?', 'standard', 'debate', false, true, false),
  ('639fed2f-3dec-4614-a27a-1483ae15a940', 'Was wäre wenn TikTok-Fame vererbbar wäre?', 'افرض مثلا شهرة التيك توك تتورث؟', 'What if TikTok fame was inheritable?', 'standard', 'debate', false, true, false),
  ('db806982-8c71-4c62-b5fa-4ec934b97a57', 'Was wäre wenn jeder Mensch genau 15 Minuten weltberühmt wäre?', 'افرض مثلا كل إنسان ياخد 15 دقيقة شهرة عالمية بالظبط؟', 'What if every person got exactly 15 minutes of world fame?', 'standard', 'debate', false, true, false),
  ('ce0e916c-8910-438e-88ab-39acb4e90682', 'Was wäre wenn Musik-Streaming Künstler fair bezahlen würde?', 'افرض مثلا منصات الموسيقى تدفع للفنانين بعدل؟', 'What if music streaming paid artists fairly?', 'standard', 'debate', false, true, false),
  ('5fe3d272-ce87-4fc4-bcb3-c6c75361241d', 'Was wäre wenn Hakim einen Song über dein Leben schreiben würde?', 'افرض مثلا حكيم كتب أغنية عن حياتك؟', 'What if Hakim wrote a song about your life?', 'standard', 'debate', false, true, false),
  ('2998371a-8bd2-4112-a93f-dd54870b0e85', 'Was wäre wenn bezahlte Influencer-Werbung verboten wäre?', 'افرض مثلا إعلانات الإنفلونسرز المدفوعة ممنوعة؟', 'What if paid influencer advertising was banned?', 'standard', 'debate', false, true, false),
  ('1a4a64a4-55c6-4058-94e1-69f5fca7d630', 'Was wäre wenn Konzert-Tickets maximal 5 Euro kosten dürften?', 'افرض مثلا تذاكر الحفلات أقصاها 5 يورو؟', 'What if concert tickets could cost maximum 5 euros?', 'standard', 'debate', false, true, false),
  ('91b127f1-8e3d-4328-b0ae-0b2325a0dc96', 'Was wäre wenn Reality-TV wirklich echt wäre?', 'افرض مثلا برامج الريالتي حقيقية فعلا؟', 'What if reality TV was actually real?', 'standard', 'debate', false, true, false),
  ('8774cfc8-b137-43a7-8350-38bf9bd16a9d', 'Was wäre wenn Follower-Zahlen unsichtbar wären?', 'افرض مثلا عدد الفولوورز مخفي؟', 'What if follower counts were invisible?', 'standard', 'debate', false, true, false),
  ('58a73056-b0a1-4ece-9fe1-d38b12bce295', 'Was wäre wenn jeder Prominente einen normalen Job machen müsste einmal im Jahr?', 'افرض مثلا كل مشهور لازم يشتغل شغلانة عادية مرة في السنة؟', 'What if every celebrity had to work a normal job once a year?', 'standard', 'debate', false, true, false),
  ('9f1539e8-269f-4606-8a3f-99e60dc2e597', 'Was wäre wenn dein peinlichstes Video viral gehen würde?', 'افرض مثلا أكتر فيديو محرج ليك انتشر؟', 'What if your most embarrassing video went viral?', 'standard', 'debate', false, true, false),
  ('853d85d6-4c0c-43a0-ae9a-cae2d398b702', 'Was wäre wenn die Sphinx aufstehen und ein Interview geben würde?', 'افرض مثلا أبو الهول قام وعمل مقابلة تلفزيونية؟', 'What if the Sphinx stood up and gave an interview?', 'standard', 'debate', false, true, false),
  ('076073b8-665d-433c-9e46-0e4b28c4cc4f', 'Was wäre wenn Kamele in Dubai als Uber arbeiten würden?', 'افرض مثلا الجمال في دبي تشتغل أوبر؟', 'What if camels in Dubai worked as Uber?', 'standard', 'debate', false, true, false),
  ('78ba1694-1d61-4207-8407-d48cf302ebfb', 'Was wäre wenn die Pyramiden heimlich WLAN-Türme wären?', 'افرض مثلا الأهرامات في الحقيقة أبراج واي فاي؟', 'What if the pyramids were secretly wifi towers?', 'standard', 'debate', false, true, false),
  ('87dca09c-1028-4555-974a-141b63f553ba', 'Was wäre wenn alle Weltprobleme bei einem Shisha-Abend gelöst würden?', 'افرض مثلا كل مشاكل العالم تتحل في قعدة شيشة؟', 'What if all world problems were solved over one shisha night?', 'standard', 'debate', false, true, false),
  ('bbc0a439-dae2-40d3-a290-a132bd9a11fc', 'Was wäre wenn deine Schwiegermutter UN-Generalsekretärin wäre?', 'افرض مثلا حماتك بقت أمين عام الأمم المتحدة؟', 'What if your mother-in-law was UN Secretary-General?', 'standard', 'debate', false, true, false)
on conflict (id) do nothing;
```

---

## supabase/sql/feed_fix.sql

```sql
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
```

---

## supabase/sql/follows_table.sql

```sql
-- Follow system: lets a user follow other players so their Feed tab can
-- show recent answers from people they follow (see social.getFeed in
-- lib/supabase.ts). Run this manually in the Supabase dashboard's SQL
-- editor — see users_public_read_policy.sql for why (no migration runner
-- wired up).

create table if not exists public.follows (
  id           uuid primary key default uuid_generate_v4(),
  follower_id  uuid not null references public.users(id) on delete cascade,
  following_id uuid not null references public.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (follower_id, following_id),
  check (follower_id <> following_id)
);

create index if not exists idx_follows_follower  on public.follows(follower_id);
create index if not exists idx_follows_following on public.follows(following_id);

alter table public.follows enable row level security;

-- Anyone can read follow relationships (needed to show follower/following
-- counts and feed membership on public profiles).
drop policy if exists "follows_select_all" on public.follows;
create policy "follows_select_all" on public.follows
  for select using (true);

-- A user can only create a follow row where they are the follower.
drop policy if exists "follows_insert_own" on public.follows;
create policy "follows_insert_own" on public.follows
  for insert with check (auth.uid() = follower_id);

-- A user can only remove their own follow rows (unfollow).
drop policy if exists "follows_delete_own" on public.follows;
create policy "follows_delete_own" on public.follows
  for delete using (auth.uid() = follower_id);
```

---

## supabase/sql/hardcoded_questions_seed.sql

```sql
-- answers.question_id is a NOT NULL foreign key into public.questions, so
-- the client can no longer sync an answer against a hardcoded/local prompt
-- (the static per-language fallback question, or one of the 5 "Neue Runde"
-- bonus prompts in app/(tabs)/index.tsx) unless a matching row exists here
-- first. The client now always writes answers to Supabase — even when
-- there's no real daily question configured for today — using the fixed
-- ids below (see HARDCODED_QUESTION_IDS in app/(tabs)/index.tsx) so every
-- player answering the same local prompt lands on the same question_id,
-- which is what makes their answers show up together in results and in
-- each other's Feed. Run this in the Supabase dashboard's SQL editor.

insert into public.questions (id, text_de, text_ar, tier, category, is_daily, is_active, ai_generated)
values
  -- Static fallback shown when no real daily question is configured for today.
  ('00000000-0000-4000-8000-000000000000',
   'Was wäre wenn du dein Lebensziel heute erreichst?',
   'ماذا لو حققت هدف حياتك اليوم؟',
   'standard', 'general', false, true, false),

  -- "Neue Runde" bonus prompts (EXTRA_QUESTIONS in app/(tabs)/index.tsx).
  ('00000000-0000-4000-8000-000000000001',
   'Was wäre wenn du für einen Tag unsichtbar wärst?',
   'ماذا لو كنت غير مرئي ليوم واحد؟',
   'standard', 'general', false, true, false),

  ('00000000-0000-4000-8000-000000000002',
   'Was wäre wenn Tiere sprechen könnten?',
   'ماذا لو استطاعت الحيوانات التحدث؟',
   'standard', 'general', false, true, false),

  ('00000000-0000-4000-8000-000000000003',
   'Was wäre wenn du in die Zukunft reisen könntest?',
   'ماذا لو استطعت السفر إلى المستقبل؟',
   'standard', 'general', false, true, false),

  ('00000000-0000-4000-8000-000000000004',
   'Was wäre wenn es kein Geld mehr gäbe?',
   'ماذا لو لم يعد هناك مال؟',
   'standard', 'general', false, true, false),

  ('00000000-0000-4000-8000-000000000005',
   'Was wäre wenn du jede Sprache der Welt sprechen könntest?',
   'ماذا لو استطعت التحدث بكل لغات العالم؟',
   'standard', 'general', false, true, false)

on conflict (id) do update set
  text_de = excluded.text_de,
  text_ar = excluded.text_ar,
  tier    = excluded.tier,
  category = excluded.category;
```

---

## supabase/sql/party_rooms.sql

```sql
-- Party room fix. Two root causes made join/create look broken:
--
-- 1) public.room_participants has RLS enabled (schema.sql) but was NEVER
--    given a SELECT policy — not even the "public read" pattern used for
--    every other game table. With RLS on and zero policies, every read is
--    denied by default: the client could join a room via the room-actions
--    Edge Function (service role, bypasses RLS) but could never actually
--    *see* the participant list or receive realtime participant events,
--    because Realtime enforces the same RLS the table has. Fixed below.
--
-- 2) rooms had no notion of "has the host started the game yet" — no
--    column to sync that across clients. Added as `phase`.
--
-- 3) rooms' SELECT policy in schema.sql ("rooms_read_active") is
--    `using (is_active = true)`. close_round sets is_active=false AND
--    phase='ended' in the same UPDATE on the final round — so the
--    game-over row fails its own SELECT policy the instant it's written,
--    and the realtime event for "game over" is delivered to nobody
--    (host included). Every mid-game round update works fine; only the
--    final transition silently dies. Replaced below with a public-read
--    policy so ended rooms stay readable; join_room still gates on
--    is_active server-side, so this doesn't let anyone join a dead room.
--
-- 4) generate_room_code() produced a "XXX-XXX" 7-char code (3 chars, a
--    dash, 3 more), but the client's join input is a plain 6-character
--    field (maxLength=6, no dash handling) — so a created room's own code
--    could never be typed back in to join it. Redefined below to emit 6
--    plain alphanumeric characters, matching the client exactly.
--
-- Also required: the tables below must be added to the `supabase_realtime`
-- publication, or postgres_changes subscriptions receive nothing at all
-- (silently — no error). Run this in the Supabase dashboard's SQL editor,
-- and redeploy supabase/functions/room-actions after this (it now sets/
-- reads `phase` and has the start_game action + the increment-score bug
-- fix described in that file's comments).

alter table public.rooms
  add column if not exists phase text not null default 'lobby'
    check (phase in ('lobby', 'playing', 'ended'));

-- Backfill: rooms already mid-game or over under the old schema (no phase
-- column) should not silently reappear as "lobby".
update public.rooms set phase = 'ended'    where phase = 'lobby' and is_active = false;
update public.rooms set phase = 'playing'  where phase = 'lobby' and is_active = true and round_number > 1;

drop policy if exists "participants_select_in_room" on public.room_participants;
create policy "participants_select_in_room" on public.room_participants
  for select using (true);

drop policy if exists "rooms_read_active" on public.rooms;
drop policy if exists "rooms_read_public" on public.rooms;
create policy "rooms_read_public" on public.rooms
  for select using (true);

create or replace function generate_room_code()
returns text language plpgsql as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text := '';
  i integer;
begin
  for i in 1..6 loop
    code := code || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
  end loop;
  return code;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table public.rooms;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'room_participants'
  ) then
    alter publication supabase_realtime add table public.room_participants;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'answers'
  ) then
    alter publication supabase_realtime add table public.answers;
  end if;
end $$;
```

---

## supabase/sql/random_question_rpc.sql

```sql
-- Home screen ("Today") and Party rooms both need a genuinely random
-- question instead of the previous deterministic picks:
--   - Home used questions.getDaily() (is_daily=true AND daily_date=today).
--     With no row ever flagged that way in this project's data, that call
--     always returned null, and the screen silently fell back to the
--     hardcoded per-language prompt — every time, for everyone. That's
--     the actual root cause of "the app still shows hardcoded local
--     questions instead of loading from Supabase."
--   - Party's room-actions picked `order by play_count asc limit 1` —
--     deterministic (always the least-played question), not random, and
--     didn't apply the category='debate' OR tier='standard' filter.
--
-- `order by random()` isn't expressible through postgrest-js's .order()
-- (it only accepts column names, not SQL expressions), so this needs a
-- real RPC to do the ordering server-side.
--
-- Run this in the Supabase dashboard's SQL editor.

create or replace function get_random_question(exclude_ids uuid[] default '{}')
returns setof public.questions
language sql
security definer
as $$
  select *
  from public.questions
  where is_active = true
    and (category = 'debate' or tier = 'standard')
    and not (id = any(exclude_ids))
  order by random()
  limit 1;
$$;

-- Party rooms need to track which questions already came up this game so
-- get_random_question can exclude them across rounds — mirrors the
-- client-side `usedIds` array the Home screen now keeps per session.
alter table public.rooms
  add column if not exists used_question_ids uuid[] not null default '{}';
```

---

## supabase/sql/record_answer_stats_rpc.sql

```sql
-- Profile screen was showing 0 for streak_days/total_answers even for
-- active players. Root cause: schema.sql's on_answer_created trigger only
-- fires when a row is actually inserted into `answers`, but the client
-- (app/(tabs)/index.tsx) only writes a real `answers` row when today's
-- daily question exists in `questions` AND the round isn't a local bonus
-- round (see syncAnswerToBackend / realQuestion / extraQuestion) — so for
-- most play (bonus rounds, EN language which has no text_en column, any
-- day with no daily question configured) no insert ever happens and the
-- trigger never runs, even though xp/level (awarded via the award_xp RPC,
-- called unconditionally) keep climbing fine.
--
-- Fix: call this RPC once per submitted answer directly from the client,
-- regardless of whether that round is backed by a real `answers` row —
-- mirrors how award_xp is already called unconditionally on submit.
--
-- The old trigger is dropped so a real-question round (which does insert
-- into `answers`) doesn't get double-counted between the trigger and this
-- RPC. Run this manually in the Supabase dashboard's SQL editor — see
-- users_public_read_policy.sql for why (no migration runner wired up).

drop trigger if exists on_answer_created on public.answers;

create or replace function record_answer_stats()
returns void language plpgsql security definer as $$
begin
  update public.users set
    streak_days = case
      when streak_last = current_date - 1 then streak_days + 1
      when streak_last = current_date then streak_days
      else 1
    end,
    streak_last = current_date,
    total_answers = total_answers + 1,
    updated_at = now()
  where id = auth.uid();
end;
$$;
```

---

## supabase/sql/users_public_read_policy.sql

```sql
-- Public player profiles (app/player/[id].tsx) read a user's username,
-- display_name, avatar_url, level, xp and streak_days by id, for ANY user —
-- not just the signed-in one. This repo has no migration runner wired up,
-- so run this manually in the Supabase dashboard's SQL editor.
--
-- This matches the "users_select_public" policy already documented as
-- expected in DB_STATUS.md — re-run safely if you're not sure it's live.
--
-- No column-level restriction is needed: the `users` table holds no
-- sensitive fields (auth email/password live in Supabase's separate
-- `auth.users` table). The client only ever SELECTs the public columns it
-- needs (see `auth.getPublicProfile` in lib/supabase.ts).

drop policy if exists "users_select_public" on public.users;

create policy "users_select_public" on public.users
  for select
  using (true);
```

---

## supabase/sql/vote_count_fix.sql

```sql
-- Fixes: votes stay at 0 for every player, always, in every mode (Solo
-- and Party both go through answers.vote() in lib/supabase.ts).
--
-- Root cause, confirmed directly against the live DB (not just read from
-- database/schema.sql): the increment_votes(uuid) function referenced by
-- the client's vote() call does not exist on the live database at all.
-- A direct REST call to
--   POST /rest/v1/rpc/increment_votes  { "answer_id": "<any uuid>" }
-- returned:
--   PGRST202 "Could not find the function public.increment_votes(answer_id)
--   in the schema cache"
-- and a sample of live `answers` rows (including ones with a real
-- room_id, i.e. actual Party rounds) all show vote_count: 0.
--
-- The client's votes insert (public.votes) succeeds every time — that part
-- was never broken — but the client discarded the RPC call's error instead
-- of checking it (fixed separately in lib/supabase.ts), so this 404 was
-- completely silent. This file just (re)creates the function that
-- database/schema.sql defines but that was apparently never actually run
-- against this project. `create or replace` makes it safe to run even if
-- it turns out to already exist under a different signature.
--
-- Run this in the Supabase dashboard's SQL editor.

create or replace function increment_votes(answer_id uuid)
returns void language sql security definer as $$
  update public.answers set vote_count = vote_count + 1 where id = answer_id;
$$;
```

---

## supabase/functions/delete-account/index.ts

```typescript
// supabase/functions/delete-account/index.ts
// Permanently deletes the signed-in user's account and all their data.
//
// Runs with the service-role key, which is why this has to be an Edge
// Function rather than client code — supabase.auth.admin.deleteUser()
// requires it, and that key must never ship inside the app bundle.
//
// The target is always the caller's own id, taken from their JWT — never
// a client-supplied id — so this can only ever delete your own account.
//
// Deletes in FK-dependency order (public.users has no ON DELETE CASCADE
// from most of these; only `follows` does):
//   1. room_participants (any room they're/were in, as host or guest)
//   2. rooms they hosted (cascades that room's remaining participants)
//   3. reports they filed, or filed against one of their own answers
//      (reports.answer_id has no cascade, so this must happen before #5)
//   4. daily_stats.top_answer_id references cleared if it points at one
//      of their answers (no cascade there either)
//   5. answers (cascades votes on those answers via votes.answer_id)
//   6. votes they cast on other people's answers
//   7. user_achievements
//   8. auth.admin.deleteUser — cascades public.users (schema FK) and,
//      from there, follows in both directions (has ON DELETE CASCADE).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "");
  const { data: { user }, error: authError } = await supabase.auth.getUser(jwt!);
  if (authError || !user) return new Response("Unauthorized", { status: 401 });

  const userId = user.id;

  try {
    await supabase.from("room_participants").delete().eq("user_id", userId);
    await supabase.from("rooms").delete().eq("host_id", userId);

    const { data: ownAnswers } = await supabase.from("answers").select("id").eq("user_id", userId);
    const ownAnswerIds = (ownAnswers ?? []).map((a) => a.id);

    if (ownAnswerIds.length > 0) {
      await supabase.from("reports").delete().in("answer_id", ownAnswerIds);
      await supabase.from("daily_stats").update({ top_answer_id: null }).in("top_answer_id", ownAnswerIds);
    }
    await supabase.from("reports").delete().eq("reporter_id", userId);

    await supabase.from("answers").delete().eq("user_id", userId);
    await supabase.from("votes").delete().eq("voter_id", userId);
    await supabase.from("user_achievements").delete().eq("user_id", userId);

    const { error: deleteUserError } = await supabase.auth.admin.deleteUser(userId);
    if (deleteUserError) throw deleteUserError;

    return new Response(JSON.stringify({ ok: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
```
