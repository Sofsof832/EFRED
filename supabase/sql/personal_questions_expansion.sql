-- personal_questions_expansion.sql — 15 more 'confession' + 15 more
-- 'memory' rows (30 total), tier 'standard', category 'general' — same
-- pool as question_types_content.sql's original 12+12 for these two
-- types. Slot 3 (Persönlich, see daily_slot_groups.sql) draws only from
-- confession+memory and had just 24 rows total between them, which was
-- thin enough to repeat within a single month; this brings the combined
-- pool to 54.
--
-- RUN ORDER: after question_types.sql (adds the question_type column/enum
-- this file writes into). No dependency on question_types_v2_enum.sql —
-- 'confession'/'memory' are original enum values, not ones added there.
-- Idempotent (explicit fixed ids + `on conflict (id) do nothing`, same
-- convention as question_types_content.sql).
--
-- Content rules followed, same as question_types_content.sql: answerable
-- in 1-3 sentences, no specialised knowledge required, no politics/
-- religion/sexual content, culturally neutral enough for both a German
-- and a Gulf-Arabic context. Chosen to be thematically distinct from the
-- existing 12+12 (no repeats of childhood secrets/lies-to-parents/
-- first-memory/proudest-moment angles already covered there). text_ar is
-- natural spoken Gulf dialect (وش/شنو/ليش/وين/شلون/متى — same casual,
-- second-person, contraction-heavy register as the existing bank),
-- WITHOUT the "افرض مثلا" lead-in.

insert into public.questions (id, text_de, text_ar, text_en, tier, category, is_daily, is_active, ai_generated, question_type)
values

