-- question_types_v2_enum.sql — adds 2 new question_type enum values:
-- 'judgment' (everyday moral edge cases, strongest debate generator) and
-- 'perspective' (perspective-taking, inhabit someone else's view).
--
-- RUN ORDER: this file MUST be run ALONE, and MUST complete (commit)
-- before supabase/sql/question_types_v2_content.sql runs. Postgres cannot
-- use a freshly added enum label inside the same transaction that added
-- it — a single pasted script (e.g. in the Supabase SQL editor, which
-- wraps a paste in one implicit transaction) that both ALTERs the type
-- and INSERTs rows using the new value in the same go will fail. This is
-- the same reason couple_mode_enum.sql / guessme_mode_enum.sql /
-- impostor_mode_enum.sql / whosaidit_mode_enum.sql are each their own
-- file for the separate game_mode enum.

alter type public.question_type add value if not exists 'judgment';
alter type public.question_type add value if not exists 'perspective';
