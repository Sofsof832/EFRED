-- question_types_content.sql — 12 questions per new question_type (7 types
-- x 12 = 84 rows), tier 'standard', category 'general' (schema default —
-- these join the same tier='standard' random pool every other 'general'
-- question is already part of; nothing about get_random_question or any
-- party/couple/journey/time-capsule selection logic is touched by adding
-- rows here). Run supabase/sql/question_types.sql FIRST (adds the
-- question_type column this file writes into).
--
-- Content rules followed for every row below: answerable in 1-3 sentences,
-- no specialised knowledge required, no politics/religion/sexual content,
-- culturally neutral enough for both a German and a Gulf-Arabic context.
-- text_ar is natural spoken Gulf dialect (شنو/وش/ليش/وين/شلون/حقّك — same
-- casual, second-person, contraction-heavy register as the existing bank's
-- "افرض مثلا" rows — see debate_questions_seed.sql), WITHOUT the "افرض
-- مثلا" lead-in: that prefix is a hypothetical-only framing device and
-- reads wrong glued onto a confession/memory/dilemma/etc. question.
--
-- Explicit fixed ids (not left to uuid_generate_v4()'s default) + `on
-- conflict (id) do nothing` is what makes this idempotent — re-running the
-- file is a no-op, same convention as debate_questions_seed.sql.

insert into public.questions (id, text_de, text_ar, text_en, tier, category, is_daily, is_active, ai_generated, question_type)
values

-- ── CONFESSION — something never told ──────────────────────────
('f25ff1ab-1860-4b74-83cf-4d2e7ea3cdfc', 'Was hast du nie jemandem über deine Schulzeit erzählt?', 'شنو الشي اللي ما قلته لأحد عن أيام المدرسة؟', 'What have you never told anyone about your school days?', 'standard', 'general', false, true, false, 'confession'),
('1e1f39f1-ebbd-4ebe-a4b3-a65f4e03eaa3', 'Was ist die größte Lüge, die du deinen Eltern erzählt hast?', 'شنو أكبر كذبة قلتها لأهلك؟', 'What''s the biggest lie you''ve ever told your parents?', 'standard', 'general', false, true, false, 'confession'),
('eaaceb07-8038-4272-a51d-d2a637f2499f', 'Wovor hattest du als Kind heimlich am meisten Angst?', 'وش أكثر شي كان يخوفك وانت صغير بالسر؟', 'What secretly scared you the most as a kid?', 'standard', 'general', false, true, false, 'confession'),
('80bab290-83b4-4adf-8382-1467fd904988', 'Was hast du mal getan, wofür du dich immer noch ein bisschen schämst?', 'شنو سويته وإلى الحين تستحي منه شوي؟', 'What''s something you did that you''re still a little ashamed of?', 'standard', 'general', false, true, false, 'confession'),
('5376eddf-7ce3-4e77-81ab-a038bbd28349', 'Welches Geheimnis trägst du seit Jahren mit dir herum?', 'وش السر اللي حاطه بقلبك من سنين؟', 'What secret have you been carrying around for years?', 'standard', 'general', false, true, false, 'confession'),
('c1b904e7-871f-4ef6-8f41-53beacd60407', 'Was hast du deinem besten Freund nie erzählt?', 'شنو الشي اللي ما قلته حتى لأقرب صديق لك؟', 'What have you never told your best friend?', 'standard', 'general', false, true, false, 'confession'),
('997d30c7-d5b8-4818-b5b1-962c7ca5f9ae', 'Wann hast du zuletzt jemanden angelogen, ohne dass es nötig war?', 'متى آخر مرة كذبت على أحد من غير داعي؟', 'When did you last lie to someone for no real reason?', 'standard', 'general', false, true, false, 'confession'),
('6eb905aa-7ec7-4d07-9d89-333a65292f33', 'Was war dein peinlichster Moment, den bis heute niemand kennt?', 'وش أحرج موقف صار لك وإلى الحين محد يعرف فيه؟', 'What''s your most embarrassing moment that nobody knows about to this day?', 'standard', 'general', false, true, false, 'confession'),
('b59b462a-d6fb-43b0-bff2-aaa72b6ddef2', 'Welche Gewohnheit versteckst du vor anderen Menschen?', 'وش العادة اللي تسويها بالسر عن الناس؟', 'What habit do you hide from other people?', 'standard', 'general', false, true, false, 'confession'),
('4656854a-446b-4f47-b205-dfb5566fd828', 'Was hast du als Teenager heimlich getan, das deine Eltern nie erfahren haben?', 'شنو سويته بالسر وانت مراهق وأهلك ما عرفوا فيه؟', 'What did you secretly do as a teenager that your parents never found out about?', 'standard', 'general', false, true, false, 'confession'),
('9882b35a-a7c1-4feb-ab62-127138593342', 'Welchen Gedanken hattest du schon mal, den du nie laut aussprechen würdest?', 'وش فكرة خطرت ببالك وما بتقولها بصوت عالي أبد؟', 'What''s a thought you''ve had that you''d never say out loud?', 'standard', 'general', false, true, false, 'confession'),
('e01be35a-fe72-4b55-b787-e81f3b68fb4f', 'Was ist etwas, das du bereust, aber nie zugegeben hast?', 'وش شي تندم عليه بس ما اعترفت فيه لحد الحين؟', 'What''s something you regret but have never admitted?', 'standard', 'general', false, true, false, 'confession'),

-- ── MEMORY — a specific remembered moment ──────────────────────
('40f1d2c9-f5dd-491d-b8c8-7daa12f6acbf', 'Wann hast du dich zuletzt richtig frei gefühlt?', 'متى آخر مرة حسيت فيها بحرية حقيقية؟', 'When did you last feel truly free?', 'standard', 'general', false, true, false, 'memory'),
('2616f870-f349-4e28-b098-f283f4170a9f', 'Was ist die schönste Erinnerung aus deiner Kindheit?', 'وش أحلى ذكرى من طفولتك؟', 'What''s your favorite childhood memory?', 'standard', 'general', false, true, false, 'memory'),
('6953341b-da94-40cf-aafe-e58c134331c5', 'Wann hast du dich zuletzt richtig stolz auf dich selbst gefühlt?', 'متى آخر مرة افتخرت فيها بنفسك بصراحة؟', 'When did you last feel really proud of yourself?', 'standard', 'general', false, true, false, 'memory'),
('aede6b73-0cc6-49d4-9731-2b08210e693e', 'Welcher Moment hat dein Leben am meisten verändert?', 'وش اللحظة اللي غيرت حياتك أكثر شي؟', 'Which moment changed your life the most?', 'standard', 'general', false, true, false, 'memory'),
('d77a6844-afab-4bd0-89bf-77d6859c489e', 'Wann hast du zuletzt so gelacht, dass dir die Tränen kamen?', 'متى آخر مرة ضحكت لدرجة دمعت عيونك؟', 'When did you last laugh so hard you cried?', 'standard', 'general', false, true, false, 'memory'),
('67dc3bfe-31c7-4895-aa9c-2bd98fe3843a', 'Was ist die erste Erinnerung, die du wirklich klar im Kopf hast?', 'وش أقدم ذكرى تتذكرها بوضوح؟', 'What''s the earliest memory you can clearly picture?', 'standard', 'general', false, true, false, 'memory'),
('9f7dd9f9-04bd-4b5d-b818-7f42283565ef', 'Wann hast du dich zuletzt komplett verloren gefühlt?', 'متى آخر مرة حسيت إنك تايه تمامًا؟', 'When did you last feel completely lost?', 'standard', 'general', false, true, false, 'memory'),
('d3f50a67-2e47-42ba-ac6a-d74ee490887d', 'Welcher Tag in deinem Leben würdest du am liebsten noch einmal erleben?', 'أي يوم من حياتك تتمنى تعيشه مرة ثانية؟', 'Which day of your life would you most like to relive?', 'standard', 'general', false, true, false, 'memory'),
('38cc4b74-02be-4eaf-9e45-8da265ae8c2e', 'Wann hast du dich zuletzt von jemandem wirklich verstanden gefühlt?', 'متى آخر مرة حسيت إن أحد فهمك بصدق؟', 'When did you last feel truly understood by someone?', 'standard', 'general', false, true, false, 'memory'),
('21ebef82-4aee-4b1c-82b6-a3151ff34c59', 'Was war der mutigste Moment deines Lebens?', 'وش أجرأ موقف صار في حياتك؟', 'What was the bravest moment of your life?', 'standard', 'general', false, true, false, 'memory'),
('cc3ec4b0-f5c2-4805-bc3c-af60d25c61af', 'Wann hast du zuletzt etwas zum ersten Mal erlebt, das dich überrascht hat?', 'متى آخر مرة جربت شي لأول مرة وفاجأك؟', 'When did you last experience something for the first time that surprised you?', 'standard', 'general', false, true, false, 'memory'),
('0b58d219-7b97-4e6b-94fd-1d6a67f01f27', 'Welcher Geruch oder Song bringt dich sofort in eine bestimmte Erinnerung zurück?', 'وش ريحة أو أغنية ترجعك على طول لذكرى معينة؟', 'Which smell or song instantly takes you back to a specific memory?', 'standard', 'general', false, true, false, 'memory'),

-- ── DILEMMA — a forced choice, answer explains the why ─────────
('5346db45-cb32-4f53-a2ba-9411eef09ed5', 'Reich und einsam oder arm und geliebt?', 'غني ووحيد، ولا فقير ومحبوب؟', 'Rich and lonely, or poor and loved?', 'standard', 'general', false, true, false, 'dilemma'),
('7d4a70d7-f1c7-4cb9-8c1d-8805561a6c29', 'Für immer die Wahrheit hören müssen oder nie wieder eine hören?', 'تسمع الحقيقة طول عمرك، ولا ما تسمعها أبد؟', 'Have to hear the truth forever, or never hear it again?', 'standard', 'general', false, true, false, 'dilemma'),
('29d1b93e-516b-4ffc-9b2f-3979799eb2fe', 'Ein Jahr ohne Handy oder ein Jahr ohne Freunde treffen?', 'سنة بدون جوالك، ولا سنة بدون تشوف أصحابك؟', 'A year without your phone, or a year without seeing friends?', 'standard', 'general', false, true, false, 'dilemma'),
('e5455005-f6a0-44c6-b77d-8e6fedc679ad', 'Berühmt aber ständig kritisiert oder unbekannt aber respektiert?', 'مشهور بس دايم منتقدينك، ولا مجهول بس محترم؟', 'Famous but constantly criticized, or unknown but respected?', 'standard', 'general', false, true, false, 'dilemma'),
('d97eabce-bd76-4466-8d4b-4f01cff94d6e', 'Immer zu früh sein oder immer zu spät sein?', 'دايم متأخر، ولا دايم متقدم بوقتك؟', 'Always too early, or always too late?', 'standard', 'general', false, true, false, 'dilemma'),
('7364f265-1ee3-4a8c-bfa9-acebac6cec32', 'Die Vergangenheit ändern können oder die Zukunft sehen können?', 'تقدر تغير الماضي، ولا تقدر تشوف المستقبل؟', 'Be able to change the past, or see the future?', 'standard', 'general', false, true, false, 'dilemma'),
('94b7c83b-d31d-4ea4-addd-c6551247978d', 'Nie wieder reisen oder nie wieder gutes Essen genießen?', 'ما تسافر أبد، ولا ما تاكل أكل زين أبد؟', 'Never travel again, or never enjoy good food again?', 'standard', 'general', false, true, false, 'dilemma'),
('4fd8fcbe-3090-4955-a79f-253ba51f1033', 'Ein Leben ohne Musik oder ein Leben ohne Filme?', 'حياة بدون موسيقى، ولا حياة بدون أفلام؟', 'A life without music, or a life without movies?', 'standard', 'general', false, true, false, 'dilemma'),
('8cb7baa1-8fde-45bc-8d7c-b691aa461afb', 'Jeden Streit gewinnen oder jeden Streit vermeiden können?', 'تكسب كل خلاف تدخل فيه، ولا تتجنب كل خلاف؟', 'Win every argument, or avoid every argument?', 'standard', 'general', false, true, false, 'dilemma'),
('3d849b60-c10a-4473-8875-89dda4139837', 'Für immer jung aussehen oder für immer klug sein?', 'تظل شكلك صغير للأبد، ولا تكون حكيم للأبد؟', 'Look young forever, or be wise forever?', 'standard', 'general', false, true, false, 'dilemma'),
('0a7193ed-b660-4fa7-bc68-bd3ad7e3ae7d', 'Alles über jeden wissen oder dass niemand etwas über dich weiß?', 'تعرف كل شي عن الكل، ولا محد يعرف شي عنك؟', 'Know everything about everyone, or have no one know anything about you?', 'standard', 'general', false, true, false, 'dilemma'),
('96371e5f-6c11-4a6f-b8f7-eb57ee9e58d4', 'Ein sicherer, langweiliger Job oder ein spannender, unsicherer Job?', 'وظيفة آمنة بس ملل، ولا وظيفة مثيرة بس غير مستقرة؟', 'A safe, boring job, or an exciting, unstable job?', 'standard', 'general', false, true, false, 'dilemma'),

-- ── HOT_TAKE — an opinion that causes friction ─────────────────
('02433426-392a-418c-b304-135b3ba4c3a7', 'Welche deiner Meinungen bringt dir Ärger ein?', 'وش الرأي حقك اللي دايم يوريك مشاكل؟', 'Which of your opinions gets you into trouble?', 'standard', 'general', false, true, false, 'hot_take'),
('0fe5ea45-c1e5-45e0-8278-c96d199793af', 'Welchen beliebten Trend findest du komplett überbewertet?', 'أي ترند مشهور تشوفه مبالغ فيه تمامًا؟', 'Which popular trend do you think is completely overrated?', 'standard', 'general', false, true, false, 'hot_take'),
('113b2731-c526-4d5a-bc17-981a0536e89d', 'Was ist eine unpopuläre Meinung, die du trotzdem verteidigst?', 'وش رأي غير شائع بس لسا متمسك فيه؟', 'What''s an unpopular opinion you still stand by?', 'standard', 'general', false, true, false, 'hot_take'),
('51fc770d-a6f7-4238-949e-bc3d8ac4cfdb', 'Welche Regel im Alltag findest du sinnlos?', 'أي قاعدة يومية تشوفها بلا فايدة؟', 'Which everyday rule do you think is pointless?', 'standard', 'general', false, true, false, 'hot_take'),
('03d94c08-0864-4c9b-8a45-1f317cba5df6', 'Welches Verhalten nervt dich, obwohl fast alle es machen?', 'وش تصرف يضايقك حتى لو أغلب الناس تسويه؟', 'What behavior annoys you even though almost everyone does it?', 'standard', 'general', false, true, false, 'hot_take'),
('043f792c-b424-4278-b888-7065ca1b83e8', 'Was findest du gut, das die meisten Leute hassen?', 'وش شي تحبه وأغلب الناس تكرهه؟', 'What do you like that most people hate?', 'standard', 'general', false, true, false, 'hot_take'),
('5a8f4c6b-1f6b-44ef-a6e0-7707856607d5', 'Welchen "guten Rat" hältst du eigentlich für schlecht?', 'أي "نصيحة زينة" تشوفها بصراحة نصيحة وايد سيئة؟', 'Which piece of "good advice" do you actually think is bad?', 'standard', 'general', false, true, false, 'hot_take'),
('7be306dc-b453-429d-b442-b9b6ed47bc36', 'Bei welchem Thema widersprichst du fast immer allen anderen?', 'في أي موضوع دايم تخالف كل اللي حولك؟', 'What topic do you almost always disagree with everyone else on?', 'standard', 'general', false, true, false, 'hot_take'),
('182d6c1c-11bd-4995-953f-676317459839', 'Was ist überbewertet, obwohl es alle lieben?', 'وش شي مبالغ في تقييمه بس الكل يحبه؟', 'What''s overrated even though everyone loves it?', 'standard', 'general', false, true, false, 'hot_take'),
('6a312a82-83f6-4bba-a2e0-a43a166de767', 'Welche Gewohnheit anderer Leute bringt dich richtig auf die Palme?', 'أي عادة عند الناس توصلك للجنون؟', 'Which habit of other people really gets on your nerves?', 'standard', 'general', false, true, false, 'hot_take'),
('6fbf7492-1405-415e-822f-3043bcbc84ca', 'Worüber streitest du dich am häufigsten mit Freunden?', 'على وش أكثر شي تختلف مع أصحابك؟', 'What do you argue about most often with friends?', 'standard', 'general', false, true, false, 'hot_take'),
('7eb36fee-a303-4c82-808c-0561c86ad2fa', 'Welche Meinung hast du geändert, obwohl du sie früher stur verteidigt hast?', 'أي رأي غيرته بعد ما كنت متمسك فيه بعناد؟', 'Which opinion have you changed even though you used to defend it stubbornly?', 'standard', 'general', false, true, false, 'hot_take'),

-- ── PREDICTION — about the future ──────────────────────────────
('a43d928b-f276-46a2-ab1e-896e6cc6dc17', 'Was ist in 20 Jahren normal, das heute verrückt klingt?', 'وش بيصير طبيعي بعد 20 سنة بس اليوم يبان جنون؟', 'What will be normal in 20 years that sounds crazy today?', 'standard', 'general', false, true, false, 'prediction'),
('a3759b6e-5517-4b16-8e72-f324d4b4805d', 'Welcher Beruf wird in 10 Jahren nicht mehr existieren?', 'أي مهنة بتختفي بعد 10 سنين؟', 'Which job will no longer exist in 10 years?', 'standard', 'general', false, true, false, 'prediction'),
('e1bccb24-d88d-4d0f-b997-b6a1bb12f6f2', 'Was wird die nächste große Erfindung sein, die unseren Alltag verändert?', 'وش بيكون أكبر اختراع جاي يغير حياتنا اليومية؟', 'What will be the next big invention that changes everyday life?', 'standard', 'general', false, true, false, 'prediction'),
('b2f8488a-5ea7-4da8-984b-887f56895189', 'Wie werden Handys in 20 Jahren aussehen?', 'شلون بتصير الجوالات بعد 20 سنة؟', 'What will phones look like in 20 years?', 'standard', 'general', false, true, false, 'prediction'),
('3786aafc-4ac8-489c-86a4-97da488ab163', 'Was wird in Zukunft völlig anders bewertet als heute?', 'وش بيتغير تقييمه تمامًا بالمستقبل عن اليوم؟', 'What will be judged completely differently in the future than it is today?', 'standard', 'general', false, true, false, 'prediction'),
('6636cc2a-643c-4d0c-ad06-98cabdb1adb4', 'Welche Gewohnheit von heute werden unsere Enkel komisch finden?', 'أي عادة عندنا اليوم أحفادنا بيشوفونها غريبة؟', 'Which habit of ours today will our grandkids find weird?', 'standard', 'general', false, true, false, 'prediction'),
('8da28150-3807-4306-ac0e-86925982686b', 'Was wird 2050 als selbstverständlich gelten?', 'وش بيصير شي عادي جدًا سنة 2050؟', 'What will be taken for granted by 2050?', 'standard', 'general', false, true, false, 'prediction'),
('774b83e6-45fa-4562-9eeb-3c62128d0f9e', 'Welche Stadt wird in Zukunft am meisten wachsen?', 'أي مدينة بتكبر أكثر شي بالمستقبل؟', 'Which city will grow the most in the future?', 'standard', 'general', false, true, false, 'prediction'),
('75400ee0-25f2-4794-a7ce-1ff44436faa9', 'Was wird in 10 Jahren aus sozialen Medien geworden sein?', 'وش بيصير مصير السوشيال ميديا بعد 10 سنين؟', 'What will social media have turned into in 10 years?', 'standard', 'general', false, true, false, 'prediction'),
('6ddc8a34-d212-4c66-855c-1583590eb59b', 'Welches Hobby wird in Zukunft total angesagt sein?', 'أي هواية بتصير موضة كبيرة بالمستقبل؟', 'Which hobby will be totally trendy in the future?', 'standard', 'general', false, true, false, 'prediction'),
('0c016073-5305-4eb8-9b48-f701ec399493', 'Wie wird sich das Reisen in den nächsten 20 Jahren verändern?', 'شلون بيتغير السفر بالعشرين سنة الجاية؟', 'How will travel change over the next 20 years?', 'standard', 'general', false, true, false, 'prediction'),
('d35c6f74-6918-4ef6-bc38-abe221b9058a', 'Was aus deiner Kindheit wird bald komplett verschwunden sein?', 'وش من طفولتك بيختفي قريب تمامًا؟', 'What from your childhood will soon be completely gone?', 'standard', 'general', false, true, false, 'prediction'),

-- ── PERSUADE — argue a position ─────────────────────────────────
('6594a6cb-69b1-4587-8297-da62624cc003', 'Überzeuge mich, dass Winter besser ist als Sommer', 'أقنعني إن الشتاء أحسن من الصيف', 'Convince me that winter is better than summer', 'standard', 'general', false, true, false, 'persuade'),
('e3fe2198-8c8a-495f-ba8b-1560c332c6ed', 'Überzeuge mich, dass Katzen besser sind als Hunde', 'أقنعني إن القطط أحسن من الكلاب', 'Convince me that cats are better than dogs', 'standard', 'general', false, true, false, 'persuade'),
('80581a1d-ef0e-4114-a4f3-83ec9cee203d', 'Überzeuge mich, dass früh aufstehen besser ist als lange schlafen', 'أقنعني إن تصحى بدري أحسن من تنام وايد', 'Convince me that waking up early is better than sleeping in', 'standard', 'general', false, true, false, 'persuade'),
('71d9f15e-74b5-479e-b954-324329cc64fc', 'Überzeuge mich, dass Tee besser ist als Kaffee', 'أقنعني إن الشاي أحسن من القهوة', 'Convince me that tea is better than coffee', 'standard', 'general', false, true, false, 'persuade'),
('86924b48-5cf1-40c4-9d2b-44fafa8f9bc7', 'Überzeuge mich, dass Bücher besser sind als Filme', 'أقنعني إن الكتب أحسن من الأفلام', 'Convince me that books are better than movies', 'standard', 'general', false, true, false, 'persuade'),
('33dc5c89-c269-42ef-843c-963b08b588a6', 'Überzeuge mich, dass Urlaub am Meer besser ist als Urlaub in den Bergen', 'أقنعني إن إجازة البحر أحسن من إجازة الجبال', 'Convince me that a beach vacation is better than a mountain vacation', 'standard', 'general', false, true, false, 'persuade'),
('13cd2d7b-ecf8-4ced-8b31-df70c89318fa', 'Überzeuge mich, dass Kochen besser ist als Essen gehen', 'أقنعني إن تطبخ في البيت أحسن من تاكل برا', 'Convince me that cooking is better than eating out', 'standard', 'general', false, true, false, 'persuade'),
('5b83e48f-69d3-47b4-b74d-c3f000ebfca6', 'Überzeuge mich, dass ein ruhiges Leben besser ist als ein aufregendes Leben', 'أقنعني إن الحياة الهادية أحسن من الحياة المثيرة', 'Convince me that a quiet life is better than an exciting life', 'standard', 'general', false, true, false, 'persuade'),
('b5d2ad12-8a3f-4d72-9cfe-131720806a1e', 'Überzeuge mich, dass Zuhause bleiben besser ist als ausgehen', 'أقنعني إن تقعد في البيت أحسن من تطلع برا', 'Convince me that staying in is better than going out', 'standard', 'general', false, true, false, 'persuade'),
('1a409001-4dd5-4121-9b2b-b094b724e959', 'Überzeuge mich, dass Pizza das beste Essen der Welt ist', 'أقنعني إن البيتزا أحسن أكلة بالعالم', 'Convince me that pizza is the best food in the world', 'standard', 'general', false, true, false, 'persuade'),
('c8f24ec1-b045-48e0-acd4-004332e32f40', 'Überzeuge mich, dass Träume wichtiger sind als Pläne', 'أقنعني إن الأحلام أهم من الخطط', 'Convince me that dreams matter more than plans', 'standard', 'general', false, true, false, 'persuade'),
('620e7d77-80ac-449f-80d4-926dd3603e1b', 'Überzeuge mich, dass alte Filme besser sind als neue', 'أقنعني إن الأفلام القديمة أحسن من الجديدة', 'Convince me that old movies are better than new ones', 'standard', 'general', false, true, false, 'persuade'),

-- ── SUPERLATIVE — the most/worst/first ──────────────────────────
('2ef86993-df59-493d-a91c-8f3d4990e274', 'Was ist das Peinlichste, das du je gegoogelt hast?', 'وش أكثر شي محرج قلبته بجوجل؟', 'What''s the most embarrassing thing you''ve ever googled?', 'standard', 'general', false, true, false, 'superlative'),
('f46a3349-363c-4d0d-a99f-e6641d8f19b9', 'Was ist das Verrückteste, das du je gegessen hast?', 'وش أغرب أكلة جربتها بحياتك؟', 'What''s the craziest thing you''ve ever eaten?', 'standard', 'general', false, true, false, 'superlative'),
('0303f9e6-b00c-452b-8934-d715c9693992', 'Was war dein schlimmstes erstes Date?', 'وش كان أسوأ أول موعد لك؟', 'What was your worst first date?', 'standard', 'general', false, true, false, 'superlative'),
('c1158022-8bdf-45ce-b47b-db49fe48dd99', 'Was ist das Teuerste, das du je gekauft und sofort bereut hast?', 'وش أغلى شي اشتريته وندمت عليه على طول؟', 'What''s the most expensive thing you''ve ever bought and instantly regretted?', 'standard', 'general', false, true, false, 'superlative'),
('71af1163-fe03-4f82-adbc-49a737c9b1bb', 'Was war das Erste, das du dir von deinem eigenen Geld gekauft hast?', 'وش أول شي اشتريته بفلوسك الخاصة؟', 'What was the first thing you ever bought with your own money?', 'standard', 'general', false, true, false, 'superlative'),
('dba94b84-bc91-4778-ae35-39c6af928de0', 'Was ist das Mutigste, das du je getan hast?', 'وش أجرأ شي سويته بحياتك؟', 'What''s the bravest thing you''ve ever done?', 'standard', 'general', false, true, false, 'superlative'),
('e3bc7a9a-6c1b-4ed1-ab69-3516846fb778', 'Was war der schlechteste Rat, den dir je jemand gegeben hat?', 'وش أسوأ نصيحة أعطاها لك أحد؟', 'What''s the worst advice anyone has ever given you?', 'standard', 'general', false, true, false, 'superlative'),
('d28223a0-41ff-4bf9-8dcf-961c4901aed8', 'Was ist das Lustigste, das dir je in der Öffentlichkeit passiert ist?', 'وش أطرف موقف صار لك قدام الناس؟', 'What''s the funniest thing that''s ever happened to you in public?', 'standard', 'general', false, true, false, 'superlative'),
('dc99b0dc-1649-46c8-a6f1-8aedde24db59', 'Was ist das Seltsamste, das du in deinem Zimmer aufbewahrst?', 'وش أغرب شي تحطه بغرفتك؟', 'What''s the strangest thing you keep in your room?', 'standard', 'general', false, true, false, 'superlative'),
('fc8cfed6-5721-4257-bb2a-b9a37418aed9', 'Was war die schlechteste Ausrede, die du je benutzt hast?', 'وش أسوأ عذر استخدمته بحياتك؟', 'What''s the worst excuse you''ve ever used?', 'standard', 'general', false, true, false, 'superlative'),
('7a44d3f9-3273-47d4-888c-8a310886fade', 'Was ist das Ungewöhnlichste, das du je geschenkt bekommen hast?', 'وش أغرب هدية استلمتها بحياتك؟', 'What''s the most unusual gift you''ve ever received?', 'standard', 'general', false, true, false, 'superlative'),
('81674f82-8103-487e-8078-fa4038998b28', 'Was war dein größter Fehlkauf aller Zeiten?', 'وش أكبر شرا ندمت عليه بحياتك؟', 'What was your biggest impulse-buy regret ever?', 'standard', 'general', false, true, false, 'superlative')

on conflict (id) do nothing;
