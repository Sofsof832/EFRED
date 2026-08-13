-- impostor_pairs_fix2.sql — two small content corrections to "Der
-- Hochstapler"'s question pairs, following up on
-- supabase/sql/impostor_pairs_revision.sql. Matches pairs by their
-- question_a/question_b text rather than hardcoded UUIDs (per request),
-- so this file stays readable and doesn't depend on IDs from a prior
-- migration being copied correctly. Idempotent — both are plain UPDATEs,
-- safe to re-run; a second run just re-applies the same already-true
-- values.

-- 1) Deactivate "dinner for one / party for a hundred" — in practice
--    both variants tend to draw the same close friend/family name
--    regardless of party size, so the impostor is often genuinely
--    unidentifiable rather than merely hard to spot. Row kept
--    (is_active = false only), same "never delete content" posture as
--    every other pass over this table.
update public.question_pairs qp
set is_active = false
where exists (
  select 1 from public.questions qa
  where qa.id = qp.question_a_id
    and qa.text_de = 'Du gibst ein Dinner für eine einzige Person — wen lädst du ein?'
)
and exists (
  select 1 from public.questions qb
  where qb.id = qp.question_b_id
    and qb.text_de = 'Du gibst eine Party für hundert Leute — wen lädst du zuerst ein?'
);

-- 2) Re-rate "tomorrow morning / in 20 years" from medium to easy — a
--    stated life goal reads distinctly different from an everyday task
--    next to it, obvious within a few seconds rather than requiring a
--    close comparison across answers.
update public.question_pairs qp
set difficulty = 'easy'
where exists (
  select 1 from public.questions qa
  where qa.id = qp.question_a_id
    and qa.text_de = 'Was ist das Erste, was du morgen früh tun willst?'
)
and exists (
  select 1 from public.questions qb
  where qb.id = qp.question_b_id
    and qb.text_de = 'Was ist das Erste, was du in 20 Jahren erreicht haben willst?'
);
