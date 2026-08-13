-- impostor_pairs.sql — 20 curated question pairs for "Der Hochstapler".
-- Run supabase/sql/impostor_mode_enum.sql then impostor_mode.sql FIRST
-- (this file links into question_pairs, which impostor_mode.sql creates).
--
-- Content rules: variant A and B share the same SHAPE of question (both
-- ask for a place / a person / a decision / a story / ...) so answers
-- plausibly overlap, but shift the specific ask enough that a careful
-- reader who's seen every answer can spot the one that doesn't quite fit
-- once they know to look. difficulty is editorial, not enforced by any
-- query: easy = the shift is a clear magnitude/direction change, hard =
-- both variants produce answers of near-identical shape.
--
-- category reuses lib/arenas.ts's Arena ids (money/sport/etc.) so the
-- entry screen's category picker works exactly like whosaidit's — see
-- start_impostor_round's tier-1 filter in impostor_mode.sql.
--
-- Both variant rows are inserted into public.questions with
-- category = 'impostor' (tier='standard', is_active=true) — a value that
-- matches neither a real Arena id nor 'couple_%', kept OUT of the daily
-- rotation and the ordinary random-question pool by the 'impostor%'
-- exclusion added to get_random_question/_pick_daily_fallback_candidate
-- in impostor_mode.sql. question_pairs.category (a separate column, set
-- below) is what actually drives round selection.
--
-- text_ar is natural spoken Gulf dialect (شنو/وش/ليش/وين/شلون/حقّك),
-- matching the existing bank's register — see
-- supabase/sql/question_types_content.sql's header for the same rule.
--
-- Explicit fixed ids + `on conflict (id) do nothing` on both inserts make
-- this idempotent, same convention as every other content seed file.

insert into public.questions (id, text_de, text_ar, text_en, tier, category, is_daily, is_active, ai_generated)
values

-- 1 — money
('8347e4ff-6a08-4144-a57a-de18446427dd', 'Was machst du mit einer Million Euro?', 'شنو تسوي لو عندك مليون يورو؟', 'What do you do with a million euros?', 'standard', 'impostor', false, true, false),
('d59584da-676e-4b4b-82fc-a80f4beaf9f4', 'Was machst du mit 100 Euro?', 'شنو تسوي لو عندك ١٠٠ يورو؟', 'What do you do with 100 euros?', 'standard', 'impostor', false, true, false),

-- 2 — island / vacation
('6c8b3259-e4af-411f-ab05-10713eec1df4', 'Was nimmst du mit auf eine einsame Insel?', 'وش تاخذ وياك لجزيرة معزولة؟', 'What do you bring to a desert island?', 'standard', 'impostor', false, true, false),
('3b429b17-7344-4dc3-ac53-3e40c0107431', 'Was nimmst du mit in den Urlaub?', 'وش تحط بشنطتك للسفرة؟', 'What do you pack for a vacation?', 'standard', 'impostor', false, true, false),

-- 3 — age perspective
('5320b92b-7f5b-46fa-9cf1-a27bd7f569c8', 'Was sagst du deinem 10-jährigen Ich?', 'شنو تقول لنفسك وانت عمرك ١٠ سنين؟', 'What do you say to your 10-year-old self?', 'standard', 'impostor', false, true, false),
('cf622976-4ffa-46a7-9446-1edf16805a0e', 'Was sagst du deinem 80-jährigen Ich?', 'شنو تقول لنفسك وانت عمرك ٨٠ سنة؟', 'What do you say to your 80-year-old self?', 'standard', 'impostor', false, true, false),

-- 4 — superpower / magic object
('6c3e92fa-a69a-44fa-b701-3f8682d7e71b', 'Welche Superkraft wünschst du dir am meisten?', 'وش القوة الخارقة اللي تتمناها أكثر شي؟', 'What superpower do you wish for most?', 'standard', 'impostor', false, true, false),
('139bcfe5-a670-4fa6-859b-0587ca90cfdb', 'Welches magische Objekt wünschst du dir am meisten?', 'وش الغرض السحري اللي تتمناه أكثر شي؟', 'What magical object do you wish for most?', 'standard', 'impostor', false, true, false),

