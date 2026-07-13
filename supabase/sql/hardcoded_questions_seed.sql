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
