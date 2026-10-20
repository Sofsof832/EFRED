-- daily_five_rollback.sql — undoes daily_five.sql's behaviour.
-- One transaction. Idempotent (safe to run twice, or without daily_five.sql).
-- If ai_character.sql is in the database, run ai_character_rollback.sql
-- first (this file stops without changes otherwise).
--
-- 1. If the day has 5 cards: back to 3 — cards 1/2 leave today, 4 -> 1,
--    3 -> 2, 5 -> 3 (same mapping as admin_set_daily_slot_count(3)).
-- 2. The daily functions get their previous definitions back, verbatim:
--    ensure_daily_questions (daily_slot_groups.sql), _pick_daily_fallback_
--    candidate (daily_picker_exclusions.sql — Block 2A stays, also if it was
--    not live before daily_five.sql), admin_set_daily_slot (daily_fallback
--    .sql), admin_confirm_daily_questions (daily_confirm.sql),
--    log_daily_question_use (daily_fallback.sql).
-- 3. daily_five.sql's new functions and the answers.choice trigger are
--    dropped; the slot check goes back to 1-3.
--
-- KEPT on purpose (data, harmless without the functions): the new
-- questions columns and their checks, answers.choice, app_settings,
-- world_question_drafts, daily_question_log.daily_slot, and the two pure
-- helpers daily_lane_for_topic / is_valid_answer_options those checks use.
-- Approved current questions stay as questions; the restored picker may use
-- them like any other question (they keep their topic, only the lane logic
-- is gone).

begin;

-- 0. ai_character.sql builds on this file (get_app_config, daily_slot_count,
--    daily_lane_for_topic) — undo that one first.
do $$
begin
  if to_regprocedure('public.twin_mode()') is not null then
    raise exception 'daily_five_rollback: run ai_character_rollback.sql first — nothing changed';
  end if;
end;
$$;

-- 1. Back to 3 cards (only if slots 4/5 are in use).
do $$
declare
  v_ids uuid[];
  v_slots smallint[];
begin
  if not exists (select 1 from public.questions where is_daily and daily_slot in (4, 5)) then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('ensure_daily_questions'));
  update public.questions
  set is_daily = false, daily_date = null, daily_slot = null, source = null
  where is_daily = true and daily_slot in (1, 2);
  select array_agg(q.id order by q.daily_slot), array_agg(q.daily_slot order by q.daily_slot)
    into v_ids, v_slots
  from public.questions q where q.is_daily = true and q.daily_slot between 3 and 5;
  if v_ids is not null then
    update public.questions set daily_slot = null where id = any(v_ids);
    update public.questions q
    set daily_slot = case m.old_slot when 4 then 1 when 3 then 2 when 5 then 3 end
    from unnest(v_ids, v_slots) as m(id, old_slot)
    where q.id = m.id;
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.app_settings') is not null then
    update public.app_settings set value = '3'::jsonb, updated_at = now() where key = 'daily_slot_count';
  end if;
end;
$$;

-- 2. Previous definitions (verbatim copies).
create or replace function public.log_daily_question_use()
returns trigger language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.daily_date is not null and new.daily_date is distinct from old.daily_date then
    insert into public.daily_question_log (question_id, daily_date)
    values (new.id, new.daily_date)
    on conflict (question_id, daily_date) do nothing;
  end if;
  return new;
