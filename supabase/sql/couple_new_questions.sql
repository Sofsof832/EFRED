-- Adds 15 new questions to EACH of the 8 existing couple sub-levels (see
-- supabase/sql/couple_sublevels.sql for category/sub_level: category
-- 'couple_icebreaker'/'couple_flirt'/'couple_closer'/'couple_deep', each
-- split into sub_level 1/2). This is content ONLY — no schema, no new
-- category, no new game_mode: "Erstes Kapitel"/"Tiefe Verbindung" (see
-- lib/couple.ts's CoupleMode) just point a room at the first 4 or last 4
-- of these same 8 sub-levels, and the original "Zu zweit" room (no
-- coupleMode param) still draws from all 8, unchanged.
--
-- Written for the right audience per sub-level, since a "new couple" room
-- only ever sees icebreaker/flirt and a "long-term couple" room only ever
-- sees closer/deep:
--   - couple_icebreaker + couple_flirt: light, playful, getting-to-know-you
--     — nothing that assumes shared history or asks for real vulnerability.
--   - couple_closer + couple_deep: deep, vulnerable, intimate — assumes
--     real trust already exists between the two answering.
--
-- sub_level column already exists after couple_sublevels.sql — the ALTER
-- below is just defensive idempotency in case this file is ever run
-- against a database that hasn't run that one yet.
--
-- Idempotent: every row below has a fixed id + `on conflict (id) do
-- nothing`, same pattern as debate_questions_seed.sql/impostor_pairs.sql —
-- safe to run this file again.
--
-- Run this in the Supabase dashboard's SQL editor. No redeploy needed —
-- get_random_question already reads category+sub_level (see
-- couple_sublevels.sql); this only adds more rows to its existing pool.

alter table public.questions add column if not exists sub_level int;

-- ============================================================
-- couple_icebreaker, sub_level 1 — "Erster Blick 👀"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('5cbc673c-1b14-496b-a2ea-93267fe4fa7e', 'Was ist dir an mir aufgefallen, bevor wir zusammengekommen sind?', 'وش أول شي لاحظته فيني قبل لا نرتبط؟', 'What''s something about me you noticed before we got together?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('6f24c3c7-308c-4f24-b4cb-bcf7f31c3547', 'Was war dein erster Eindruck von mir, ganz ehrlich?', 'وش كان أول انطباع عندك عني، بصراحة؟', 'What was your first impression of me, honestly?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('113c9328-3b00-4850-a531-dcaa162f2967', 'Was ist dein absolutes Komfort-Essen?', 'وش أكلتك المفضلة اللي ترتاح لها نفسيتك؟', 'What''s your ultimate comfort food?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('8cc32457-0e42-4434-a457-ca381294448f', 'Welcher Song bringt dich sofort in gute Laune?', 'أي أغنية تحمسك على طول لما تسمعها؟', 'What song instantly puts you in a good mood?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('17aafa07-fee9-45d1-981f-9a2ba66f1786', 'Kaffee oder Tee — und wie trinkst du ihn am liebsten?', 'قهوة ولا شاي — وكيف تحبه بالضبط؟', 'Coffee or tea — and how do you take it?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('1789d8d2-c81c-4e22-83a6-2ee2a1a3c7f6', 'Wie sieht dein perfekter fauler Sonntag aus?', 'كيف يكون يوم الأحد الكسول المثالي عندك؟', 'What does your perfect lazy Sunday look like?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('ba15e079-f946-4b88-9f6b-d46d44111004', 'Welchen Film oder welche Serie könntest du immer wieder schauen?', 'أي فيلم أو مسلسل تقدر تشوفه مليون مرة؟', 'What movie or show could you rewatch forever?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('9533d098-97ed-4cd1-b3ad-93b7b1e36d64', 'Bist du eher ein Morgenmensch oder eine Nachteule?', 'إنت أكثر إنسان صباحي ولا بومة ليل؟', 'Are you more of a morning person or a night owl?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('edd92c77-8f1a-474a-b345-f54d0a0f9c2c', 'Wie überrascht man dich am liebsten?', 'كيف تحب أحد يفاجئك؟', 'What''s your favorite way to be surprised?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('6cec68e3-87fa-4eeb-886f-7bdd85f33260', 'Für welches Hobby wünschst du dir mehr Zeit?', 'أي هواية تتمنى يكون عندك وقت أكثر لها؟', 'What hobby do you wish you had more time for?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('e704da36-1859-406e-a26c-8210bafcf193', 'Worüber hast du zuletzt so richtig gelacht?', 'آخر شي ضحكتك من قلبك وش كان؟', 'What''s the last thing that made you laugh really hard?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('15137573-d787-443d-8909-7df8084ec9a9', 'Fensterplatz oder Gang — und warum?', 'مقعد الشباك ولا الممر — وليش؟', 'Window seat or aisle seat — and why?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('f40fd6c6-630b-477f-9208-41a5307f8042', 'Was ist deine Liebessprache, glaubst du?', 'وش هي لغة حبك في رايك؟', 'What do you think your love language is?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('17a65bf4-966d-4bc3-8e42-18dbdb0add5a', 'Welchen Ort wolltest du schon immer besuchen?', 'أي مكان تتمنى تزوره من زمان؟', 'What''s a place you''ve always wanted to visit?', 'standard', 'couple_icebreaker', 1, false, true, false),
  ('9e278da2-5010-47a6-b51a-9fd5d4db6999', 'Wie sieht dein perfektes erstes Date aus — auch wenn unseres schon gelaufen ist?', 'كيف يكون الديت الأول المثالي عندك — حتى لو ديتنا صار خلاص؟', 'What''s your idea of a perfect first date — even though ours already happened?', 'standard', 'couple_icebreaker', 1, false, true, false)
on conflict (id) do nothing;

-- ============================================================
-- couple_icebreaker, sub_level 2 — "Schmetterlinge 🦋"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('2cbd108e-3703-481a-adac-39bbf8889afd', 'Was verstehen Leute an dir oft komplett falsch?', 'وش الشي اللي الناس دايم يفهمونه غلط فيك؟', 'What''s something people always get wrong about you?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('a2e2c8fd-3df7-45c9-8da5-f5c147c202bd', 'Hast du ein schräges Talent?', 'عندك موهبة غريبة محد يعرف عنها؟', 'What''s a weird talent you have?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('8d4cabcb-808e-4c64-800d-44535acd09c9', 'Was ist deine schönste Kindheitserinnerung?', 'وش أحلى ذكرى عندك من طفولتك؟', 'What''s your favorite childhood memory?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('79933f6e-594e-4840-807d-f9ff05d39ebf', 'Bist du eher ein Planer oder eher "schauen wir mal, was passiert"?', 'إنت أكثر شخص يخطط ولا "نشوف وش بيصير"؟', 'Are you more of a planner or a "let''s see what happens" person?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('55bb3f3c-6279-47b1-b4de-bf7438936302', 'Was war das beste Geschenk, das du je bekommen hast?', 'وش أحلى هدية وصلتك في حياتك؟', 'What''s the best gift you''ve ever received?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('7c35e9ad-955b-48e8-bd14-66c6cc67c328', 'Welches Essen würdest du niemals probieren?', 'أي أكلة ما بتجربها أبد؟', 'What''s a food you refuse to try?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('84fe9708-6058-4aa1-9bb6-085ef0416850', 'Strandurlaub oder Bergurlaub?', 'رحلة بحر ولا رحلة جبل؟', 'Beach vacation or mountain vacation?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('f6db64b5-df55-49dd-9669-48129e82dcd7', 'Welche App auf deinem Handy nutzt du viel zu oft?', 'أي تطبيق في جوالك تستخدمه أكثر من اللازم؟', 'What''s an app on your phone you use way too much?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('d134f766-b759-4c4a-9b9d-487fc8b8271b', 'Was liebst du am meisten an deiner besten Freundschaft?', 'وش أحلى شي في صديقك المقرب؟', 'What''s your favorite thing about your best friend?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('d15da135-5876-4abb-bb8c-ee0c60ab98aa', 'Welche Kleinigkeit macht deinen Tag sofort besser?', 'وش الشي البسيط اللي يفرحك على طول؟', 'What''s a small thing that instantly makes your day better?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('58a4a347-ba07-4c5a-a574-e21dcd092f94', 'Mit wem — noch lebend — würdest du gerne mal essen gehen?', 'لو تقدر تتعشى مع شخص حي، مين بيكون؟', 'If you could have dinner with anyone alive, who would it be?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('3e425c37-5a00-420e-8c94-c22082f4ff08', 'Was regt dich an anderen am meisten auf?', 'وش أكثر شي يضايقك من تصرفات الناس؟', 'What''s your biggest pet peeve?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('d2d65a1c-a37d-4ad4-851d-698d883eeb2e', 'An welches Kompliment erinnerst du dich noch heute?', 'أي مجاملة انقالت لك وإلى الحين تتذكرها؟', 'What''s a compliment you got that you still remember?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('1f4d91ca-b574-412f-a3f6-6ac8224c8c5b', 'Welche Jahreszeit magst du am liebsten und warum?', 'وش فصلك المفضل وليش؟', 'What''s your favorite season and why?', 'standard', 'couple_icebreaker', 2, false, true, false),
  ('5a8eb214-5a61-4966-b5b9-d318a70479c5', 'Was steht auf deiner Bucket-List?', 'وش موجود في قائمة أحلامك اللي تبي تسويها بحياتك؟', 'What''s something on your bucket list?', 'standard', 'couple_icebreaker', 2, false, true, false)
on conflict (id) do nothing;

-- ============================================================
-- couple_flirt, sub_level 1 — "Funkenflug ✨"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('fb275052-7f1a-4ce6-b641-9d31ab81316d', 'Wann genau hast du angefangen, mich attraktiv zu finden?', 'متى بالضبط بديت تلقاني جذاب؟', 'What was the exact moment you started finding me attractive?', 'standard', 'couple_flirt', 1, false, true, false),
  ('9d1a1f68-c8c5-4347-828b-1f2ea7c8ef64', 'Was gefällt dir am meisten an meinem Lächeln oder meinem Lachen?', 'وش أحلى شي في ابتسامتي أو ضحكتي بنظرك؟', 'What''s your favorite thing about my smile or my laugh?', 'standard', 'couple_flirt', 1, false, true, false),
  ('304a82eb-c200-45af-a691-27c112da5b25', 'Welchen Kosenamen würdest du mir gerne geben?', 'أي لقب تحب تناديني فيه؟', 'What''s a nickname you''d want to give me?', 'standard', 'couple_flirt', 1, false, true, false),
  ('656321a0-3132-41a1-8687-4fecbacbef03', 'Was ist der cheesigste Spruch, den du wirklich bei mir bringen würdest?', 'وش أكثر جملة "تهريجة" بس بتقولها لي فعلاً؟', 'What''s the cheesiest pickup line you''d actually use on me?', 'standard', 'couple_flirt', 1, false, true, false),
  ('ae97f5d2-60c0-4297-a331-cb287664e280', 'Welches Outfit von mir liebst du heimlich?', 'أي إطلالة لي تعجبك بالسر؟', 'What outfit of mine do you secretly love?', 'standard', 'couple_flirt', 1, false, true, false),
  ('02ecca51-4349-4033-88ac-4e95d2ece4e0', 'Was mache ich, das du einfach nur zum Dahinschmelzen findest?', 'وش الشي اللي أسويه وتلقاه كيوت ما تتحمله؟', 'What''s something I do that you find irresistibly cute?', 'standard', 'couple_flirt', 1, false, true, false),
  ('d6a72cf0-63e7-42b0-aa1e-83c6e48bec42', 'Wenn wir einen Song hätten, welcher sollte es sein?', 'لو كان لنا أغنية، وش لازم تكون؟', 'If we had a song, what should it be?', 'standard', 'couple_flirt', 1, false, true, false),
  ('56f13942-fb35-4dd3-b62a-afebfd00ebda', 'Wie soll ich dir morgens am liebsten "guten Morgen" sagen?', 'كيف تحب أقول لك صباح الخير؟', 'What''s your favorite way for me to say good morning to you?', 'standard', 'couple_flirt', 1, false, true, false),
  ('8a832945-b11c-4a35-afbb-80b315c94741', 'Welche Date-Idee wolltest du schon lange mit mir ausprobieren?', 'أي فكرة ديت تتمنى نجربها مع بعض من زمان؟', 'What''s a date idea you''ve been dying to try with me?', 'standard', 'couple_flirt', 1, false, true, false),
  ('c8dbfcc7-b23a-43e7-ae58-e2f6a9bbcab2', 'Was ist dir körperlich zuerst an mir aufgefallen?', 'أول شي لاحظته فيني من الشكل وش كان؟', 'What''s the first thing you noticed physically about me?', 'standard', 'couple_flirt', 1, false, true, false),
  ('7890d93e-4e34-4425-b4b2-2176f32eed12', 'Auf einer Skala von 1 bis 10, wie nervös warst du vor unserem ersten Date?', 'من 1 إلى 10، كم كانت توترك قبل أول ديت لنا؟', 'On a scale of 1-10, how nervous were you before our first date?', 'standard', 'couple_flirt', 1, false, true, false),
  ('e0904351-7724-43d6-97ef-b4fa155b159b', 'Wie flirtet man dich am liebsten an?', 'كيف تحب أحد يغازلك؟', 'What''s your favorite way to be flirted with?', 'standard', 'couple_flirt', 1, false, true, false),
  ('dc435f00-02a9-4fac-adb1-9d5cc91480f2', 'Welches Kompliment würdest du gerne öfter von mir hören?', 'أي مجاملة تحب تسمعها مني أكثر؟', 'What''s a compliment you''d love to hear from me more often?', 'standard', 'couple_flirt', 1, false, true, false),
  ('ed05f552-78ef-44d6-9e69-d6cae21007bd', 'Was mache ich Kleines, das dich zum Lächeln bringt, ohne dass ich es merke?', 'وش الشي البسيط اللي أسويه ويضحكك من دون ما أدري؟', 'What''s something small I do that makes you smile without me knowing?', 'standard', 'couple_flirt', 1, false, true, false),
  ('21a15bee-40b6-480c-90e3-297a1f062614', 'Wenn du unsere Chemie in einem Wort beschreiben müsstest, welches wäre es?', 'لو تصف الكيمياء اللي بيننا بكلمة وحدة، وش بتكون؟', 'If you had to describe our chemistry in one word, what would it be?', 'standard', 'couple_flirt', 1, false, true, false)
on conflict (id) do nothing;

-- ============================================================
-- couple_flirt, sub_level 2 — "Verlangen 🔥"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('a6a0fc57-8211-49c4-b5be-467c6110b12e', 'Was ist das Attraktivste, was ich je getan habe, ohne es überhaupt zu versuchen?', 'وش أجمل شي سويته بدون ما أتقصد فيه؟', 'What''s the most attractive thing I''ve ever done without trying?', 'standard', 'couple_flirt', 2, false, true, false),
  ('201a4b83-7e95-4ff0-a69c-3ac61dd084b3', 'Wie küsst du dich am liebsten zur Begrüßung oder zum Abschied?', 'كيف تحب القبلة وقت السلام أو الوداع؟', 'What''s your favorite way to be kissed hello or goodbye?', 'standard', 'couple_flirt', 2, false, true, false),
  ('de20f372-28a1-4d41-9c63-062033026e29', 'Welche Eigenschaft an mir hättest du dich nie erwartet, dass sie dich anzieht?', 'أي صفة فيني ما كنت تتوقع تعجبك بس عجبتك؟', 'What''s a trait of mine you didn''t expect to fall for?', 'standard', 'couple_flirt', 2, false, true, false),
  ('75510d41-e75f-4c19-a019-71a96120478c', 'Was Flirtiges wolltest du mir schon mal sagen, hast es aber nie getan?', 'وش كلمة "دلع" تبيها تقولها لي بس ما قلتها لين الحين؟', 'What''s something flirty you''ve wanted to say to me but haven''t?', 'standard', 'couple_flirt', 2, false, true, false),
  ('b4a493f7-a836-41a8-8791-b6b040b27192', 'Was ist bisher deine liebste Erinnerung an uns?', 'وش أحلى ذكرى بيننا لين الحين؟', 'What''s your favorite memory of us so far?', 'standard', 'couple_flirt', 2, false, true, false),
  ('aca30c99-bf20-4498-a167-70288ae46d98', 'Welchen Moment von uns würdest du einfrieren, wenn du könntest?', 'لو تقدر توقف لحظة بيننا في الزمن، أي لحظة بتختار؟', 'If you could freeze one moment of us together, which one?', 'standard', 'couple_flirt', 2, false, true, false),
  ('4b83d977-82bd-4847-8608-d99a9e7effe3', 'Was ist das Romantischste, das du dir schon mal mit uns vorgestellt hast?', 'وش أروع شي رومانسي تخيلته إنه بيصير بيننا؟', 'What''s the most romantic thing you''ve imagined us doing?', 'standard', 'couple_flirt', 2, false, true, false),
  ('87ae5059-8aba-4ea6-b2cf-377bf8a9b786', 'Welchen albernen Insider-Witz von uns liebst du besonders?', 'أي نكتة خاصة بيننا تحبها وايد؟', 'What''s a silly inside joke of ours you love?', 'standard', 'couple_flirt', 2, false, true, false),
  ('5b561e40-b941-4b43-a8b6-f4723bf81157', 'Wie zeige ich dir am liebsten, dass ich an dich denke?', 'كيف أحب أوريك إني أفكر فيك دايم؟', 'What''s your favorite way for me to show you I care?', 'standard', 'couple_flirt', 2, false, true, false),
  ('911535ca-d1c0-49b3-8653-2fdc5b640c6e', 'Was an mir hat dich positiv überrascht?', 'وش شي فيني فاجأك بطريقة حلوة؟', 'What''s something about me that surprised you in a good way?', 'standard', 'couple_flirt', 2, false, true, false),
  ('192f6b5a-c973-4ca2-a025-515bdbde0eea', 'Welche kleine Geste von mir lässt dich jedes Mal dahinschmelzen?', 'أي حركة بسيطة مني تذوبك كل مرة؟', 'What''s a small gesture from me that always melts you?', 'standard', 'couple_flirt', 2, false, true, false),
  ('f8e80399-e338-4589-a629-c6fc7d5e248c', 'Was machst du am liebsten mit mir, das kein klassisches "Date" ist?', 'وش أحلى شي تسوونه مع بعض غير الديتات العادية؟', 'What''s your favorite thing to do together that isn''t "a date"?', 'standard', 'couple_flirt', 2, false, true, false),
  ('d1476c0c-4531-402c-8c96-904b494c36fd', 'Welches Kompliment über dein Aussehen glaubst du mir wirklich, wenn ich es sage?', 'أي مجاملة عن شكلك تصدقها فعلاً لما أقولها لك؟', 'What''s a compliment about your looks that you actually believe when I say it?', 'standard', 'couple_flirt', 2, false, true, false),
  ('fc293b91-c70b-4351-98c6-4f27d90dee3f', 'Was findest du an mir sexy, das gar nichts mit dem Aussehen zu tun hat?', 'وش شي فيني تلقاه "جذاب" وما له علاقة بالشكل أبد؟', 'What''s something you find sexy that has nothing to do with looks?', 'standard', 'couple_flirt', 2, false, true, false),
  ('25e6eebb-9ac5-43ee-af8a-75d673f0637c', 'Wie sollte ich dich diese Woche überraschen?', 'كيف تحب أفاجئك هالأسبوع؟', 'What''s a way you''d love for me to surprise you this week?', 'standard', 'couple_flirt', 2, false, true, false)
on conflict (id) do nothing;

-- ============================================================
-- couple_closer, sub_level 1 — "Echte Worte 💬"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('b8575fd9-b624-4f8e-b88a-098ba27dc005', 'Welche Angst hast du bezüglich unserer Beziehung, die du mir noch nie gesagt hast?', 'وش الخوف اللي عندك من علاقتنا وما قلته لي أبد؟', 'What''s a fear you have about this relationship that you haven''t told me?', 'standard', 'couple_closer', 1, false, true, false),
  ('6d418f7d-c75f-4bd9-8415-95f215a5e837', 'Was aus deiner Vergangenheit prägt heute noch, wie du liebst?', 'وش شي من ماضيك إلى الحين يأثر في طريقة حبك؟', 'What''s something from your past that still shapes how you love?', 'standard', 'couple_closer', 1, false, true, false),
  ('f0e17453-f115-432b-ae27-06b2e378513f', 'Was brauchst du am meisten von mir, wenn du gestresst bist?', 'وش أكثر شي تحتاجه مني وقت تكون متوتر؟', 'What do you need most from me when you''re stressed?', 'standard', 'couple_closer', 1, false, true, false),
  ('404dbcca-f924-4e6b-a84f-2226db346d23', 'Wann hast du dich von mir wirklich gesehen und verstanden gefühlt?', 'متى حسّيت إني شفتك وفهمتك بصدق؟', 'What''s a moment you felt truly seen by me?', 'standard', 'couple_closer', 1, false, true, false),
  ('a27ea1d6-77e5-4533-9472-c8446a439e68', 'Wobei fühlst du dich unsicher und wünschst dir, dass ich das besser verstehe?', 'وش شي تحس فيه بعدم أمان وتبيني أفهمه أكثر؟', 'What''s something you''re insecure about that you''d like me to understand?', 'standard', 'couple_closer', 1, false, true, false),
  ('1d04b05e-cf5a-4f89-bc90-7385dabc7bcc', 'Welches Versprechen wünschst du dir, dass wir uns geben?', 'أي وعد تتمنى نتعاهد عليه مع بعض؟', 'What''s a promise you want us to make to each other?', 'standard', 'couple_closer', 1, false, true, false),
  ('7b188023-7d1f-40cd-813c-a82ea9021b77', 'Welche unbequeme Wahrheit über dich selbst hast du inzwischen akzeptiert?', 'وش حقيقة صعبة عن نفسك تقبلتها أخيراً؟', 'What''s a hard truth about yourself you''ve come to accept?', 'standard', 'couple_closer', 1, false, true, false),
  ('1320a539-a3ee-4d11-ad38-10f504ce5de1', 'Was ist deiner Meinung nach gerade unsere größte Herausforderung als Paar?', 'برأيك وش أكبر تحدي يواجهنا كزوجين هالفترة؟', 'What do you think is our biggest challenge as a couple right now?', 'standard', 'couple_closer', 1, false, true, false),
  ('5cab16b9-b987-4e31-a2f3-74c971f0563b', 'Was mache ich, das dich ungewollt verletzt, auch wenn es klein ist?', 'وش شي أسويه يجرحك بدون ما أقصد، حتى لو بسيط؟', 'What''s something I do that unintentionally hurts you, even a little?', 'standard', 'couple_closer', 1, false, true, false),
  ('c18caed8-9231-402a-8b2f-37d1569afb39', 'Welche Wunde aus einer früheren Beziehung heilst du noch?', 'وش جرح من علاقة سابقة إلى الحين تتعافى منه؟', 'What''s a wound from a past relationship you''re still healing?', 'standard', 'couple_closer', 1, false, true, false),
  ('f0606291-5c10-4ae4-a35f-35db2b5e58c0', 'Was bedeutet "Zuhause" für dich — und fühle ich mich wie Zuhause an?', 'وش يعني لك كلمة "بيت"، وهل حاسس إني بيتك؟', 'What does "home" mean to you, and do I feel like home?', 'standard', 'couple_closer', 1, false, true, false),
  ('fc8d6f02-be5e-43e3-9f06-41968647ac7c', 'Was hast du noch nie jemandem erzählt, das du mir erzählen würdest?', 'وش شي ما قلته لأحد بحياتك بس ممكن تقوله لي؟', 'What''s something you''ve never told anyone that you''d tell me?', 'standard', 'couple_closer', 1, false, true, false),
  ('64986e52-db9a-4f7d-be3b-f2f778342ef9', 'Wann hast du an uns gezweifelt, und was hat dich zurückgebracht?', 'متى شكيت في علاقتنا، وشنو رجعك؟', 'What''s a moment you doubted us, and what brought you back?', 'standard', 'couple_closer', 1, false, true, false),
  ('8b64523c-9933-4576-86b0-b126b7a121b7', 'Was brauchst du, dass ich öfter zu dir sage?', 'وش تحب تسمعه مني أكثر؟', 'What do you need to hear from me more often?', 'standard', 'couple_closer', 1, false, true, false),
  ('f9e05134-94a1-45b0-a931-43ea9ea2b34e', 'Welchen Teil von dir lernst du gerade erst zu lieben?', 'أي جزء فيك إلى الحين تتعلم تحبه؟', 'What''s a part of yourself you''re still learning to love?', 'standard', 'couple_closer', 1, false, true, false)
on conflict (id) do nothing;

-- ============================================================
-- couple_closer, sub_level 2 — "Angekommen 🤝"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('a0b3f123-d4b8-4bb5-9d04-0545ecfc9aca', 'Was war das Schwerste, das du je verzeihen musstest?', 'وش أصعب شي اضطريت تسامح عليه بحياتك؟', 'What''s the hardest thing you''ve ever had to forgive?', 'standard', 'couple_closer', 2, false, true, false),
  ('dea5484f-2278-490c-924b-586b99baa8ff', 'Was bedeutet Vertrauen für dich — und habe ich es mir verdient?', 'وش تعني لك كلمة "ثقة"، وهل أنا استحقيتها؟', 'What does trust mean to you, and have I earned it?', 'standard', 'couple_closer', 2, false, true, false),
  ('46156893-14ef-42f7-9756-85d4c237e69a', 'Was in deiner Familie beeinflusst, wie du Liebe zeigst?', 'وش شي في عائلتك يأثر على طريقة إظهارك للحب؟', 'What''s something about your family that affects how you show love?', 'standard', 'couple_closer', 2, false, true, false),
  ('1022c614-a984-40d8-bdd9-5dd4b18221a2', 'Welche Zukunftsangst hast du mir noch nicht erzählt?', 'أي خوف من المستقبل ما شاركتني فيه؟', 'What''s a fear about the future you haven''t shared with me?', 'standard', 'couple_closer', 2, false, true, false),
  ('37c40121-d700-489a-aac6-ca5fd8ae6aa1', 'Wie könnte ich dich besser unterstützen, ohne dass ich es merke?', 'كيف أقدر أدعمك بشكل أحسن وأنا ما أدري إني مقصر؟', 'What''s a way I could support you better that I might not realize?', 'standard', 'couple_closer', 2, false, true, false),
  ('29d8da32-5862-4c1e-a036-371844010d61', 'Was hast du für diese Beziehung geopfert?', 'وش شي ضحيت فيه عشان هالعلاقة؟', 'What''s something you sacrificed for this relationship?', 'standard', 'couple_closer', 2, false, true, false),
  ('d266e592-c563-4606-b966-298b1cb4ce9f', 'Welche Erinnerung mit mir hat verändert, wie du Liebe siehst?', 'أي ذكرى معي غيرت نظرتك للحب؟', 'What''s a memory with me that changed how you see love?', 'standard', 'couple_closer', 2, false, true, false),
  ('b737d19d-b22b-4a14-9350-735275dc156e', 'Was, glaubst du, verstehe ich an dir noch nicht ganz?', 'برأيك وش شي فيك إلى الحين ما فهمته زين؟', 'What do you think I don''t fully understand about you yet?', 'standard', 'couple_closer', 2, false, true, false),
  ('228ebfeb-40f6-4254-b00e-a62fab73e2e3', 'Wie bist du durch unsere Beziehung gewachsen?', 'كيف كبرت أو تطورت بسبب علاقتنا؟', 'What''s a way you''ve grown because of our relationship?', 'standard', 'couple_closer', 2, false, true, false),
  ('8adbdb14-d9ea-4dd8-9139-607f0afd72a4', 'Was musst du dir selbst noch verzeihen?', 'وش شي لازم تسامح نفسك عليه؟', 'What''s something you need to forgive yourself for?', 'standard', 'couple_closer', 2, false, true, false),
  ('dc80a7f3-df66-4bbd-bc09-fb1421d7b87b', 'Wann hast du dich von mir am meisten geliebt gefühlt?', 'متى حسّيت إني أحبك أكثر لحظة بحياتك؟', 'What''s a moment you felt most loved by me?', 'standard', 'couple_closer', 2, false, true, false),
  ('7614a7c8-c19b-4017-a6e6-02ad34016512', 'Welchen Wert würdest du in dieser Beziehung niemals aufgeben?', 'أي قيمة ما بتتنازل عنها أبد في هالعلاقة؟', 'What''s a value you''d never compromise on in this relationship?', 'standard', 'couple_closer', 2, false, true, false),
  ('9b8608a3-ecb1-44a0-8ee7-0fb10c1a738a', 'Was aus deiner Kindheit beeinflusst dich noch heute?', 'وش شي من طفولتك إلى الحين يأثر فيك؟', 'What''s something about your childhood that still affects you today?', 'standard', 'couple_closer', 2, false, true, false),
  ('0f5bfd19-0fbd-494d-ac01-5e3b04117cf3', 'Wie schützt du dein Herz, sogar bei mir?', 'كيف تحمي قلبك حتى وأنت معي؟', 'What''s a way you protect your heart, even with me?', 'standard', 'couple_closer', 2, false, true, false),
  ('925e819c-5697-44de-9be4-41550cf741eb', 'Was soll ich niemals aufhören zu tun?', 'وش تتمنى ما أوقف عن سويته أبد؟', 'What do you hope I never stop doing?', 'standard', 'couple_closer', 2, false, true, false)
on conflict (id) do nothing;

-- ============================================================
-- couple_deep, sub_level 1 — "Ungeschützt 🕊️"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('26a21945-3b23-4a9c-a5ef-2718cf3c0370', 'Was ist deine tiefste Angst, mich zu verlieren?', 'وش أعمق خوف عندك من فقداني؟', 'What''s the deepest fear you have about losing me?', 'standard', 'couple_deep', 1, false, true, false),
  ('be8c0c6e-d8a7-49d1-82bc-a9451140f554', 'Welche Version von dir hast du Angst, mir zu zeigen?', 'أي نسخة منك تخاف تورّيها لي؟', 'What''s a version of yourself you''re afraid to show me?', 'standard', 'couple_deep', 1, false, true, false),
  ('420dc0e7-4409-4cbe-b6ea-8b109ecacf39', 'Was hast du über uns noch nie laut ausgesprochen?', 'وش شي عن علاقتنا ما قلته بصوت عالي أبد؟', 'What''s something you''ve never said out loud about us?', 'standard', 'couple_deep', 1, false, true, false),
  ('d095dde2-2eda-4bff-a48e-8d7697cb0c53', 'Was, glaubst du, könnte uns zerbrechen — und wie vermeiden wir das?', 'برأيك وش ممكن يفرقنا، وكيف نتجنبه؟', 'What do you think would break us, and how do we avoid it?', 'standard', 'couple_deep', 1, false, true, false),
  ('1940aba9-4752-4e88-99b6-28bb642c867d', 'Welche Wahrheit über deine Gefühle für mich macht dir ein bisschen Angst?', 'وش حقيقة عن مشاعرك تجاهي تخوفك شوي؟', 'What''s a truth about your feelings for me that scares you a little?', 'standard', 'couple_deep', 1, false, true, false),
  ('dccd5664-a222-4a26-b677-652a6040046d', 'Was brauchst du von mir, hast aber Angst, danach zu fragen?', 'وش شي تحتاجه مني بس تخاف تطلبه؟', 'What''s something you need from me that you''re afraid to ask for?', 'standard', 'couple_deep', 1, false, true, false),
  ('4db9c68c-a219-42d8-a787-d5d9e8b3e9b4', 'Wann hast du dich mir gegenüber am verletzlichsten gefühlt?', 'متى حسّيت إنك أضعف ما تكون قدامي؟', 'What''s the most vulnerable you''ve ever felt with me?', 'standard', 'couple_deep', 1, false, true, false),
  ('732f1597-8a9c-4354-823a-2cc47fd7dd54', 'Welcher Zweifel an dir selbst beeinflusst, wie du mich liebst?', 'أي شك في نفسك يأثر على طريقة حبك لي؟', 'What''s a doubt about yourself that affects how you love me?', 'standard', 'couple_deep', 1, false, true, false),
  ('2686a94c-f14f-4c9c-ac8b-b4e4a7212a7f', 'Was sollte ich wissen, wenn das hier unser letztes Gespräch wäre?', 'لو كان هذا آخر كلام بيننا، وش تبيني أعرفه؟', 'What would you want me to know if this were our last conversation?', 'standard', 'couple_deep', 1, false, true, false),
  ('c87ac829-8bb6-48a6-9a8f-7f085d5363f4', 'Was an unserer Zukunft macht dir gleichzeitig Angst und Vorfreude?', 'وش شي بمستقبلنا يحمسك ويخوفك بنفس الوقت؟', 'What''s something about our future that excites and terrifies you at once?', 'standard', 'couple_deep', 1, false, true, false),
  ('2b63880b-17f1-44cc-97a2-31f1fbc17863', 'Wie habe ich etwas in dir geheilt?', 'كيف قدرت أشفي شي فيك؟', 'What''s a way I''ve healed something in you?', 'standard', 'couple_deep', 1, false, true, false),
  ('9030c4ee-f5f1-41c1-9b7e-521f6a2d14a7', 'Welchen Teil deiner Seele hast du nur mir je gezeigt?', 'أي جزء من روحك ما وريته إلا لي؟', 'What''s a part of your soul you''ve only ever shown me?', 'standard', 'couple_deep', 1, false, true, false),
  ('38416f46-28bc-480a-8a60-be0403622f3f', 'Worin bist du mir gegenüber immer noch nicht ganz ehrlich, aus Angst?', 'وش شي إلى الحين تخاف تصارحني فيه بصراحة كاملة؟', 'What''s something you''re still afraid to be fully honest with me about?', 'standard', 'couple_deep', 1, false, true, false),
  ('d3ddcf09-54eb-4d7b-a32f-690879cf48c4', 'Wie sieht bedingungslose Liebe mit mir für dich eigentlich aus?', 'كيف تشوف الحب اللامشروط بيني وبينك فعلياً؟', 'What do you think unconditional love with me actually looks like?', 'standard', 'couple_deep', 1, false, true, false),
  ('1f305d1f-a7c9-40d3-a473-e5615f57115f', 'Was ist das Ehrlichste, was du gerade darüber sagen kannst, wie sehr du mich liebst?', 'وش أصدق كلام تقدر تقوله الحين عن قد وش تحبني؟', 'What''s the realest thing you can say about how much you love me right now?', 'standard', 'couple_deep', 1, false, true, false)
on conflict (id) do nothing;

-- ============================================================
-- couple_deep, sub_level 2 — "Seelenbund 💫"
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, sub_level, is_daily, is_active, ai_generated)
values
  ('d8f29280-cc1c-44e7-a62b-3bd6634108a5', 'Wenn du wüsstest, wir hätten nur noch ein Jahr zusammen, was würdest du ab heute ändern?', 'لو تدري إنه ما بقي بيننا غير سنة وحدة، وش بتغيره من اليوم؟', 'If you knew we had one year left together, what would you change starting today?', 'standard', 'couple_deep', 2, false, true, false),
  ('bb95dd59-4ce7-4174-9539-6eb1b6cdd339', 'Welches Geheimnis über dich trägst du ganz allein mit dir herum?', 'وش سر عن نفسك تحمله لحالك من زمان؟', 'What''s a secret about yourself you''ve been carrying alone?', 'standard', 'couple_deep', 2, false, true, false),
  ('74c7d7ae-fdb8-4adb-ae66-3e5bc9edd931', 'Was bedeutet es dir, dass ich dich jeden Tag immer noch wähle?', 'وش يعني لك إني كل يوم إلى الحين أختارك؟', 'What does it mean to you that I chose you, every day, still?', 'standard', 'couple_deep', 2, false, true, false),
  ('a7bb7602-51d0-4d35-bf02-4f2b0011cb57', 'Wann wusstest du, dass du dir ein Leben ohne mich nicht mehr vorstellen kannst?', 'متى عرفت إنك ما تقدر تتخيل حياتك بدوني؟', 'What''s the moment you knew you couldn''t imagine life without me?', 'standard', 'couple_deep', 2, false, true, false),
  ('9f6220d5-e3d7-40c5-9101-dae5de2064ce', 'Was an deiner Seele hat bisher nur ich gesehen?', 'وش شي في روحك محد شافه غيري؟', 'What''s something about your soul that only I have ever seen?', 'standard', 'couple_deep', 2, false, true, false),
  ('0c0a2295-9a9f-4e73-aaeb-ba27aa9249bf', 'Was sollte ich dir für den Rest unseres Lebens versprechen?', 'وش تبيني أوعدك فيه لبقية عمرنا؟', 'What do you need me to promise you, for the rest of our life?', 'standard', 'couple_deep', 2, false, true, false),
  ('9c0e17eb-b5d0-4acd-b78f-73ed89a9bf4d', 'Welche Angst vorm Altwerden würdest du nur mit mir teilen?', 'أي خوف من الكبر بالعمر ما بتشاركه إلا معي؟', 'What''s a fear about growing old that you''d only ever share with me?', 'standard', 'couple_deep', 2, false, true, false),
  ('be35051a-0502-423a-9388-231fef137707', 'Wie fühlst du dich mir gerade am tiefsten verbunden?', 'الحين، وش أعمق شعور ارتباط تحس فيه تجاهي؟', 'What''s the deepest way you feel connected to me right now?', 'standard', 'couple_deep', 2, false, true, false),
  ('c3e218c4-d759-458e-8ece-d721002027ca', 'Was Unausgesprochenes zwischen uns sollten wir endlich laut aussprechen?', 'وش شي بيننا ما انقال بس لازم أخيراً نقوله بصوت عالي؟', 'What''s something unspoken between us that we should finally say out loud?', 'standard', 'couple_deep', 2, false, true, false),
  ('f7884456-808c-46ce-826b-b00ccc138cac', 'Welchen Teil deines Herzens beschützt du immer noch, sogar vor mir?', 'أي جزء من قلبك إلى الحين تحميه حتى مني؟', 'What''s a piece of your heart you''re still protecting, even from me?', 'standard', 'couple_deep', 2, false, true, false),
  ('e7badcb4-c770-4968-bbb5-3fe9accb3bf2', 'Was soll unsere Liebe den Menschen um uns herum beibringen?', 'وش تتمنى حبنا يعلمه للناس اللي حولنا؟', 'What would you want our love to teach the people around us?', 'standard', 'couple_deep', 2, false, true, false),
  ('a2d033db-2e4d-48cd-90a9-9ec0f47112dd', 'Was ist das Wahrste, das du über dich selbst weißt und noch nie jemandem erzählt hast?', 'وش أصدق شي تعرفه عن نفسك وما قلته لحد أبد؟', 'What''s the truest thing you know about yourself that you''ve never told anyone else?', 'standard', 'couple_deep', 2, false, true, false),
  ('1f8a6e10-37ff-4ed5-b768-65a6d3659642', 'Was sollte ich immer bei mir tragen, egal was mit uns passiert?', 'وش تبيني أحمله معي، مهما صار فينا؟', 'What''s something you''d want me to carry with me, no matter what happens to us?', 'standard', 'couple_deep', 2, false, true, false),
  ('f92c5fa4-bed4-4d0f-8e72-0f22411f6a4a', 'Was bedeutet "für immer" für dich wirklich?', 'وش تعني لك كلمة "للأبد" فعلياً؟', 'What does "forever" actually mean to you?', 'standard', 'couple_deep', 2, false, true, false),
  ('49b7b0b5-e7e5-484a-9b7f-fef95055d47e', 'Was ist das eine, das ich niemals vergessen darf, wie sehr du mich liebst?', 'وش الشي الوحيد اللي تبي ما أنساه أبد عن قد وش تحبني؟', 'What''s the one thing you need me to never forget about how much you love me?', 'standard', 'couple_deep', 2, false, true, false)
on conflict (id) do nothing;

-- Sanity check after running — expect +15 per sub_level (original ~13/12
-- from couple_sublevels.sql, plus these 15):
--   select category, sub_level, count(*) from public.questions
--   where category like 'couple_%' group by 1, 2 order by 1, 2;
