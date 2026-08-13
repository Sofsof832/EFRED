-- impostor_pairs_revision.sql — content fix for "Der Hochstapler"'s
-- original 20 question pairs (supabase/sql/impostor_pairs.sql). Run after
-- that file (and after impostor_mode_enum.sql/impostor_mode.sql, same as
-- always). Idempotent — every statement below is either a plain UPDATE
-- (naturally safe to re-run) or an INSERT with `on conflict (id) do
-- nothing` (same convention as every other content seed file here).
--
-- WHAT WAS WRONG, structurally (not content-quality — the two failure
-- modes are mechanical, not editorial):
--   1. "Opposite" pairs (A is the positive/negative inverse of B — e.g.
--      "your perfect day" vs "your worst nightmare day"): the impostor's
--      answer is spottable by emotional register alone. No reasoning
--      required, no comparing answers against each other — a reader just
--      notices the one downbeat answer in a sea of upbeat ones (or vice
--      versa) within seconds. That's not deduction, so it breaks the
--      game's actual mechanic.
--   2. "Category mismatch" pairs (A asks for one kind of thing, B asks
--      for a structurally different kind — e.g. a country vs a
--      restaurant, a historical figure vs a modern celebrity considered
--      as different "kinds" of answer): the odd answer is a different
--      TYPE of object, not a different point on the same scale. Same
--      "spotted, not deduced" problem as #1, via a different route.
--   3. Working pairs (i.e. every pair NOT touched by step 1 below) share
--      one property: both variants ask for the same SHAPE of answer,
--      differing only in scale, timeframe, stakes, audience, or
--      intensity — "a million euros / 100 euros" are both an amount
--      spent; "your 10-year-old self / your 80-year-old self" are both a
--      piece of advice. Finding the outlier requires actually comparing
--      answers, which is the game.
--
-- 1) DEACTIVATE the 9 broken pairs (is_active = false, kept as rows for
--    reference/audit — never delete content, same posture as every other
--    is_active flag in this schema). Their difficulty is also corrected
--    below (all were mis-rated as medium/hard when the actual problem is
--    that they're trivially easy to spot — "no deduction involved" IS
--    what "easy" means under the 3-tier definition), so the reference
--    rows stay honest even though is_active=false means this no longer
--    affects gameplay.
--
-- 2) 9 NEW pairs, replacing them 1-for-1, each shifted along exactly one
--    axis (scale / timeframe / stakes / audience / intensity), never by
--    valence or category — same content rules as impostor_pairs.sql's
--    header: text_ar in natural spoken Gulf dialect matching the existing
--    bank's register.
--
-- 3) RE-RATED difficulty on the 11 surviving original pairs, honestly
--    against the 3-tier definition (easy = spotted in a few seconds,
--    medium = requires comparing answers, hard = genuinely ambiguous),
--    not against how "clever" the shift sounds on paper. Two of the
--    eleven were wrong (see the per-pair comments below); their CONTENT
--    is untouched, only the difficulty column changes. The other nine
--    keep their original rating — reviewed, found correct, left alone
--    rather than touched for the sake of touching them.

-- ============================================================
-- 1) DEACTIVATE the 9 structurally broken pairs.
-- ============================================================

-- Category mismatch (a place vs a specific venue — different kinds of
-- answer, not different points on one scale).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = 'a9076eda-a580-4045-9c28-c6ac295c952e'; -- Traumreiseziel / Restaurant der Welt