-- 5 — dinner guest: historical figure / current celebrity
('85b80cb8-4a8e-417e-9c25-209c5b7a20c0', 'Welche historische Person würdest du gern zum Essen einladen?', 'أي شخصية تاريخية تحب تعزمها عالعشا؟', 'Which historical figure would you invite to dinner?', 'standard', 'impostor', false, true, false),
('800853f0-fdad-4838-a28a-25bc3ecc5d82', 'Welchen berühmten Star von heute würdest du gern zum Essen einladen?', 'أي مشهور حالي تحب تعزمه عالعشا؟', 'Which celebrity alive today would you invite to dinner?', 'standard', 'impostor', false, true, false),

-- 6 — job you'd do for free / job you'd never do
('b278e464-612c-4123-9e1a-beb367eaeaec', 'Welchen Job würdest du auch ohne Bezahlung machen?', 'شنو الشغلة اللي تسويها حتى بدون فلوس؟', 'What job would you do even without pay?', 'standard', 'impostor', false, true, false),
('311286ff-e362-41b5-92dd-41ab16cbe2db', 'Welchen Job würdest du niemals machen, selbst für viel Geld?', 'شنو الشغلة اللي ما تسويها أبد حتى لو يعطونك فلوس وايد؟', 'What job would you never do, even for a lot of money?', 'standard', 'impostor', false, true, false),

-- 7 — perfect day / nightmare day
('2cb8607c-d375-4edd-b1bf-405183d51420', 'Beschreibe deinen perfekten Tag.', 'وصف يومك المثالي.', 'Describe your perfect day.', 'standard', 'impostor', false, true, false),
('0ec693b0-80e3-4659-aa96-fb41fb6a8cc2', 'Beschreibe deinen schlimmsten Albtraum-Tag.', 'وصف أسوأ يوم ممكن تعيشه.', 'Describe your worst nightmare day.', 'standard', 'impostor', false, true, false),

-- 8 — talent / language
('34dff9cb-65ac-44af-8ade-f2bf4e0ddcd5', 'Welches Talent wünschst du dir am meisten?', 'وش الموهبة اللي تتمناها أكثر شي؟', 'What talent do you wish you had most?', 'standard', 'impostor', false, true, false),
('935e4fab-6577-4ce1-b6fb-a8b83246cded', 'Welche Sprache wünschst du dir, perfekt sprechen zu können?', 'وش اللغة اللي تتمنى تتقنها تمامًا؟', 'What language do you wish you could speak fluently?', 'standard', 'impostor', false, true, false),

-- 9 — time travel: past / future
('5938674a-205b-4025-b137-39ef57ccd54a', 'In welche Zeit der Vergangenheit würdest du gern reisen?', 'لأي فترة بالماضي تحب تسافر؟', 'What time in the past would you travel to?', 'standard', 'impostor', false, true, false),
('7760960b-e3c4-4af2-92ae-ee57f79b779c', 'In welches Jahr der Zukunft würdest du gern reisen?', 'لأي سنة بالمستقبل تحب تسافر؟', 'What year in the future would you travel to?', 'standard', 'impostor', false, true, false),

-- 10 — everyday fear / childhood fear
('942b926a-2ed3-4c86-84e5-57fc885e5d09', 'Was ist deine größte Angst im Alltag?', 'وش أكبر خوف عندك بحياتك اليومية؟', 'What''s your biggest everyday fear?', 'standard', 'impostor', false, true, false),
('e30ea360-c5c8-4f6f-84a7-803a3d1300fe', 'Was ist deine größte Angst, die du seit der Kindheit hast?', 'وش أكبر خوف عندك من زمن الطفولة؟', 'What''s your biggest fear that''s stuck with you since childhood?', 'standard', 'impostor', false, true, false),

