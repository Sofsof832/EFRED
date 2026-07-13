-- Home screen ("Today") and Party rooms both need a genuinely random
-- question instead of the previous deterministic picks:
--   - Home used questions.getDaily() (is_daily=true AND daily_date=today).
--     With no row ever flagged that way in this project's data, that call
--     always returned null, and the screen silently fell back to the
--     hardcoded per-language prompt — every time, for everyone. That's
--     the actual root cause of "the app still shows hardcoded local
--     questions instead of loading from Supabase."
--   - Party's room-actions picked `order by play_count asc limit 1` —
--     deterministic (always the least-played question), not random, and
--     didn't apply the category='debate' OR tier='standard' filter.
--
-- `order by random()` isn't expressible through postgrest-js's .order()
-- (it only accepts column names, not SQL expressions), so this needs a
-- real RPC to do the ordering server-side.
--
-- Run this in the Supabase dashboard's SQL editor.

create or replace function get_random_question(exclude_ids uuid[] default '{}')
returns setof public.questions
language sql
security definer
as $$
  select *
  from public.questions
  where is_active = true
    and (category = 'debate' or tier = 'standard')
    and not (id = any(exclude_ids))
  order by random()
  limit 1;
$$;

-- Party rooms need to track which questions already came up this game so
-- get_random_question can exclude them across rounds — mirrors the
-- client-side `usedIds` array the Home screen now keeps per session.
alter table public.rooms
  add column if not exists used_question_ids uuid[] not null default '{}';