-- Category mismatch (a creature vs an animal — a mythical "kind of
-- being" is not the same category as a real species).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = '022c4b0e-f821-40ee-83a9-854fa93476cb'; -- Mythisches Wesen / Tier

-- Category mismatch (a historical figure vs a living celebrity — the
-- "kind" of dinner guest differs, not just the era).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = '3a24066a-6f6b-4c92-ba3e-af30e1552ea0'; -- Historische Person / Star von heute

-- Category mismatch (an era to live in vs a country to live in — a time
-- and a place are different kinds of answer).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = '8c17798d-a128-4560-9841-4f3361156c53'; -- Epoche der Geschichte / Land der Welt

-- Category mismatch (a talent/ability vs a language — a skill category
-- vs a specific, nameable language).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = '82a498f8-efe9-4a54-ac94-2dd7e0978d7f'; -- Talent / Sprache

-- Opposite (proud decision vs regretted decision — pure valence, spotted
-- by tone alone).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = '41e46be3-52bc-4267-a619-cd41a9af7b93'; -- Entscheidung bereust / Entscheidung stolz

-- Opposite (perfect day vs nightmare day — pure valence).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = '0e29ea2f-3c71-495c-8d4e-218ec9ac63fb'; -- Perfekter Tag / Albtraum-Tag

-- Opposite (a job you'd do for free vs one you'd never do — pure
-- valence, "would/would never" is an inverted framing, not a scale).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = 'f2f0969c-3d91-427e-892f-cc76c306cce4'; -- Job ohne Bezahlung / Job niemals

-- Opposite (an invention to undo vs one that's missing — "remove" vs
-- "add" is an inverted framing, not a scale).
update public.question_pairs set is_active = false, difficulty = 'easy'
where id = 'ef2409e2-e898-4845-b653-46f42a614196'; -- Erfindung rückgängig / Erfindung die fehlt

-- ============================================================
-- 2) NEW question rows for the 9 replacement pairs — same shape as
--    impostor_pairs.sql: tier='standard', category='impostor' (kept OUT
--    of the daily rotation and the ordinary random-question pool by the
--    'impostor%' exclusion already added to get_random_question/
--    _pick_daily_fallback_candidate in impostor_mode.sql — nothing to
--    redo there, that exclusion is category-value-based and already
--    covers every row tagged 'impostor', these included).
-- ============================================================
insert into public.questions (id, text_de, text_ar, text_en, tier, category, is_daily, is_active, ai_generated)
values

-- N1 — scale: a week off work / a year off work
('1f7f19ed-950f-432d-ba9d-e82077111f4d', 'Was würdest du mit einer Woche frei von der Arbeit machen?', 'شنو تسوي لو عندك أسبوع إجازة من الشغل؟', 'What would you do with a week off work?', 'standard', 'impostor', false, true, false),
('6dfb0737-881c-4c8d-b05f-c781ad93c71e', 'Was würdest du mit einem Jahr frei von der Arbeit machen?', 'شنو تسوي لو عندك سنة كاملة إجازة من الشغل؟', 'What would you do with a year off work?', 'standard', 'impostor', false, true, false),

-- N2 — scale: dinner for one / party for a hundred
('567b6b14-4dd2-4426-9af9-4ebb0ab3fde6', 'Du gibst ein Dinner für eine einzige Person — wen lädst du ein?', 'تسوي عشا لشخص واحد بس — منو تعزم؟', 'You''re hosting a dinner for just one person — who do you invite?', 'standard', 'impostor', false, true, false),
('761e3083-34df-430e-80da-0878a3752234', 'Du gibst eine Party für hundert Leute — wen lädst du zuerst ein?', 'تسوي حفلة لمية شخص — منو أول واحد تعزمه؟', 'You''re hosting a party for a hundred people — who do you invite first?', 'standard', 'impostor', false, true, false),

-- N3 — timeframe: last month / ten years ago
('1d3a19cf-2d5a-45cd-9be0-3b61010e3ef6', 'Was hast du letzten Monat gekauft, das du nicht gebraucht hast?', 'شنو اشتريته الشهر اللي فات وما كنت محتاجه؟', 'What did you buy last month that you didn''t need?', 'standard', 'impostor', false, true, false),
('cd852621-9289-448d-a4e8-aa16a217ebf4', 'Was hast du vor zehn Jahren gekauft, das du nicht gebraucht hast?', 'شنو اشتريته من عشر سنين وما كنت محتاجه؟', 'What did you buy ten years ago that you didn''t need?', 'standard', 'impostor', false, true, false),