-- 11 — sport: master / watch live
('4ca39042-2154-454f-944d-0bb287687ca0', 'Welche Sportart würdest du gern professionell beherrschen?', 'أي رياضة تحب تحترفها؟', 'What sport would you love to master professionally?', 'standard', 'impostor', false, true, false),
('4d510973-1bba-4e5b-b4e3-428e3cb3ebc5', 'Welche Sportart würdest du gern einmal live im Stadion sehen?', 'أي رياضة تحب تشوفها لايف بالإستاد؟', 'What sport would you love to watch live in a stadium?', 'standard', 'impostor', false, true, false),

-- 12 — last meal / childhood favorite meal
('84ce7170-10e8-4556-adda-5af89bba42e7', 'Was wäre dein Last-Meal, wenn du nur noch einmal essen könntest?', 'شنو وجبتك الأخيرة لو بس تقدر تاكل مرة وحدة بعد؟', 'What would be your last meal if you could only eat once more?', 'standard', 'impostor', false, true, false),
('db92c887-b67c-4ace-8dff-a8ad605e88c2', 'Was war dein Lieblingsessen als Kind?', 'شنو كانت وجبتك المفضلة وانت صغير؟', 'What was your favorite meal as a kid?', 'standard', 'impostor', false, true, false),

-- 13 — era to live in / country to live in
('efbceff9-5371-4c34-8262-af55bca13c3b', 'In welcher Epoche der Geschichte hättest du gern gelebt?', 'بأي عصر تاريخي كان تحب تعيش؟', 'Which era of history would you have loved to live in?', 'standard', 'impostor', false, true, false),
('a7fdac87-d25b-420f-b9eb-1583fa09a863', 'In welchem Land der Welt würdest du am liebsten leben?', 'بأي دولة بالعالم تحب تعيش؟', 'Which country in the world would you most like to live in?', 'standard', 'impostor', false, true, false),

-- 14 — perfect first date / perfect proposal
('c7147ee7-c730-4ee9-936b-55753aed2fb9', 'Was wäre dein perfektes erstes Date?', 'شنو أول موعد غرامي مثالي بالنسبة لك؟', 'What would be your perfect first date?', 'standard', 'impostor', false, true, false),
('8f9b1584-7b78-48ea-b38d-cc3731508ff4', 'Was wäre dein perfekter Heiratsantrag?', 'شنو طريقة طلب الزواج المثالية بالنسبة لك؟', 'What would be your perfect marriage proposal?', 'standard', 'impostor', false, true, false),

-- 15 — biggest regret / proudest decision
('e8352a2b-3459-47f2-ae8e-3ad1ce5820d3', 'Was ist die größte Entscheidung, die du bereust?', 'وش أكبر قرار تندم عليه؟', 'What''s the biggest decision you regret?', 'standard', 'impostor', false, true, false),
('50b46bc2-36c0-4ccd-89d8-1807f03ba5fb', 'Was ist die Entscheidung, auf die du am meisten stolz bist?', 'وش القرار اللي أنت أكثر شي فخور فيه؟', 'What''s the decision you''re most proud of?', 'standard', 'impostor', false, true, false),

-- 16 — mythical creature / animal in next life
('e5736cb5-4f88-4f60-9987-c9c6c0dd3ca3', 'Welches mythische Wesen wärst du gern?', 'وش المخلوق الأسطوري اللي تحب تكونه؟', 'What mythical creature would you want to be?', 'standard', 'impostor', false, true, false),
('31b30953-7d4b-47a5-b207-6e12804ba6ab', 'Welches Tier wärst du gern in deinem nächsten Leben?', 'وش الحيوان اللي تحب تكونه بحياتك الجاية؟', 'What animal would you want to be in your next life?', 'standard', 'impostor', false, true, false),

