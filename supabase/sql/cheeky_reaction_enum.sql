-- cheeky_reaction_enum.sql — STEP 2 of the 😈 rollout (see
-- cheeky_reaction_precheck.sql for the full run order).
--
-- Adds the fifth companion style. Run this ON ITS OWN in the Supabase SQL
-- editor and let it finish before cheeky_reaction.sql: Postgres only lets a
-- new enum value be used once the transaction that added it has committed,
-- and the editor runs a multi-statement paste as one transaction (same
-- reason couple_mode_enum.sql / impostor_mode_enum.sql are separate files).
--
-- Additive and harmless on its own: nothing writes 'cheeky' until
-- cheeky_reaction.sql maps 😈 to it. Idempotent.
--
-- No rollback counterpart: Postgres cannot drop a single enum value, and an
-- unused value does nothing. cheeky_reaction_rollback.sql undoes everything
-- that USES it.

alter type public.answer_style add value if not exists 'cheeky';

-- Verification (expect: funny, honest, brave, empathy, cheeky):
select array_agg(e.enumlabel::text order by e.enumsortorder) as answer_style_values
from pg_enum e
join pg_type t on t.oid = e.enumtypid
join pg_namespace n on n.oid = t.typnamespace
where n.nspname = 'public' and t.typname = 'answer_style';