-- N4 — timeframe: tomorrow morning / in 20 years
('5b27c8c4-e585-4f8c-986d-904876d62a68', 'Was ist das Erste, was du morgen früh tun willst?', 'شنو أول شي تبي تسويه باكر الصبح؟', 'What''s the first thing you want to do tomorrow morning?', 'standard', 'impostor', false, true, false),
('7675acc0-21db-44b2-99b6-d9af5ea0b9c4', 'Was ist das Erste, was du in 20 Jahren erreicht haben willst?', 'شنو أول شي تبي تكون سويته بعد ٢٠ سنة؟', 'What''s the first thing you want to have achieved in 20 years?', 'standard', 'impostor', false, true, false),

-- N5 — stakes: would embarrass you / would get you fired
('87fd2277-e409-403d-bf7b-d16cbf792430', 'Was würdest du tun, das dich vor Freunden blamieren würde?', 'شنو تسوي حتى لو يحرجك قدام أصحابك؟', 'What would you do even if it would embarrass you in front of friends?', 'standard', 'impostor', false, true, false),
('ac0d94ee-3887-45eb-9dce-4505f615447a', 'Was würdest du tun, das dich sofort deinen Job kosten würde?', 'شنو تسوي حتى لو يطيرك من شغلك على طول؟', 'What would you do even if it would get you fired on the spot?', 'standard', 'impostor', false, true, false),

-- N6 — stakes: a harmless lie / a relationship-ending lie
('4fd27f6a-fafa-4060-8654-091612805e25', 'Was ist eine harmlose Lüge, die du mal erzählt hast?', 'شنو كذبة بسيطة قلتها بحياتك؟', 'What''s a harmless lie you''ve told?', 'standard', 'impostor', false, true, false),
('0a57479e-66f2-4539-989e-33947ba77565', 'Was ist eine Lüge, die eine Beziehung beenden könnte, wenn sie rauskäme?', 'شنو كذبة لو انكشفت ممكن تخرب علاقة؟', 'What''s a lie that could end a relationship if it came out?', 'standard', 'impostor', false, true, false),

-- N7 — audience: a stranger on a train / your mother
('82ec73bc-4dd2-4acb-9c0e-f0de47a59c98', 'Was würdest du einem völlig Fremden im Zug erzählen, was du niemandem sonst sagst?', 'شنو تحكي لغريب ما تعرفه بالقطار وما تحكيه لحد ثاني؟', 'What would you tell a total stranger on a train that you''d never tell anyone else?', 'standard', 'impostor', false, true, false),
('a2214bab-4287-41f2-8654-7c688c162258', 'Was würdest du deiner Mutter erzählen, was du niemandem sonst sagst?', 'شنو تحكي لأمك وما تحكيه لحد ثاني؟', 'What would you tell your mother that you''d never tell anyone else?', 'standard', 'impostor', false, true, false),

-- N8 — scale: a small favor / a huge favor
('1d66dd15-eeeb-40ff-bd23-75794339a227', 'Um welchen kleinen Gefallen würdest du einen Freund bitten?', 'شنو معروف صغير ممكن تطلبه من صديقك؟', 'What small favor would you ask a friend for?', 'standard', 'impostor', false, true, false),
('4e839f73-6a67-43cf-ae01-7ddb1a957267', 'Um welchen riesigen Gefallen würdest du einen Freund bitten?', 'شنو معروف كبير جدًا ممكن تطلبه من صديقك؟', 'What huge favor would you ask a friend for?', 'standard', 'impostor', false, true, false),

-- N9 — intensity: mildly annoying / genuinely enraging
('46ed63c0-921b-4726-b1f0-4e24ccffa3f5', 'Welche Angewohnheit anderer Leute nervt dich ein kleines bisschen?', 'شنو عادة عند الناس تضايقك شوي بس مو وايد؟', 'What habit of other people annoys you just a little?', 'standard', 'impostor', false, true, false),
('49aee7e4-763e-4dfd-bf86-c0e427cf983d', 'Welche Angewohnheit anderer Leute macht dich richtig wütend?', 'شنو عادة عند الناس تجنّنك بصراحة؟', 'What habit of other people genuinely makes you furious?', 'standard', 'impostor', false, true, false)