-- ── CONFESSION — 15 more, something never told ─────────────────
('513aadb4-e4e7-4a50-aafb-67f630debfe0', 'Was hast du mal vorgetäuscht zu mögen, nur um dazuzugehören?', 'وش الشي اللي تظاهرت إنك تحبه بس عشان تكون مثل الجماعة؟', 'What have you pretended to like just to fit in?', 'standard', 'general', false, true, false, 'confession'),
('48512fde-fcdd-4aef-b626-ccc6be8416d3', 'Um wen in deinem Umfeld hast du schon mal richtig beneidet, ohne es ihm zu sagen?', 'مين من ناسك حسدته بصراحة على حياته وما قلت له؟', 'Who in your life have you genuinely envied without ever telling them?', 'standard', 'general', false, true, false, 'confession'),
('61791e8c-8143-402d-9241-627fce4dd7a7', 'Was hast du mal kaputt gemacht oder verloren und nie zugegeben?', 'وش شي كسرته أو ضيّعته وما اعترفت فيه لحد الحين؟', 'What have you broken or lost and never admitted to?', 'standard', 'general', false, true, false, 'confession'),
('15b8f157-2fdc-4ad1-8253-e64fb2efa02b', 'Welches Versprechen hast du gebrochen, ohne dass die Person es je erfahren hat?', 'وش وعد كسرته وذاك الشخص لين الحين ما يدري؟', 'What promise have you broken that the other person never found out about?', 'standard', 'general', false, true, false, 'confession'),
('c32ff85c-0dbc-4f4e-b132-1735dac4d030', 'Was hast du über jemanden gesagt, das du ihm nie ins Gesicht sagen würdest?', 'وش قلته عن أحد وما بتقدر تقوله له بوجهه أبد؟', 'What have you said about someone that you''d never say to their face?', 'standard', 'general', false, true, false, 'confession'),
('e1281443-664f-48bf-9600-8d44f06ef453', 'Wann hast du zuletzt vorgetäuscht, beschäftigt zu sein, nur um jemandem aus dem Weg zu gehen?', 'متى آخر مرة تظاهرت إنك مشغول بس عشان تتجنب أحد؟', 'When did you last pretend to be busy just to avoid someone?', 'standard', 'general', false, true, false, 'confession'),
('d36f06d8-510d-4f3a-859d-9e9ab0ccb878', 'Wem gegenüber trägst du immer noch heimlich einen Groll, obwohl nach außen alles normal aussieht?', 'مين لسا حاقد عليه بالسر حتى لو من برا كل شي يبان طبيعي؟', 'Who are you still secretly holding a grudge against, even though it looks fine on the surface?', 'standard', 'general', false, true, false, 'confession'),
('a173c55b-fc98-4102-b753-4c47def36b31', 'Hast du schon mal die Idee eines anderen als deine eigene ausgegeben?', 'سويت مرة إنك تاخذ فكرة حد ثاني وتقدمها كإنها فكرتك؟', 'Have you ever passed off someone else''s idea as your own?', 'standard', 'general', false, true, false, 'confession'),
('0bf1f4e0-cce6-4004-bbce-bd133aa7a2cc', 'In wen warst du mal verknallt, ohne dass die Person es je erfahren hat?', 'مين أعجبك مرة وذاك الشخص ما درى فيه أبد؟', 'Who have you had a crush on that the person never found out about?', 'standard', 'general', false, true, false, 'confession'),
('539e25d5-38b2-4262-bf46-5066b49dba4d', 'Was hast du gekauft und sofort bereut, es aber nie zugegeben?', 'وش شي اشتريته وندمت عليه على طول بس ما اعترفت فيه؟', 'What have you bought and instantly regretted, but never admitted it?', 'standard', 'general', false, true, false, 'confession'),
('20ee5660-7cc1-4a86-a786-faeb6bf8b974', 'Hast du dich schon mal besser dargestellt, als du wirklich bist, um einen guten Eindruck zu machen?', 'سويت مرة إنك تبين نفسك أحسن مما انت فعلاً عشان تعطي انطباع زين؟', 'Have you ever made yourself sound better than you really are to impress someone?', 'standard', 'general', false, true, false, 'confession'),
('6889c5e6-7b7b-4bc1-a497-0b411737f6a6', 'Was tust du manchmal, das dir peinlich wäre, wenn deine Eltern es sehen würden?', 'وش شي تسويه أحيانًا وبتستحي لو أهلك شافوه؟', 'What''s something you do sometimes that you''d be embarrassed for your parents to see?', 'standard', 'general', false, true, false, 'confession'),
('5cf01ddd-959a-4f5b-8213-3cda034a3912', 'Hast du dir schon mal das Verdienst für etwas zugeschrieben, das eigentlich jemand anderes gemacht hat?', 'أخذت مرة الفضل بشي سواه حد ثاني؟', 'Have you ever taken credit for something someone else actually did?', 'standard', 'general', false, true, false, 'confession'),
('8f9f36f8-8ae9-439d-90dc-82540dbeaa45', 'Welche Unsicherheit über dein Aussehen hast du noch nie jemandem erzählt?', 'وش شي عن شكلك يخليك غير مرتاح وما حكيت عنه لحد؟', 'What insecurity about your appearance have you never told anyone about?', 'standard', 'general', false, true, false, 'confession'),
('60f1e918-8e5e-42b3-bb1a-86b047194170', 'Welche Regel deiner Eltern hast du als Kind heimlich ständig gebrochen?', 'وش قاعدة حطها أهلك وانت صغير وكنت تكسرها بالسر دايم؟', 'What rule your parents set did you secretly break all the time as a kid?', 'standard', 'general', false, true, false, 'confession'),

