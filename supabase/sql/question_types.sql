-- question_types.sql — expands the question system beyond the "Was wäre
-- wenn" / "افرض مثلا" hypothetical format by introducing a question_type
-- taxonomy: hypothetical (existing), confession, memory, dilemma,
-- hot_take, prediction, persuade, superlative (new — content in
-- supabase/sql/question_types_content.sql).
--
-- ============================================================
-- EXISTING DAILY SELECTION LOGIC — reported before any change below
-- ============================================================
-- Three layers, each redefining the previous file's functions (same
-- "redefine again as the schema evolves" pattern used throughout this
-- project — see e.g. combo_system.sql -> leaderboard.sql for award_xp_event):
--
-- 1. daily_slots.sql — admin_set_daily_slot(p_slot, question_id): admin-only,
--    promotes a question into slot 1/2/3. No type awareness at all, no
--    randomness — a pure manual pick.
-- 2. daily_confirm.sql — redefines admin_set_daily_slot to only STAGE a pick
--    (daily_date left null) instead of publishing it immediately, and adds
--    admin_confirm_daily_questions(), which stamps daily_date = current_date
--    on all 3 staged slots at once. This is the one and only action that
--    makes a day's questions actually visible to players
--    (questions.getDaily() reads is_daily=true AND daily_date=today).
-- 3. daily_fallback.sql — adds a self-healing layer so the Home screen never
--    shows 0 daily questions just because the admin didn't visit the panel
--    that day:
--      - daily_question_log: one row per (question_id, daily_date) a slot
--        was ever actually published with, populated by an UPDATE trigger
--        (trg_log_daily_question_use) so every current/future path that
--        stamps daily_date is covered automatically.
--      - _pick_daily_fallback_candidate(p_today): picks one random active,
--        non-daily, non-couple question, preferring one not used as a daily
--        pick in the last 30 days (falls back to ignoring that window
--        rather than ever returning nothing). No type awareness.
--      - ensure_daily_questions(): called from questions.getDaily() before
--        every fetch. For each of the 3 slots: already published today ->
--        leave alone; admin-staged but not yet confirmed (daily_date is
--        null) -> publish as-is (admin picks always take priority, never
--        overridden); no occupant, or a stale occupant from a previous day
--        nobody re-picked -> demote the stale occupant and call
--        _pick_daily_fallback_candidate for a fresh 'auto'-sourced one.
--        Serialized via a per-transaction advisory lock so two concurrent
--        callers (e.g. two guests opening a fresh Home at once) can't both
--        try to fill the same empty slot.
--
-- CHANGE MADE BELOW: only the AUTOMATIC fallback path is made type-aware —
-- _pick_daily_fallback_candidate gains p_required_type/p_excluded_type
-- filters, and ensure_daily_questions computes them per slot (slot 1 always
-- requires 'hypothetical'; slots 2/3 each exclude whatever type currently
-- occupies the OTHER of {2,3}, read live off the table so it's correct
-- regardless of which of the two is admin-staged vs. auto-filled, or which
-- gets processed first in the 1->2->3 loop). admin_set_daily_slot and
-- admin_confirm_daily_questions are NOT touched — an admin's manual pick
-- still always takes priority and is never rejected for "wrong type",
-- consistent with the existing "admin picks always take priority, never
-- overwritten by the fallback" rule. The admin panel instead gets a type
-- filter (see app/(tabs)/admin/index.tsx) so an admin CAN follow the same
-- convention by choice, without it being force-enforced against them.
--
-- TIGHTENED (second pass, same file): slots 2/3 originally only excluded
-- each other's type, drawing from the WHOLE remaining pool otherwise —
-- with 1019 'hypothetical' vs. 84 rows across all 7 new types combined,
-- that meant slot 2 landed on 'hypothetical' again almost every time and
-- the new variety barely showed. _pick_daily_fallback_candidate gains a
-- third, independent p_exclude_hypothetical boolean (default false, kept
-- separate from p_required_type/p_excluded_type rather than folded into
-- them, so all three constraints stay individually readable/toggleable);
-- ensure_daily_questions now passes p_exclude_hypothetical = true for
-- slots 2 and 3 (still false/irrelevant for slot 1, which already forces
-- p_required_type = 'hypothetical'). See that function's own updated
-- version-2 tier cascade below for how "non-hypothetical" is degraded to
-- a preference rather than a hard filter in the lower tiers.
--
-- Run this in the Supabase dashboard's SQL editor, then
-- supabase/sql/question_types_content.sql, then redeploy nothing (no edge
-- function touches questions.question_type). Idempotent.