on conflict (id) do nothing;

-- ============================================================
-- 3) NEW question_pairs rows linking the 9 replacements. Difficulty
--    rated honestly per-pair (comments explain the call — several are
--    "medium" specifically because whether the outlier stands out
--    depends on how much detail a given answer includes, i.e. it
--    genuinely requires comparing answers, not just reading one).
-- ============================================================
insert into public.question_pairs (id, question_a_id, question_b_id, category, difficulty, is_active)
values
-- Scale — the year-off answer skews toward bigger stated plans, but a
-- vague answer on either side ("just relax") can still blend in.
('6b4fe031-2012-427b-8d61-0b30ac261734', '1f7f19ed-950f-432d-ba9d-e82077111f4d', '6dfb0737-881c-4c8d-b05f-c781ad93c71e', 'debate', 'medium', true),
-- Scale — "who would you invite" tends to converge on the same close
-- people regardless of party size; genuinely hard to tell apart.
('0b2a9061-f5e3-4ed2-9d4e-495a852f6601', '567b6b14-4dd2-4426-9af9-4ebb0ab3fde6', '761e3083-34df-430e-80da-0878a3752234', 'funny', 'hard', true),
-- Timeframe — a ten-year-old purchase tends to read vaguer/less specific
-- than a recent one, but only once you compare the level of detail.
('070fea1e-1a8d-46fa-899c-730624391e65', '1d3a19cf-2d5a-45cd-9be0-3b61010e3ef6', 'cd852621-9289-448d-a4e8-aa16a217ebf4', 'funny', 'medium', true),
-- Timeframe — near-term goals read mundane, 20-year goals read
-- ambitious; a noticeable gap, but still requires reading each answer.
('b530ddda-0b82-484b-b75e-c08455aac684', '5b27c8c4-e585-4f8c-986d-904876d62a68', '7675acc0-21db-44b2-99b6-d9af5ea0b9c4', 'philosophy', 'medium', true),
-- Stakes — severity of the named action should differ once compared,
-- but a mild answer on either side won't obviously reveal which prompt.
('65cc2f56-6128-4a40-be2e-99cc08eacce6', '87fd2277-e409-403d-bf7b-d16cbf792430', 'ac0d94ee-3887-45eb-9dce-4505f615447a', 'debate', 'medium', true),
-- Stakes — same reasoning: severity of the lie is a comparison signal,
-- not an instant tell.
('25d083b7-dfc3-4c16-be1e-ff9ff79fe165', '4fd27f6a-fafa-4060-8654-091612805e25', '0a57479e-66f2-4539-989e-33947ba77565', 'love', 'medium', true),
-- Audience — the actual secret can plausibly be identical either way;
-- genuinely ambiguous.
('3b1d6c3d-d054-4bd6-82e4-da1436136f61', '82ec73bc-4dd2-4acb-9c0e-f0de47a59c98', 'a2214bab-4287-41f2-8654-7c688c162258', 'philosophy', 'hard', true),
-- Scale — favor requests are concrete ("borrow a pen" vs "co-sign my
-- mortgage"); the size gap is usually obvious within seconds.
('de38fa4a-a313-4063-a95f-884e1336e5dd', '1d66dd15-eeeb-40ff-bd23-75794339a227', '4e839f73-6a67-43cf-ae01-7ddb1a957267', 'love', 'easy', true),
-- Intensity — the named habit itself can be identical regardless of how
-- intensely it's framed; genuinely ambiguous.
('942c14eb-ba1c-4426-b153-ec0364f3395d', '46ed63c0-921b-4726-b1f0-4e24ccffa3f5', '49aee7e4-763e-4dfd-bf86-c0e427cf983d', 'funny', 'hard', true)

on conflict (id) do nothing;

-- ============================================================
-- 4) RE-RATE the 11 surviving original pairs. Content untouched — only
--    difficulty. Nine of these keep their original rating (reviewed,
--    correct); two change (noted below). Every pair gets an explicit
--    UPDATE regardless, so this section is self-documenting and safe to
--    re-run even if a future edit drifts one of these again.
-- ============================================================