end;
$$;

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
  -- Every tier below repeats the same eligibility block. Lines marked
  -- "Block 2A" are the only additions; everything else is verbatim from
  -- new_questions_priority.sql.

  -- Tier 0: is_new, in type group, not daily in the last 30 days.
  select q.id into v_result
  from public.questions q
  where q.is_new = true
    and q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null                                         -- Block 2A
    and q.submitted_by_user_id is null                                     -- Block 2A
    and (q.category is null or q.category not in ('profile', 'community', 'debate')) -- Block 2A
    and q.tier <> 'adult'                                                  -- Block 2A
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

  -- Tier 1: in type group, not daily in the last 30 days.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null                                         -- Block 2A
    and q.submitted_by_user_id is null                                     -- Block 2A
    and (q.category is null or q.category not in ('profile', 'community', 'debate')) -- Block 2A
    and q.tier <> 'adult'                                                  -- Block 2A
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

  -- Tier 2: in type group, repeat block relaxed.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null                                         -- Block 2A
    and q.submitted_by_user_id is null                                     -- Block 2A
    and (q.category is null or q.category not in ('profile', 'community', 'debate')) -- Block 2A
    and q.tier <> 'adult'                                                  -- Block 2A
    and (p_allowed_types is null or q.question_type = any(p_allowed_types))
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 3: any type (last resort).
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (q.category is null or q.category not like 'impostor%')
    and q.profile_owner_id is null                                         -- Block 2A
    and q.submitted_by_user_id is null                                     -- Block 2A
    and (q.category is null or q.category not in ('profile', 'community', 'debate')) -- Block 2A
    and q.tier <> 'adult'                                                  -- Block 2A
  order by random()
  limit 1;

  return v_result;
end;
$$;

create or replace function public.ensure_daily_questions()
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := current_date;
  v_published_count int;
  v_slot smallint;
  v_occupant record;
  v_occupant_found boolean;
  v_candidate_id uuid;
  v_allowed_types public.question_type[];
begin
  select count(*) into v_published_count
  from public.questions
  where is_daily = true and daily_slot in (1, 2, 3) and daily_date = v_today;

  if v_published_count = 3 then
    return;
  end if;

  -- Serialize concurrent callers (e.g. two guests opening a fresh Home at
  -- once) so two callers can never both try to fill the same empty slot
  -- and collide on questions_one_per_daily_slot.
  perform pg_advisory_xact_lock(hashtext('ensure_daily_questions'));

  for v_slot in 1..3 loop
    select q.id, q.daily_date into v_occupant
    from public.questions q
    where q.is_daily = true and q.daily_slot = v_slot
    limit 1;
    v_occupant_found := found;

    -- Group rule: each slot draws only from its own fixed type group (see
    -- header above). The three groups are disjoint, so no cross-slot
    -- "must differ from the sibling" check is needed any more.
    v_allowed_types := case v_slot
      when 1 then array['hot_take', 'judgment', 'dilemma', 'persuade', 'prediction']::public.question_type[]
      when 2 then array['hypothetical', 'superlative', 'perspective']::public.question_type[]
      when 3 then array['confession', 'memory']::public.question_type[]
    end;

    if not v_occupant_found then
      v_candidate_id := public._pick_daily_fallback_candidate(v_today, v_allowed_types);
      if v_candidate_id is not null then
        update public.questions
        set is_daily = true, daily_slot = v_slot, daily_date = v_today, source = 'auto'
        where id = v_candidate_id;
      end if;

    elsif v_occupant.daily_date = v_today then
      continue;

    elsif v_occupant.daily_date is null then
      -- Admin-staged pick, not yet confirmed — published as-is. Never
      -- overridden by the group rule; admin picks always take priority.
      update public.questions set daily_date = v_today where id = v_occupant.id;

    else
      update public.questions
      set is_daily = false, daily_date = null, daily_slot = null, source = null
      where id = v_occupant.id;

      v_candidate_id := public._pick_daily_fallback_candidate(v_today, v_allowed_types);
      if v_candidate_id is not null then
        update public.questions
        set is_daily = true, daily_slot = v_slot, daily_date = v_today, source = 'auto'
        where id = v_candidate_id;
      end if;
    end if;
  end loop;
end;
$$;

