-- daily_picker_exclusions.sql — Block 2A (DRAFT, NOT YET RUN IN PRODUCTION)
--
-- Keeps four kinds of question out of the AUTOMATIC daily rotation
-- (ensure_daily_questions() -> _pick_daily_fallback_candidate):
--
--   1. Users' Profile Daily Questions — profile_owner_id IS NOT NULL /
--      category 'profile' (profile_daily_question.sql). They are
--      is_active = true and carry the default question_type
--      'hypothetical', so once slot 2's is_new backlog runs out, Tier 1
--      could publish one user's personal question as everyone's daily.
--   2. Community submissions — submitted_by_user_id IS NOT NULL /
--      category 'community' (question_submissions.sql). Also untyped
--      ('hypothetical') and their text_ar falls back to text_de when no
--      Arabic was submitted. They stay eligible for MANUAL admin picks
--      (admin_set_daily_slot is not touched), where attribution
--      (show_author) keeps working exactly as before.
--   3. Debate questions — category 'debate' (debate_questions_seed.sql:
--      politics / public figures, untyped -> 'hypothetical').
--   4. Adult tier — tier 'adult' (13 debate rows today; any future adult
--      row too). 'standard' and 'junior' stay eligible.
--
-- WHAT THIS FILE DOES NOT CHANGE
--   - No row is deleted, deactivated or updated. is_active, is_new, tier,
--     category stay exactly as they are; the excluded questions remain
--     fully usable everywhere else (Party/get_random_question, the admin
--     panel, the 🎲 button, question detail pages, profile questions).
--   - Couple ('couple_%') and Impostor ('impostor%') exclusions are kept
--     verbatim — their party pools are untouched.
--   - Tier order (0: is_new, 1: fresh in type group, 2: any in type group,
--     3: any type), the 30-day repeat block (daily_question_log), the type
--     groups per slot, ORDER BY random(), SECURITY DEFINER, search_path,
--     the signature and the PUBLIC revoke are identical to the current
--     definition in new_questions_priority.sql (the anon/authenticated
--     revoke is new, see EXECUTE PRIVILEGES). ensure_daily_questions(),
--     admin_set_daily_slot(), admin_confirm_daily_questions(), the cron
--     job and the is_new trigger are not touched.
--
-- INDIRECT EFFECTS (read before running)
--   - Today's three published slots are not touched — the picker only
--     runs for an empty or stale slot, i.e. from tomorrow's fill on.
--   - Tier 0 (is_new) is effectively unaffected: the 900 is_new rows
--     (new_questions_batch.sql) are all tier 'standard', category
--     'general'. Verify with query A below before running.
--   - Tiers 1-3 lose the excluded rows. If a slot's whole type group has
--     no eligible row left, the cascade still falls through to Tier 3
--     (any type) as before — which now also excludes these rows. Only if
--     NOTHING eligible remains at all does the picker return null and
--     ensure_daily_questions() leave that slot empty (existing behavior
--     for an empty pool, unchanged). Query B shows the eligible pool per
--     slot group; it should be far from zero.
--   - Admin-staged questions are never re-picked: ensure_daily_questions()
--     only calls the picker for an empty or stale slot, so an admin can
--     still stage and confirm a community/debate/profile question by hand.
--
-- RUN ORDER / PRECHECK
--   Must replace the 2-argument version from new_questions_priority.sql.
--   Confirm first (must return exactly one row:
--   _pick_daily_fallback_candidate(date,question_type[])):
--     select p.oid::regprocedure
--     from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--     where n.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate';
--   Anything else: stop — CREATE OR REPLACE would add an overload instead
--   of replacing the live function (same trap new_questions_priority.sql
--   documents).
--
-- EXECUTE PRIVILEGES
--   The picker is internal. Production precheck (Block 2, check 5)
--   showed anon and authenticated holding EXECUTE on it directly —
--   Supabase's default privileges grant that on every new function in
--   public, and "revoke ... from public" does not touch those grants. So
--   any client could call it via PostgREST (/rpc) and read candidate ids.
--   This file now also revokes EXECUTE from anon and authenticated.
--   Nothing legitimate loses access:
--     - The app calls supabase.rpc('ensure_daily_questions') (lib/
--       supabase.ts) and the cron runs "select public.ensure_daily_
--       questions()" (daily_cron.sql). ensure_daily_questions() is
--       SECURITY DEFINER, so its call to the picker is checked against
--       the function OWNER, not against anon/authenticated/the cron user.
--     - ensure_daily_questions() keeps its own grant to anon,
--       authenticated (daily_slot_groups.sql) — not touched here.
--     - service_role is left as it is (server-side key only).
--   Two guards make this fail loudly instead of breaking the daily fill:
--     (1) BEFORE any change: ensure_daily_questions() must exist and be
--         SECURITY DEFINER — otherwise the revoke would break the app's
--         rpc call. Raises and changes nothing.
--     (2) AFTER the revoke: the owner of ensure_daily_questions() must
--         still be able to execute the picker, and anon/authenticated
--         must not. Raises; in a single-transaction run (SQL editor
--         paste) everything above is rolled back.
--   The revoke is a no-op for a role that does not exist (local test DBs).
--   Durability: CREATE OR REPLACE keeps this ACL, but a future "drop
--   function + create" of the picker (the pattern daily_slot_groups.sql
--   uses) would re-apply Supabase's default grants to anon/authenticated.
--   Any such file must repeat this revoke; precheck Block 2 row 5 shows it.
--
-- Idempotent: guards are read-only, CREATE OR REPLACE keeps the ACL, and
-- REVOKE of an already revoked privilege is a no-op — safe to re-run.
-- Rollback: daily_picker_exclusions_rollback.sql (the current definition,
-- verbatim). It restores the body only and intentionally does NOT give
-- EXECUTE back to anon/authenticated.
-- Tested locally against PGlite: supabase/sql/tests/local/
-- daily_picker_exclusions.test.mjs (not a substitute for the read-only
-- verification queries at the bottom on the real database).