-- Unchanged (easy) — the 1,000,000:100 gap in stated plans is usually
-- obvious within seconds ("quit my job and travel" vs "new shoes").
update public.question_pairs set difficulty = 'easy'
where id = '8e6c9a1d-8c75-4898-baad-2332800b1289'; -- Million Euro / 100 Euro

-- Unchanged (medium) — survival-framed vs leisure-framed items often
-- still overlap (sunscreen, a book); requires comparing the full set.
update public.question_pairs set difficulty = 'medium'
where id = '47df91d5-3fa9-4e52-8aff-2b7650a1e22f'; -- Einsame Insel / Urlaub

-- Unchanged (medium) — advice to a child vs to an elder-self can land on
-- similarly generic sentiments; the tonal shift only shows up on
-- comparison.
update public.question_pairs set difficulty = 'medium'
where id = 'a889381c-163f-42d8-9b86-d2309b228dd1'; -- 10-jähriges Ich / 80-jähriges Ich

-- Unchanged (easy) — an ability-phrased answer ("fly") vs an
-- object-phrased one ("an invisibility cloak") usually reads differently
-- at a glance.
update public.question_pairs set difficulty = 'easy'
where id = '4dbe76ef-482b-49a2-9313-022680666b94'; -- Superkraft / Magisches Objekt

-- Unchanged (medium) — spotting the one futuristic year among a cluster
-- of historical ones requires reading the whole set.
update public.question_pairs set difficulty = 'medium'
where id = '52f34564-81f8-43d7-90d4-5a8bd2db97a0'; -- Zeitreise Vergangenheit / Zukunft

-- Unchanged (hard) — an everyday fear and a childhood-rooted fear are
-- often the literal same fear (spiders, heights); genuinely ambiguous.
update public.question_pairs set difficulty = 'hard'
where id = '424b7596-237a-4c25-927b-6970aa466298'; -- Angst im Alltag / Angst seit Kindheit

-- CHANGED easy -> medium: the sport named can be identical either way
-- (someone could master OR want to watch the same sport); the "master"
-- vs "watch" distinction only shows up if the answer's phrasing actually
-- states it, so this requires reading, not a glance.
update public.question_pairs set difficulty = 'medium'
where id = '29df9c9c-2faa-4ee0-b8a6-93ac05119519'; -- Sport beherrschen / Sport live sehen

-- CHANGED medium -> hard: a "last meal" and a "childhood favorite meal"
-- both converge on comfort food for most people; genuinely ambiguous.
update public.question_pairs set difficulty = 'hard'
where id = '819e5686-673f-47dc-9de8-6310ddbcbc41'; -- Last-Meal / Lieblingsessen als Kind

-- Unchanged (medium) — proposal-specific language ("ring", "kneel")
-- often gives it away, but only if the answer is that explicit; requires
-- reading.
update public.question_pairs set difficulty = 'medium'
where id = '9f6aeeef-b228-46f2-9da8-7744360bbabc'; -- Erstes Date / Heiratsantrag

-- Unchanged (hard) — an embarrassing story and a funny story overlap
-- heavily in practice (most embarrassing stories ARE the funny ones).
update public.question_pairs set difficulty = 'hard'
where id = 'a828c881-fb85-40c7-a6b0-aaa216849fdb'; -- Peinlichste Geschichte / Lustigste Geschichte

-- Unchanged (hard) — many answers name only the cause ("climate
-- change") without describing protesting vs quitting, so the actual
-- shift often never surfaces in the text at all.
update public.question_pairs set difficulty = 'hard'
where id = '55f3510f-fbc7-4917-97ad-2de473018ca4'; -- Protestieren / Job kündigen
