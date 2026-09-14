-- daily_slot_groups.sql — replaces the daily slot type rule introduced in
-- question_types.sql (slot 1 = 'hypothetical', slots 2/3 = "any
-- non-hypothetical, different from each other") with a fixed three-group
-- assignment, one group per slot:
--
--   Slot 1 — Global/Diskussion : hot_take, judgment, dilemma, persuade,
--                                 prediction
--   Slot 2 — Fun/Fantasy/Empathie : hypothetical, superlative, perspective
--   Slot 3 — Persönlich         : confession, memory
--
-- These three groups are a clean partition of all 10 question_type enum
-- values (question_types.sql's original 8 + judgment/perspective added in
-- question_types_v2_enum.sql) — no value appears in two groups and none is
-- left out. Because the groups themselves are disjoint, a slot can never
-- land on the same type as another slot's group by construction; the old
-- "slot 2/3 must differ from each other" cross-slot check (read live off
-- the sibling slot's occupant) is gone along with the v_excluded_type /
-- v_exclude_hypothetical machinery that implemented it — there is nothing
-- left for it to do.
--
-- RUN ORDER: after question_types.sql, question_types_v2_enum.sql and
-- question_types_v2_content.sql (needs the 'judgment'/'perspective' enum
-- values and their content to exist so slot 1's group isn't thinner than
-- intended). Also after impostor_mode.sql, whose redefinition of
-- _pick_daily_fallback_candidate added the 'impostor%' category exclusion
-- this file must carry forward (see below) — this file is the new latest
-- redefinition and includes both the couple_% and impostor% exclusions.
-- Idempotent (CREATE OR REPLACE / DROP FUNCTION IF EXISTS throughout).
--
-- ============================================================
-- _pick_daily_fallback_candidate — signature changes from
-- (date, required_type, excluded_type, exclude_hypothetical) to
-- (date, allowed_types question_type[]). A single array parameter is the
-- natural fit for "any of these 2-5 types" — expressing a 5-member slot-1
-- group through required/excluded-type scalars would need either five
-- separate OR'd required_type calls or a convoluted double-negative, and
-- exclude_hypothetical has no job left once every slot's allowed set is
-- an explicit, fixed list (slot 2's group already lists 'hypothetical' as
-- one of its three allowed types, so there's no longer a "prefer
-- non-hypothetical" case to express). Different parameter list than the
-- live 4-arg version in impostor_mode.sql, so drop it explicitly first —
-- Postgres treats a changed signature as a distinct overload, which would
-- leave the 4-arg version dangling as dead code otherwise. The two older
-- signatures are dropped too, harmless, in case this file is ever run
-- fresh against a database that never advanced past an earlier version.
--
-- 3-tier cascade, most-preferred first (down from the previous 4 — see
-- header above: the dropped 4th tier existed only to peel off the
-- exclude_hypothetical soft preference before falling back to hard type
-- compliance, and that preference no longer exists as a separate concept
-- now that group membership is a single yes/no check):
--   1. in the slot's allowed group AND not used as a daily question in
--      the last 30 days.
--   2. in the slot's allowed group, ignoring the 30-day freshness window
--      — a repeat is preferred over stepping outside the group.
--   3. total fallback, ignoring the group entirely — never leave a slot
--      empty. Still excludes couple_%/impostor% content in every tier;
--      neither belongs in the daily rotation regardless of how thin a
--      group's pool gets.
-- With 12-30 active candidates per type across the 10 types, tier 3
-- should never fire in practice.
-- ============================================================
drop function if exists public._pick_daily_fallback_candidate(date);
drop function if exists public._pick_daily_fallback_candidate(date, public.question_type, public.question_type);
drop function if exists public._pick_daily_fallback_candidate(date, public.question_type, public.question_type, boolean);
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

-- ============================================================
-- ensure_daily_questions: redefined only to compute a per-slot allowed-type
-- array from the fixed group assignment above, instead of a required/
-- excluded-type pair read live off the sibling slot. Every other branch
-- (already-published-today -> skip, admin-staged-but-unconfirmed -> publish
-- as-is and never override the type rule, stale-occupant-from-a-previous-
-- day -> demote and re-pick) is unchanged from question_types.sql's
-- version. Admin picks still bypass the group rule entirely, same as
-- before — this only changes what the AUTOMATIC fallback path is allowed
-- to choose.
-- ============================================================
drop function if exists public.ensure_daily_questions();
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

revoke all on function public.ensure_daily_questions() from public;
grant execute on function public.ensure_daily_questions() to anon, authenticated;