-- 17 — embarrassing story / funniest story
('643a27cf-dd19-4c65-a774-6c23e89cc165', 'Was ist deine peinlichste Geschichte, die du erzählen kannst?', 'وش أحرج موقف تقدر تحكيه؟', 'What''s the most embarrassing story you can tell?', 'standard', 'impostor', false, true, false),
('18553c38-7cd8-4010-892a-7c7a1981b692', 'Was ist die lustigste Geschichte, die dir je passiert ist?', 'وش أطرف موقف صار وياك بحياتك؟', 'What''s the funniest story that ever happened to you?', 'standard', 'impostor', false, true, false),

-- 18 — invention to undo / invention you wish existed
('01e9cfc2-ed66-43a9-8be1-42fd6c9a1511', 'Welche Erfindung würdest du am liebsten rückgängig machen?', 'وش الاختراع اللي تتمنى ما يكون موجود؟', 'What invention would you most like to undo?', 'standard', 'impostor', false, true, false),
('fe2f20ee-98bf-4de4-adb5-83c3ca4b3d8c', 'Welche Erfindung wünschst du dir, die es noch nicht gibt?', 'وش الاختراع اللي تتمنى يصير موجود وما هو موجود الحين؟', 'What invention do you wish existed but doesn''t yet?', 'standard', 'impostor', false, true, false),

-- 19 — protest cause / quit-job cause
('30ef45a6-7d5a-4988-9639-64fce261ffe9', 'Für welche Sache würdest du auf die Straße gehen und protestieren?', 'لأجل شنو تنزل تتظاهر بالشارع؟', 'What cause would you take to the streets to protest for?', 'standard', 'impostor', false, true, false),
('50427934-2838-4406-83cc-d91d494e448d', 'Für welche Sache würdest du deinen Job kündigen?', 'لأجل شنو تسوي استقالة من شغلك؟', 'What cause would you quit your job for?', 'standard', 'impostor', false, true, false),

-- 20 — dream destination / dream restaurant
('627190d7-aa57-4e6e-832b-1648a066f387', 'Was ist dein absolutes Traumreiseziel?', 'وش وجهتك السياحية اللي تحلم فيها؟', 'What''s your absolute dream travel destination?', 'standard', 'impostor', false, true, false),
('be755d5c-8caf-4f5c-9e12-0d33d10197dc', 'In welchem Restaurant der Welt würdest du gern einmal essen?', 'وش المطعم بالعالم اللي تحلم تاكل فيه؟', 'What restaurant in the world would you love to eat at once?', 'standard', 'impostor', false, true, false)

on conflict (id) do nothing;

