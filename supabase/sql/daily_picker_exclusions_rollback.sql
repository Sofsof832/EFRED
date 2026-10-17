-- daily_picker_exclusions_rollback.sql — undoes daily_picker_exclusions.sql
-- (Block 2A). Restores _pick_daily_fallback_candidate(date, question_type[])
-- exactly as defined in new_questions_priority.sql section 2 (copied
-- verbatim, comments included). Run only if the exclusions must be reverted.
-- Idempotent.

create or replace function public._pick_daily_fallback_candidate(
  p_today date,
  p_allowed_types public.question_type[] default null
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_result uuid;
begin
  -- Tier 0: brand-new content (is_new = true) + slot's group + fresh.
  select q.id into v_result
  from public.questions q
  where q.is_new = true
    and q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 1: group-compliant + fresh.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 2: group-compliant, ignore the 30-day window.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 3: total fallback, ignoring the group entirely — never leave a
  -- slot empty.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
  order by random()
  limit 1;

  return v_result;
end;
$$;

revoke all on function public._pick_daily_fallback_candidate(date, public.question_type[]) from public;