-- ============================================================
-- question_type enum + questions.question_type column
-- ============================================================
do $$
begin
  if not exists (select 1 from pg_type where typname = 'question_type') then
    create type public.question_type as enum (
      'hypothetical', 'confession', 'memory', 'dilemma', 'hot_take', 'prediction', 'persuade', 'superlative'
    );
  end if;
end $$;

-- NOT NULL + DEFAULT together on a fresh ADD COLUMN already backfills every
-- existing row to 'hypothetical' in the same metadata-only operation (every
-- question in the catalog today is a hypothetical) — the explicit UPDATE
-- right after is a harmless no-op, kept only so the backfill step is its
-- own visible, auditable line rather than implicit in the ALTER TABLE.
alter table public.questions
  add column if not exists question_type public.question_type not null default 'hypothetical';

update public.questions set question_type = 'hypothetical' where question_type is null;

-- Selection (both the daily fallback below and the admin filter chips)
-- filters on (question_type, is_active) together.
create index if not exists idx_questions_type_active on public.questions (question_type, is_active);

-- ============================================================
-- _pick_daily_fallback_candidate: redefined again with a third,
-- independent p_exclude_hypothetical filter (default false — a no-op for
-- slot 1's call, which already forces p_required_type = 'hypothetical' and
-- never passes this). Kept as its own boolean rather than expressed via
-- p_excluded_type, because p_excluded_type already has a job (slot 2/3
-- excluding EACH OTHER's type) — overloading it to also mean "and never
-- hypothetical" would make a single value do two jobs and be unreadable at
-- every call site. Adding a parameter is not the same as CREATE OR
-- REPLACE-ing the existing signature in place — Postgres treats a
-- different parameter list as a distinct overload, which would leave the
-- previous 3-arg version dangling as dead code. Drop it explicitly first
-- (the 1-arg drop below it is kept too, harmless, in case this file is
-- ever run fresh against a database that never got the first version).
--
-- 4-tier cascade, most-preferred first — each tier is a strict superset of
-- the previous one's candidate pool (once a constraint is dropped, it
-- stays dropped for every lower tier):
--   1. type-compliant (required/excluded) AND non-hypothetical-if-flagged
--      AND not used as a daily question in the last 30 days.
--   2. same, but ignore the 30-day freshness window — a repeat is
--      preferred over breaking the type rule.
--   3. same type-compliance, but drop the non-hypothetical preference —
--      "must differ from the sibling slot" is closer to this feature's
--      actual point than "must never be hypothetical", so if a thin
--      non-hypothetical pool runs dry, falling back to hypothetical (while
--      still respecting p_required_type/p_excluded_type) is preferred
--      over dropping those too.
--   4. total fallback, identical to the pre-question_type behavior —
--      never leave a slot empty.
-- In practice, with 12+ active candidates per new type and hundreds for
-- 'hypothetical', tiers 3/4 should never fire.
-- ============================================================
drop function if exists public._pick_daily_fallback_candidate(date);
drop function if exists public._pick_daily_fallback_candidate(date, public.question_type, public.question_type);
create or replace function public._pick_daily_fallback_candidate(
  p_today date,
  p_required_type public.question_type default null,
  p_excluded_type public.question_type default null,
  p_exclude_hypothetical boolean default false
)
returns uuid language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_result uuid;
begin
  -- Tier 1: type-compliant + non-hypothetical-if-flagged + fresh.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (p_required_type is null or q.question_type = p_required_type)
    and (p_excluded_type is null or q.question_type is distinct from p_excluded_type)
    and (not p_exclude_hypothetical or q.question_type <> 'hypothetical')
    and q.id not in (
      select dl.question_id from public.daily_question_log dl
      where dl.daily_date >= p_today - 30
    )
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 2: type-compliant + non-hypothetical-if-flagged, ignore the
  -- 30-day window.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (p_required_type is null or q.question_type = p_required_type)
    and (p_excluded_type is null or q.question_type is distinct from p_excluded_type)
    and (not p_exclude_hypothetical or q.question_type <> 'hypothetical')
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 3: type-compliant only — drop the non-hypothetical preference
  -- (freshness stays dropped from tier 2).
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
    and (p_required_type is null or q.question_type = p_required_type)
    and (p_excluded_type is null or q.question_type is distinct from p_excluded_type)
  order by random()
  limit 1;

  if v_result is not null then
    return v_result;
  end if;

  -- Tier 4: total fallback, identical to the pre-question_type behavior —
  -- never leave a slot empty.
  select q.id into v_result
  from public.questions q
  where q.is_active = true
    and q.is_daily = false
    and (q.category is null or q.category not like 'couple_%')
  order by random()
  limit 1;

  return v_result;
