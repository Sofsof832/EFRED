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