-- ── MEMORY — 15 more, a specific remembered moment ──────────────
('2290ea19-a7f7-47e5-9742-db3965fab273', 'Wann hattest du zuletzt richtig Angst?', 'متى آخر مرة خفت فيها بصراحة وايد؟', 'When were you last genuinely scared?', 'standard', 'general', false, true, false, 'memory'),
('8f2facd7-c600-410c-a989-f0cfd0792197', 'Welchen Ort vermisst du am meisten?', 'وش المكان اللي تشتاق له أكثر شي؟', 'Which place do you miss the most?', 'standard', 'general', false, true, false, 'memory'),
('4aafe498-8595-4b32-98fe-353ce67d0056', 'Was ist das schönste Kompliment, das du je bekommen hast?', 'وش أحلى مجاملة وصلتك بحياتك؟', 'What''s the best compliment you''ve ever received?', 'standard', 'general', false, true, false, 'memory'),
('18419609-19ca-4b19-9a0b-b8f04668085b', 'Wann hast du dich zuletzt wie ein Außenseiter gefühlt?', 'متى آخر مرة حسيت إنك غريب بين الناس؟', 'When did you last feel like an outsider?', 'standard', 'general', false, true, false, 'memory'),
('b32edf19-c7a0-4e29-8cc1-cb36fc46cf1a', 'An welchen Abschied denkst du am häufigsten zurück?', 'وش وداع تفكر فيه أكثر شي إلى الحين؟', 'Which goodbye do you find yourself thinking back to the most?', 'standard', 'general', false, true, false, 'memory'),
('a89cf464-c3a4-4fef-9e32-346bebebf9ed', 'Wann hast du zum ersten Mal gemerkt, dass du erwachsen geworden bist?', 'متى أول مرة حسيت إنك كبرت فعلاً؟', 'When did you first realize you''d actually grown up?', 'standard', 'general', false, true, false, 'memory'),
('da06618f-19ae-448c-9f9f-ceacc220f9a9', 'Was ist die beste Erinnerung von einer Reise, die du je gemacht hast?', 'وش أحلى ذكرى من سفرة سويتها بحياتك؟', 'What''s the best memory from a trip you''ve ever taken?', 'standard', 'general', false, true, false, 'memory'),
('f001f4a6-21ed-419e-b8df-5a4cf6e33484', 'Wann hast du dich einem Familienmitglied am nächsten gefühlt?', 'متى حسيت إنك أقرب ما تكون لفرد من عائلتك؟', 'When did you feel closest to a family member?', 'standard', 'general', false, true, false, 'memory'),
('1c417a99-c1bb-475f-9a9e-f34cb8406677', 'Wann hast du zuletzt vor Freude geweint?', 'متى آخر مرة بكيت من الفرح؟', 'When did you last cry tears of joy?', 'standard', 'general', false, true, false, 'memory'),
('4c924c7e-0f13-4f1c-bc3c-b0613ba6106e', 'Wann hast du zuletzt einem Fremden geholfen, ohne dass er darum gebeten hat?', 'متى آخر مرة ساعدت شخص غريب من غير ما يطلب منك؟', 'When did you last help a stranger without being asked?', 'standard', 'general', false, true, false, 'memory'),
('3860313a-69e7-43f6-8974-a46fc95fe0bd', 'Was ist die schönste Überraschung, die du je erlebt hast?', 'وش أحلى مفاجأة صارت لك بحياتك؟', 'What''s the best surprise you''ve ever had?', 'standard', 'general', false, true, false, 'memory'),
('b5f313f9-e9cf-4039-a327-82aff3326568', 'Welche Erinnerung ist dir bis heute ein bisschen peinlich, wenn du daran denkst?', 'وش ذكرى إلى الحين تستحي منها شوي لما تتذكرها؟', 'Which memory still makes you cringe a little when you think about it?', 'standard', 'general', false, true, false, 'memory'),
('c160d9f6-5c97-4cfc-a9c3-83da58bc13b8', 'Wann hast du dich zuletzt richtig im Frieden mit dir selbst gefühlt?', 'متى آخر مرة حسيت إنك مرتاح تمامًا مع نفسك؟', 'When did you last feel truly at peace with yourself?', 'standard', 'general', false, true, false, 'memory'),
('11a071a3-017c-4eab-bcd1-6260933f324e', 'Wann hast du zum ersten Mal wirklich für dich selbst eingestanden?', 'متى أول مرة وقفت فيها لنفسك بصراحة؟', 'When was the first time you truly stood up for yourself?', 'standard', 'general', false, true, false, 'memory'),
('fc93e7e5-5641-4b49-a029-040a21bdcc6d', 'Welche Erinnerung an ein Fest oder einen Feiertag ist dir am wichtigsten?', 'وش ذكرى من عيد أو مناسبة تعتبرها أهم ذكرى عندك؟', 'Which memory from a celebration or holiday means the most to you?', 'standard', 'general', false, true, false, 'memory')

on conflict (id) do nothing;