insert into public.question_pairs (id, question_a_id, question_b_id, category, difficulty, is_active)
values
('8e6c9a1d-8c75-4898-baad-2332800b1289', '8347e4ff-6a08-4144-a57a-de18446427dd', 'd59584da-676e-4b4b-82fc-a80f4beaf9f4', 'debate', 'easy', true),
('47df91d5-3fa9-4e52-8aff-2b7650a1e22f', '6c8b3259-e4af-411f-ab05-10713eec1df4', '3b429b17-7344-4dc3-ac53-3e40c0107431', 'food_travel', 'medium', true),
('a889381c-163f-42d8-9b86-d2309b228dd1', '5320b92b-7f5b-46fa-9cf1-a27bd7f569c8', 'cf622976-4ffa-46a7-9446-1edf16805a0e', 'philosophy', 'medium', true),
('4dbe76ef-482b-49a2-9313-022680666b94', '6c3e92fa-a69a-44fa-b701-3f8682d7e71b', '139bcfe5-a670-4fa6-859b-0587ca90cfdb', 'fantasy', 'easy', true),
('3a24066a-6f6b-4c92-ba3e-af30e1552ea0', '85b80cb8-4a8e-417e-9c25-209c5b7a20c0', '800853f0-fdad-4838-a28a-25bc3ecc5d82', 'history_culture', 'medium', true),
('f2f0969c-3d91-427e-892f-cc76c306cce4', 'b278e464-612c-4123-9e1a-beb367eaeaec', '311286ff-e362-41b5-92dd-41ab16cbe2db', 'debate', 'hard', true),
('0e29ea2f-3c71-495c-8d4e-218ec9ac63fb', '2cb8607c-d375-4edd-b1bf-405183d51420', '0ec693b0-80e3-4659-aa96-fb41fb6a8cc2', 'philosophy', 'medium', true),
('82a498f8-efe9-4a54-ac94-2dd7e0978d7f', '34dff9cb-65ac-44af-8ade-f2bf4e0ddcd5', '935e4fab-6577-4ce1-b6fb-a8b83246cded', 'funny', 'medium', true),
('52f34564-81f8-43d7-90d4-5a8bd2db97a0', '5938674a-205b-4025-b137-39ef57ccd54a', '7760960b-e3c4-4af2-92ae-ee57f79b779c', 'fantasy', 'medium', true),
('424b7596-237a-4c25-927b-6970aa466298', '942b926a-2ed3-4c86-84e5-57fc885e5d09', 'e30ea360-c5c8-4f6f-84a7-803a3d1300fe', 'philosophy', 'hard', true),
('29df9c9c-2faa-4ee0-b8a6-93ac05119519', '4ca39042-2154-454f-944d-0bb287687ca0', '4d510973-1bba-4e5b-b4e3-428e3cb3ebc5', 'sport', 'easy', true),
('819e5686-673f-47dc-9de8-6310ddbcbc41', '84ce7170-10e8-4556-adda-5af89bba42e7', 'db92c887-b67c-4ace-8dff-a8ad605e88c2', 'food_travel', 'medium', true),
('8c17798d-a128-4560-9841-4f3361156c53', 'efbceff9-5371-4c34-8262-af55bca13c3b', 'a7fdac87-d25b-420f-b9eb-1583fa09a863', 'history_culture', 'hard', true),
('9f6aeeef-b228-46f2-9da8-7744360bbabc', 'c7147ee7-c730-4ee9-936b-55753aed2fb9', '8f9b1584-7b78-48ea-b38d-cc3731508ff4', 'love', 'medium', true),
('41e46be3-52bc-4267-a619-cd41a9af7b93', 'e8352a2b-3459-47f2-ae8e-3ad1ce5820d3', '50b46bc2-36c0-4ccd-89d8-1807f03ba5fb', 'philosophy', 'hard', true),
('022c4b0e-f821-40ee-83a9-854fa93476cb', 'e5736cb5-4f88-4f60-9987-c9c6c0dd3ca3', '31b30953-7d4b-47a5-b207-6e12804ba6ab', 'fantasy', 'medium', true),
('a828c881-fb85-40c7-a6b0-aaa216849fdb', '643a27cf-dd19-4c65-a774-6c23e89cc165', '18553c38-7cd8-4010-892a-7c7a1981b692', 'funny', 'hard', true),
('ef2409e2-e898-4845-b653-46f42a614196', '01e9cfc2-ed66-43a9-8be1-42fd6c9a1511', 'fe2f20ee-98bf-4de4-adb5-83c3ca4b3d8c', 'science', 'medium', true),
('55f3510f-fbc7-4917-97ad-2de473018ca4', '30ef45a6-7d5a-4988-9639-64fce261ffe9', '50427934-2838-4406-83cc-d91d494e448d', 'debate', 'hard', true),
('a9076eda-a580-4045-9c28-c6ac295c952e', '627190d7-aa57-4e6e-832b-1648a066f387', 'be755d5c-8caf-4f5c-9e12-0d33d10197dc', 'food_travel', 'easy', true)

on conflict (id) do nothing;