-- Guard (1): read-only, runs before anything is changed.
do $$
declare
  v_ensure regprocedure := to_regprocedure('public.ensure_daily_questions()');
begin
  if v_ensure is null then
    raise exception 'daily_picker_exclusions: public.ensure_daily_questions() not found — nothing changed';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = v_ensure) then
    raise exception 'daily_picker_exclusions: ensure_daily_questions() is not SECURITY DEFINER — revoking anon/authenticated from the picker would break it; nothing changed';
  end if;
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

revoke all on function public._pick_daily_fallback_candidate(date, public.question_type[]) from public;

-- Internal only: no direct client access (see EXECUTE PRIVILEGES above).
-- Plus guard (2): the real internal caller keeps access, clients do not.
do $$
declare
  v_picker regprocedure := 'public._pick_daily_fallback_candidate(date, public.question_type[])'::regprocedure;
  v_owner  oid := (select p.proowner from pg_proc p where p.oid = to_regprocedure('public.ensure_daily_questions()'));
  v_role   text;
begin
  foreach v_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = v_role) then
      execute format('revoke execute on function %s from %I', v_picker, v_role);
      if has_function_privilege(v_role, v_picker, 'execute') then
        raise exception 'daily_picker_exclusions: % can still execute the picker (inherited grant?)', v_role;
      end if;
    end if;
  end loop;
  if not has_function_privilege(v_owner, v_picker, 'execute') then
    raise exception 'daily_picker_exclusions: owner of ensure_daily_questions() (%) cannot execute the picker', v_owner::regrole;
  end if;
end;
$$;

-- ============================================================
-- READ-ONLY VERIFICATION (run before AND after; changes nothing)
-- ============================================================
-- A. Tier 0 unaffected? Expect 0 rows excluded among is_new:
--   select count(*) as is_new_excluded
--   from public.questions q
--   where q.is_new and q.is_active and not q.is_daily
--     and (q.profile_owner_id is not null or q.submitted_by_user_id is not null
--          or q.category in ('profile','community','debate') or q.tier = 'adult');
--
-- B. Eligible pool per slot group after this change (should be well above 0):
--   select case when q.question_type in ('hot_take','judgment','dilemma','persuade','prediction') then 1
--               when q.question_type in ('hypothetical','superlative','perspective') then 2
--               else 3 end as slot,
--          count(*) filter (where q.is_new) as is_new_pool,
--          count(*) as total_pool
--   from public.questions q
--   where q.is_active and not q.is_daily
--     and (q.category is null or (q.category not like 'couple_%' and q.category not like 'impostor%'
--          and q.category not in ('profile','community','debate')))
--     and q.profile_owner_id is null and q.submitted_by_user_id is null and q.tier <> 'adult'
--   group by 1 order by 1;
--
-- C. What the change removes from the automatic pool:
--   select q.category, q.tier, (q.profile_owner_id is not null) as profile_q,
--          (q.submitted_by_user_id is not null) as community_q, count(*)
--   from public.questions q
--   where q.is_active and not q.is_daily
--     and (q.profile_owner_id is not null or q.submitted_by_user_id is not null
--          or q.category in ('profile','community','debate') or q.tier = 'adult')
--   group by 1,2,3,4 order by 5 desc;
--
-- D. Did any excluded kind already get auto-published? (history check)
--   select q.category, q.tier, q.source, count(*)
--   from public.daily_question_log dl join public.questions q on q.id = dl.question_id
--   where q.profile_owner_id is not null or q.submitted_by_user_id is not null
--      or q.category in ('profile','community','debate') or q.tier = 'adult'
--   group by 1,2,3;
--
-- E. Live definition after running (expect the "Block 2A" lines):
--   select pg_get_functiondef('public._pick_daily_fallback_candidate(date, public.question_type[])'::regprocedure);