end;
$$;

revoke all on function public._pick_daily_fallback_candidate(date, public.question_type, public.question_type, boolean) from public;

-- ============================================================
-- ensure_daily_questions: redefined to compute a per-slot type constraint,
-- now including p_exclude_hypothetical for slots 2/3 (see the header
-- comment's "TIGHTENED" note — without this, slots 2/3 drew from the whole
-- 1019-hypothetical-vs-84-everything-else pool and landed on 'hypothetical'
-- again almost every time). Slot 1 is unaffected: it already forces
-- p_required_type = 'hypothetical', so p_exclude_hypothetical stays at its
-- default false for that call — passing true there too would be
-- self-contradictory (require hypothetical AND exclude hypothetical) and
-- always return nothing from every tier that keeps p_required_type.
--
-- Behaviorally identical to daily_fallback.sql's version for every branch
-- except which arguments get passed to _pick_daily_fallback_candidate.
--
-- FOUND-variable safety: the occupant lookup's FOUND result is captured
-- into v_occupant_found immediately, before any other SELECT runs — FOUND
-- reflects only the MOST RECENT statement, and the type-exclusion lookup
-- just below it (a second, separate SELECT) would otherwise silently
-- clobber it before the `if not v_occupant_found` check further down.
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
  v_required_type public.question_type;
  v_excluded_type public.question_type;
  v_exclude_hypothetical boolean;
  v_other_slot smallint;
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

    -- Type rule: slot 1 is always 'hypothetical'; slots 2/3 must differ
    -- from one another. The "other" slot's type is read live off the
    -- table — whatever currently occupies it (an admin-staged pick, or
    -- already resolved earlier in this same 1->2->3 loop iteration) —
    -- rather than tracked separately, so this is correct regardless of
    -- which of {2,3} ends up admin-staged vs. auto-filled, or which gets
    -- processed first.
    v_required_type := case when v_slot = 1 then 'hypothetical'::public.question_type else null end;
    v_excluded_type := null;
    v_exclude_hypothetical := (v_slot in (2, 3));
    if v_slot in (2, 3) then
      v_other_slot := case when v_slot = 2 then 3 else 2 end;
      select q2.question_type into v_excluded_type
      from public.questions q2
      where q2.is_daily = true and q2.daily_slot = v_other_slot
      limit 1;
    end if;

    if not v_occupant_found then
      v_candidate_id := public._pick_daily_fallback_candidate(v_today, v_required_type, v_excluded_type, v_exclude_hypothetical);
      if v_candidate_id is not null then
        update public.questions
        set is_daily = true, daily_slot = v_slot, daily_date = v_today, source = 'auto'
        where id = v_candidate_id;
      end if;

    elsif v_occupant.daily_date = v_today then
      continue;

    elsif v_occupant.daily_date is null then
      -- Admin-staged pick, not yet confirmed — published as-is. Never
      -- overridden by the type rule; admin picks always take priority.
      update public.questions set daily_date = v_today where id = v_occupant.id;

    else
      update public.questions
      set is_daily = false, daily_date = null, daily_slot = null, source = null
      where id = v_occupant.id;

      v_candidate_id := public._pick_daily_fallback_candidate(v_today, v_required_type, v_excluded_type, v_exclude_hypothetical);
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

-- ============================================================
-- admin_update_question: redefined to also accept/save p_question_type
-- (app/(tabs)/admin/index.tsx's inline editor gets a type picker — see
-- that file). Drop-then-create since the parameter list changed.
-- ============================================================
drop function if exists public.admin_update_question(uuid, text, text, text, text, question_tier);
create or replace function public.admin_update_question(
  question_id uuid,
  p_text_de text,
  p_text_ar text,
  p_text_en text,
  p_category text,
  p_tier question_tier,
  p_question_type public.question_type
)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Forbidden: admin only';
  end if;

  update public.questions
  set text_de       = p_text_de,
      text_ar       = p_text_ar,
      text_en       = p_text_en,
      category      = p_category,
      tier          = p_tier,
      question_type = p_question_type
  where id = question_id;
end;
$$;

revoke all on function public.admin_update_question(uuid, text, text, text, text, question_tier, public.question_type) from public;
grant execute on function public.admin_update_question(uuid, text, text, text, text, question_tier, public.question_type) to authenticated;
