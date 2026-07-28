-- Couple mode: 4 levels -> 8 sub-levels (icebreaker/flirt/closer/deep,
-- each split into I/II), reusing the existing 100 couple_* questions
-- instead of writing 100 new ones.
--
-- 1) sub_level column — 1 or 2, only meaningful for couple_* categories
--    (null for every other question). Each category's 25 questions are
--    split by insertion order into two halves (~13 + ~12): the first half
--    (by created_at, id as a tiebreaker for equal timestamps within the
--    same bulk insert) becomes sub_level 1, the rest sub_level 2. Row
--    order carries no other meaning here — this is a arbitrary-but-stable
--    split, not a difficulty ramp within each category.
alter table public.questions add column if not exists sub_level int;

with ranked as (
  select
    id,
    row_number() over (partition by category order by created_at, id) as rn,
    count(*) over (partition by category) as cnt
  from public.questions
  where category like 'couple_%'
)
update public.questions q
set sub_level = case when r.rn <= ceil(r.cnt / 2.0) then 1 else 2 end
from ranked r
where r.id = q.id;

-- 2) get_random_question gets an optional p_sub_level filter. This adds a
-- parameter to the existing 2-arg (exclude_ids, p_category) signature —
-- `create or replace` only replaces an EXACT signature match, so without
-- explicitly dropping the old 2-arg version first, Postgres would keep
-- BOTH overloads live and PostgREST would reject any 2-arg call with the
-- same "Could not choose the best candidate function" ambiguity error
-- fixed once already in get_random_question_overload_fix.sql. Drop before
-- create, same lesson applied this time.
drop function if exists public.get_random_question(uuid[], text);

create or replace function get_random_question(exclude_ids uuid[] default '{}', p_category text default null, p_sub_level int default null)
returns setof public.questions
language sql
security definer
as $$
  select *
  from public.questions
  where is_active = true
    and (
      (p_category is not null and category = p_category)
      or (
        p_category is null
        and (category = 'debate' or tier = 'standard')
        and (category is null or category not like 'couple_%')
      )
    )
    and (p_sub_level is null or sub_level = p_sub_level)
    and not (id = any(exclude_ids))
  order by random()
  limit 1;
$$;

-- Sanity check after running — expect ~13/12 per category:
--   select category, sub_level, count(*) from public.questions
--   where category like 'couple_%' group by 1, 2 order by 1, 2;

-- Deployment: run this file, then redeploy supabase/functions/room-actions:
--   npx supabase functions deploy room-actions