create or replace function public.admin_set_daily_slot(p_slot smallint, question_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;
  if p_slot not in (1, 2, 3) then
    raise exception 'Invalid daily slot: %', p_slot;
  end if;

  update public.questions
  set is_daily = false,
      daily_date = null,
      daily_slot = null,
      source = null
  where is_daily = true and daily_slot = p_slot;

  update public.questions
  set is_daily = true,
      daily_date = null,
      daily_slot = p_slot,
      source = 'admin'
  where id = question_id;
end;
$$;

create or replace function public.admin_confirm_daily_questions()
returns date language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  filled_slots int;
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  select count(*) into filled_slots
  from public.questions
  where is_daily = true and daily_slot in (1, 2, 3);

  if filled_slots < 3 then
    raise exception 'All 3 daily slots must be picked before confirming (found %)', filled_slots;
  end if;

  update public.questions
  set daily_date = current_date
  where is_daily = true and daily_slot in (1, 2, 3);

  return current_date;
end;
$$;

revoke all on function public._pick_daily_fallback_candidate(date, public.question_type[]) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public._pick_daily_fallback_candidate(date, public.question_type[]) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public._pick_daily_fallback_candidate(date, public.question_type[]) from authenticated';
  end if;
end;
$$;
revoke all on function public.ensure_daily_questions() from public;
grant execute on function public.ensure_daily_questions() to anon, authenticated;
revoke all on function public.admin_set_daily_slot(smallint, uuid) from public;
grant execute on function public.admin_set_daily_slot(smallint, uuid) to authenticated;
revoke all on function public.admin_confirm_daily_questions() from public;
grant execute on function public.admin_confirm_daily_questions() to authenticated;

-- 3. New behaviour off.
drop trigger if exists enforce_answer_choice on public.answers;
drop function if exists public.enforce_answer_choice();
drop function if exists public.get_daily_choice_split(uuid, date);
drop function if exists public.admin_create_world_question(jsonb);
drop function if exists public.admin_review_world_draft(uuid, text, jsonb);
drop function if exists public.admin_count_world_drafts();
drop function if exists public.admin_list_world_drafts(text, integer);
drop function if exists public._world_category_for_topic(text);
drop function if exists public.admin_pick_daily_candidate(smallint);
drop function if exists public.admin_set_daily_slot_count(smallint);
drop function if exists public._daily_candidate_for_slot(date, smallint, smallint);
drop function if exists public._pick_daily_lane_candidate(date, smallint);
drop function if exists public.get_app_config();
drop function if exists public.daily_slot_count();

alter table public.questions drop constraint if exists questions_daily_slot_check;
alter table public.questions add constraint questions_daily_slot_check check (daily_slot is null or daily_slot in (1, 2, 3));

notify pgrst, 'reload schema';

commit;

-- Check table — every row must say OK.
select nr, pruefung, case when ok then 'OK' else 'NOCH DA' end as ergebnis
from (
  select 1 as nr, 'Höchstens 3 Tagesfragen-Plätze belegt'::text as pruefung,
    not exists (select 1 from public.questions where is_daily and daily_slot > 3) as ok
  union all
  select 2, 'Platz-Check wieder 1–3',
    coalesce((select pg_get_constraintdef(c.oid) not like '%5%' from pg_constraint c
              where c.conrelid = 'public.questions'::regclass and c.conname = 'questions_daily_slot_check'), false)
  union all
  select 3, 'Neue Funktionen entfernt',
    to_regprocedure('public.admin_set_daily_slot_count(smallint)') is null
    and to_regprocedure('public._pick_daily_lane_candidate(date, smallint)') is null
    and to_regprocedure('public.get_daily_choice_split(uuid, date)') is null
    and to_regprocedure('public.get_app_config()') is null
  union all
  select 4, 'Tagesfüllung läuft wieder mit der alten Logik',
    position('daily_slot_count' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.ensure_daily_questions()'))) = 0
  union all
  select 5, 'Antwort-Trigger für choice entfernt',
    not exists (select 1 from pg_trigger t where t.tgrelid = 'public.answers'::regclass and t.tgname = 'enforce_answer_choice')
) checks
order by nr;
