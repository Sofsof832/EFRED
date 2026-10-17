-- engagement_notifications_v2.sql
--
-- Extends the existing engagement-notification system (notifications.sql,
-- profile_daily_question.sql section 6) with three new pieces, all reusing
-- that same infrastructure rather than building a second one:
--
--   1. Comment reactions — a new comment_reactions table (deliberately
--      separate from public.reactions, see section 7's guardrail below),
--      toggle_comment_reaction/get_comment_reactions RPCs mirroring
--      reactions.sql's answer-reaction RPCs almost verbatim, and a trigger
--      that writes a 'comment_reaction' notification row — same shape as
--      the existing on_comment_insert_notify/on_reaction_insert_notify
--      triggers.
--
--   2. Companion evolution tracking — a durable record of when a player's
--      dominant style/stage actually changes (not just "reactions
--      happened"), so it can be:
--        a) turned into an 'evolution' notification (existing
--           notifications table, new type),
--        b) replayed later as a celebration even if the player was
--           offline when it happened (companion_evolutions rows are never
--           deleted; get_pending_companion_evolution/
--           mark_companion_evolutions_celebrated below are the only
--           client-facing surface).
--      Hooked in via a trigger on public.reactions (insert or emoji
--      update — i.e. a brand-new reaction or a switch, never a plain
--      removal; see section 6 below for why), NOT by touching
--      toggle_reaction itself — see the "why a trigger, not a function
--      edit" note right above that trigger. Exception-wrapped so this
--      layer can never fail the reaction it's riding on top of.
--
--   3. notifications_type_check gets two new values: 'comment_reaction'
--      and 'evolution'.
--
-- ============================================================
-- LIVE-STATE NOTE (read before running): profile_daily_question.sql's own
-- header records that the DEPLOYED notifications_type_check is a plain
-- type-membership check — `check (type = any (array[...]))` — not the
-- richer paired-field version notifications.sql's local source file
-- shows. This file follows that same simple shape (confirmed live, not
-- guessed) and includes every value already known to be live
-- ('profile_question_answer' included) plus this file's two additions —
-- dropping the constraint without re-adding 'profile_question_answer'
-- would silently break the already-shipped profile-question-answer
-- notification.
--
-- Also per that same lesson (a multi-statement paste is one implicit
-- transaction — one failure mid-file rolls back everything before it in
-- that run): the constraint change is the very FIRST statement below, so
-- every later section that might insert an 'evolution'/'comment_reaction'
-- row during its own verification never fails against a stale constraint.
--
-- Companion-safety (section 7 of this task's spec): get_style_counts,
-- dominantStyleFromCounts (TS), companionForStyle (TS), stageForStyleCount
-- (TS) are NOT modified anywhere in this file. comment_reactions is a
-- fully separate table from public.reactions — get_style_counts only ever
-- reads public.reactions, so nothing here can affect a companion's style
-- count, dominant style, or stage. compute_dominant_style_and_stage below
-- is a NEW function that reads get_style_counts' own output to mirror
-- (not replace) the TS derivation, purely for server-side evolution
-- detection.
--
-- Run this whole file in the Supabase dashboard's SQL editor. Idempotent —
-- every statement is safe to re-run.

-- ============================================================
-- 0. notifications_type_check — extended first (see LIVE-STATE NOTE).
--
-- SUPERSEDED by notifications_check_fix.sql (2026-09-26): this section
-- missed the second, table-level notifications_check constraint (so
-- comment_reaction/evolution inserts still failed) and is narrower than
-- the fixed type list. Re-running it after that fix breaks
-- answer_removed/comment_removed/profile_question_published — re-run
-- notifications_check_fix.sql immediately afterwards if you ever do.
-- ============================================================
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type = any (
      array[
        'follow',
        'comment',
        'reaction',
        'profile_question_answer',
        'comment_reaction',
        'evolution'
      ]
    )
  );

-- ============================================================
-- 1. comment_reactions — same shape as public.reactions (reactions.sql):
--    one row per (comment, user), same fixed 4-emoji set, same
--    add/switch/remove toggle semantics, same self-react guard. Kept as
--    its own table (not a comment_id column added to public.reactions)
--    so it is structurally impossible for it to feed
--    get_style_counts/the companion chain — that function only ever
--    joins public.reactions to public.answers, never this table.
-- ============================================================
create table if not exists public.comment_reactions (
  id         uuid primary key default uuid_generate_v4(),
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  emoji      text not null check (emoji in ('😂', '🔥', '💯', '🤝')),
  created_at timestamptz not null default now(),
  unique (comment_id, user_id)
);

create index if not exists idx_comment_reactions_comment on public.comment_reactions(comment_id);
create index if not exists idx_comment_reactions_user    on public.comment_reactions(user_id);

alter table public.comment_reactions enable row level security;

drop policy if exists "comment_reactions_select_all" on public.comment_reactions;
create policy "comment_reactions_select_all" on public.comment_reactions
  for select using (true);

drop policy if exists "comment_reactions_insert_own" on public.comment_reactions;
create policy "comment_reactions_insert_own" on public.comment_reactions
  for insert with check (auth.uid() = user_id);

drop policy if exists "comment_reactions_delete_own" on public.comment_reactions;
create policy "comment_reactions_delete_own" on public.comment_reactions
  for delete using (auth.uid() = user_id);

drop policy if exists "comment_reactions_update_own" on public.comment_reactions;
create policy "comment_reactions_update_own" on public.comment_reactions
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- toggle_comment_reaction: identical add/switch/remove shape to
-- reactions.sql's toggle_reaction, targeting comment_reactions/comments
-- instead of reactions/answers. Self-react guard mirrors toggle_reaction's
-- "Cannot react to your own answer" exactly.
create or replace function public.toggle_comment_reaction(p_comment_id uuid, p_emoji text)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
  existing_emoji text;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_emoji not in ('😂', '🔥', '💯', '🤝') then
    raise exception 'Invalid emoji: %', p_emoji;
  end if;

  select cr.emoji into existing_emoji
  from public.comment_reactions cr
  where cr.comment_id = p_comment_id and cr.user_id = p_user_id;

  if existing_emoji is null then
    if exists (select 1 from public.comments c where c.id = p_comment_id and c.user_id = p_user_id) then
      raise exception 'Cannot react to your own comment';
    end if;
    insert into public.comment_reactions (comment_id, user_id, emoji) values (p_comment_id, p_user_id, p_emoji);
    return true;
  elsif existing_emoji = p_emoji then
    delete from public.comment_reactions where comment_id = p_comment_id and user_id = p_user_id;
    return false;
  else
    if exists (select 1 from public.comments c where c.id = p_comment_id and c.user_id = p_user_id) then
      raise exception 'Cannot react to your own comment';
    end if;
    update public.comment_reactions set emoji = p_emoji
    where comment_id = p_comment_id and user_id = p_user_id;
    return true;
  end if;
end;
$$;

revoke all on function public.toggle_comment_reaction(uuid, text) from public;
grant execute on function public.toggle_comment_reaction(uuid, text) to authenticated;

-- get_comment_reactions: same shape as get_answer_reactions — one row per
-- emoji with >=1 reaction, callable by anon too (guests can see counts).
create or replace function public.get_comment_reactions(p_comment_id uuid)
returns table (emoji text, count bigint, reacted_by_me boolean)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select
    cr.emoji,
    count(*) as count,
    bool_or(cr.user_id = auth.uid()) as reacted_by_me
  from public.comment_reactions cr
  where cr.comment_id = p_comment_id
  group by cr.emoji;
$$;

revoke all on function public.get_comment_reactions(uuid) from public;
grant execute on function public.get_comment_reactions(uuid) to authenticated;
grant execute on function public.get_comment_reactions(uuid) to anon;

-- ============================================================
-- 2. on_comment_reaction_insert_notify — same guest/self-skip shape as
--    on_comment_insert_notify/on_reaction_insert_notify (notifications.sql).
--    answer_id is filled in (from the comment's parent) purely so the
--    existing "route to /answer/<id>" client logic keeps working for this
--    new type with zero extra client-side lookup.
-- ============================================================
create or replace function public.on_comment_reaction_insert_notify()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_comment_owner uuid;
  v_answer_id     uuid;
begin
  select c.user_id, c.answer_id into v_comment_owner, v_answer_id
  from public.comments c
  where c.id = new.comment_id;

  if v_comment_owner is not null and v_comment_owner <> new.user_id then
    insert into public.notifications (recipient_user_id, actor_user_id, type, answer_id, comment_id)
    values (v_comment_owner, new.user_id, 'comment_reaction', v_answer_id, new.comment_id);
  end if;
  return new;
end;
$$;

drop trigger if exists on_comment_reaction_insert_notify on public.comment_reactions;
create trigger on_comment_reaction_insert_notify
  after insert on public.comment_reactions
  for each row execute procedure public.on_comment_reaction_insert_notify();

-- ============================================================
-- 3. companion_state — the "last known" dominant style + stage per user,
--    the diff base for evolution detection. Never read/written directly
--    by any client — RLS enabled, zero policies (same "definer-only"
--    discipline as comments.sql's banned_words), only touched by
--    check_and_record_companion_evolution below.
-- ============================================================
create table if not exists public.companion_state (
  user_id    uuid primary key references public.users(id) on delete cascade,
  style      public.answer_style,
  stage      integer not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.companion_state enable row level security;

-- ============================================================
-- 4. companion_evolutions — the durable, never-deleted evolution log
--    (section 5 of this task's spec: "keine verlorenen Evolution
--    Events"). celebrated_at is null until the affected player's own
--    client has shown them the celebration (get_pending_companion_
--    evolution / mark_companion_evolutions_celebrated below) — rows are
--    kept forever either way, celebrated or not, so the full history stays
--    queryable even after being shown.
-- ============================================================
create table if not exists public.companion_evolutions (
  id                  uuid primary key default uuid_generate_v4(),
  user_id             uuid not null references public.users(id) on delete cascade,
  previous_style      public.answer_style,
  new_style           public.answer_style,
  previous_stage      integer not null default 1,
  new_stage           integer not null default 1,
  -- true only for a genuine companion SWAP (previous_style and new_style
  -- both non-null and different) — the "große Adrenaline-Evolution-
  -- Celebration" case. A stage-up within the same style, or the player's
  -- very first-ever companion unlock (previous_style null — nothing to
  -- transition FROM), is false: small celebration only.
  is_companion_change boolean not null default false,
  created_at          timestamptz not null default now(),
  celebrated_at        timestamptz
);

create index if not exists idx_companion_evolutions_user on public.companion_evolutions(user_id, created_at desc);

alter table public.companion_evolutions enable row level security;

drop policy if exists "companion_evolutions_select_own" on public.companion_evolutions;
create policy "companion_evolutions_select_own" on public.companion_evolutions
  for select using (auth.uid() = user_id);
-- No insert/update/delete policy for authenticated/anon — only written by
-- check_and_record_companion_evolution (insert) and
-- mark_companion_evolutions_celebrated (update) below, both SECURITY
-- DEFINER.

-- ============================================================
-- 5. compute_dominant_style_and_stage — server-side mirror of
--    lib/companions.ts's dominantStyleFromCounts + stageForStyleCount,
--    reading get_style_counts' own output (not reimplementing it, not
--    modifying it — see the companion-safety note at the top of this
--    file). STYLE_ORDER=[funny,honest,brave,empathy] and thresholds
--    [10,25,50,100] are copied from lib/companions.ts verbatim; if either
--    ever changes there, this must change to match or evolution detection
--    will silently drift from what the client actually shows.
-- ============================================================
create or replace function public.compute_dominant_style_and_stage(p_user_id uuid)
returns table (out_style public.answer_style, out_stage integer)
language sql stable security definer
set search_path = public, pg_temp
as $$
  with counts as (
    select gsc.style, gsc.count from public.get_style_counts(p_user_id) gsc
  ),
  all_styles as (
    select s.style, s.priority, coalesce(c.count, 0) as cnt
    from (values
      ('funny'::public.answer_style,   1),
      ('honest'::public.answer_style,  2),
      ('brave'::public.answer_style,   3),
      ('empathy'::public.answer_style, 4)
    ) as s(style, priority)
    left join counts c on c.style = s.style
  ),
  best as (
    -- Strict-max with ties broken toward the lower STYLE_ORDER priority —
    -- mirrors dominantStyleFromCounts's `c > bestCount` (never `>=`)
    -- exactly, so an all-zero count set (or a tie resolved by
    -- iteration order) reproduces the same result as the client.
    select style, cnt from all_styles order by cnt desc, priority asc limit 1
  )
  select
    case when b.cnt > 0 then b.style else null end,
    case
      when b.cnt >= 100 then 5
      when b.cnt >= 50  then 4
      when b.cnt >= 25  then 3
      when b.cnt >= 10  then 2
      else 1
    end
  from best b;
$$;

revoke all on function public.compute_dominant_style_and_stage(uuid) from public;
grant execute on function public.compute_dominant_style_and_stage(uuid) to authenticated;

-- ============================================================
-- 6. check_and_record_companion_evolution — the diff-and-record step.
--    Row-locked (`for update`) so two concurrent calls for the SAME user
--    (e.g. two different reactors reacting to two of their answers at
--    nearly the same moment) can never both read the same "previous"
--    state and both record/notify the same evolution twice (spec section
--    6: "keine doppelte Evolution Notification"). The seed insert uses
--    ON CONFLICT DO NOTHING for the same reason — two concurrent
--    first-ever checks for a brand-new user can't both try to insert the
--    row.
-- ============================================================
create or replace function public.check_and_record_companion_evolution(p_user_id uuid)
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_new_style           public.answer_style;
  v_new_stage           integer;
  v_prev_style          public.answer_style;
  v_prev_stage          integer;
  v_is_companion_change boolean;
begin
  insert into public.companion_state (user_id, style, stage)
  values (p_user_id, null, 1)
  on conflict (user_id) do nothing;

  select style, stage into v_prev_style, v_prev_stage
  from public.companion_state
  where user_id = p_user_id
  for update;

  select out_style, out_stage into v_new_style, v_new_stage
  from public.compute_dominant_style_and_stage(p_user_id);

  -- Nothing changed — nothing to record. Covers both "no-op re-check"
  -- and the (expected) common case where a reaction landed on a style
  -- that already wasn't/isn't dominant.
  if v_prev_style is not distinct from v_new_style and v_prev_stage is not distinct from v_new_stage then
    return;
  end if;

  v_is_companion_change :=
    v_prev_style is not null and v_new_style is not null and v_prev_style is distinct from v_new_style;

  -- Regression guard: the trigger only fires on INSERT/UPDATE OF emoji
  -- (never DELETE) specifically so a removed reaction can't read as
  -- "progress" — but an emoji SWITCH can still regress the SAME style's
  -- count (e.g. funny=10/stage 2, then a switch moves one point away to
  -- brave: funny=9/stage 1 — dominant style unchanged, stage dropped).
  -- Same style, lower stage = a downgrade, not an evolution: update the
  -- tracked state so future diffs are still correct, but record/notify
  -- nothing — never celebrate getting worse.
  if not v_is_companion_change and v_new_stage < coalesce(v_prev_stage, 1) then
    update public.companion_state
    set style = v_new_style, stage = v_new_stage, updated_at = now()
    where user_id = p_user_id;
    return;
  end if;

  insert into public.companion_evolutions
    (user_id, previous_style, new_style, previous_stage, new_stage, is_companion_change)
  values (p_user_id, v_prev_style, v_new_style, coalesce(v_prev_stage, 1), coalesce(v_new_stage, 1), v_is_companion_change);

  update public.companion_state
  set style = v_new_style, stage = v_new_stage, updated_at = now()
  where user_id = p_user_id;

  -- Self-actor by design: this is a "this happened to you" system event,
  -- not another user's action on your content — see this task's report
  -- for why that's not a "keine Selbst-Notifications" violation. Keeps
  -- get_notifications' `join public.users au on au.id = n.actor_user_id`
  -- intact (no nullable-actor special case needed there).
  insert into public.notifications (recipient_user_id, actor_user_id, type)
  values (p_user_id, p_user_id, 'evolution');
end;
$$;

revoke all on function public.check_and_record_companion_evolution(uuid) from public;
grant execute on function public.check_and_record_companion_evolution(uuid) to authenticated;

-- ============================================================
-- 7. on_reaction_change_check_evolution — a TRIGGER on public.reactions,
--    not an edit to toggle_reaction itself.
--
--    Why a trigger and not a toggle_reaction edit: every other
--    notification in this schema (follow/comment/reaction/
--    profile_question_answer) is created by an AFTER INSERT trigger on
--    the table the action itself writes to, never by editing the RPC
--    that performs the action. Editing toggle_reaction here would make
--    THIS file the newest whole-body authority on that function — exactly
--    the pattern that silently dropped reaction_companion_migration.sql's
--    reaction_received branch when award_xp_event_consolidated.sql redid
--    that function's body from an older copy (see
--    reaction_xp_regression_fix.sql). A trigger needs none of
--    toggle_reaction's own logic reproduced, so it can't drift from it.
--
--    Fires on INSERT (a brand-new reaction) and on UPDATE OF emoji (a
--    switch — toggle_reaction's own UPDATE branch) — both are cases where
--    per-style counts can move enough to change the dominant style/stage.
--    Deliberately NOT on DELETE (a plain removal): per this task's own
--    framing ("Companion entwickelt sich" / "erreicht"), evolution is a
--    forward-progress signal, not something a removed reaction should be
--    able to "undo" into a celebratory notification.
--
--    Exception-wrapped: this is additive telemetry riding on top of an
--    already-shipped, load-bearing mechanic. A trigger raising rolls back
--    its whole transaction exactly like a nested function call would —
--    any failure here (a stale constraint, an unexpected null, anything)
--    must never be able to undo the reaction insert/update itself. See
--    reaction_xp_regression_fix.sql for the concrete incident this
--    guards against.
-- ============================================================
create or replace function public.on_reaction_change_check_evolution()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_author_id uuid;
begin
  -- The ENTIRE body is inside this exception block, not just the
  -- check_and_record_companion_evolution call — the answers lookup right
  -- below can fail too (lock contention, anything unexpected), and that
  -- failure must roll back this evolution-tracking layer alone, never the
  -- reaction insert/update it's riding on top of. See this function's own
  -- header comment for the incident this guards against.
  begin
    select a.user_id into v_author_id from public.answers a where a.id = new.answer_id;

    -- Guest answer (no account to track a companion for) — nothing to do.
    if v_author_id is not null then
      perform public.check_and_record_companion_evolution(v_author_id);
    end if;
  exception when others then
    null;
  end;

  return new;
end;
$$;

drop trigger if exists on_reaction_change_check_evolution on public.reactions;
create trigger on_reaction_change_check_evolution
  after insert or update of emoji on public.reactions
  for each row execute procedure public.on_reaction_change_check_evolution();

-- ============================================================
-- 8. Client-facing evolution surface — get_pending_companion_evolution
--    (the single most recent uncelebrated event, if any) and
--    mark_companion_evolutions_celebrated (clears the whole backlog at
--    once). Only ever the CALLER's own rows (auth.uid()), matching
--    companion_evolutions_select_own above.
-- ============================================================
create or replace function public.get_pending_companion_evolution()
returns table (
  id                  uuid,
  previous_style      public.answer_style,
  new_style           public.answer_style,
  previous_stage      integer,
  new_stage           integer,
  is_companion_change boolean,
  created_at          timestamptz
)
language sql stable security definer
set search_path = public, pg_temp
as $$
  select e.id, e.previous_style, e.new_style, e.previous_stage, e.new_stage, e.is_companion_change, e.created_at
  from public.companion_evolutions e
  where e.user_id = auth.uid() and e.celebrated_at is null
  order by e.created_at desc
  limit 1;
$$;

revoke all on function public.get_pending_companion_evolution() from public;
grant execute on function public.get_pending_companion_evolution() to authenticated;

create or replace function public.mark_companion_evolutions_celebrated()
returns void language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  update public.companion_evolutions
  set celebrated_at = now()
  where user_id = auth.uid() and celebrated_at is null;
end;
$$;

revoke all on function public.mark_companion_evolutions_celebrated() from public;
grant execute on function public.mark_companion_evolutions_celebrated() to authenticated;

-- ============================================================
-- Manual verification — run immediately after the block above, as its own
-- statement, same discipline as profile_daily_question.sql's own
-- end-of-file check.
-- ============================================================
select
  (select count(*) from pg_constraint where conrelid = 'public.notifications'::regclass
    and contype = 'c' and pg_get_constraintdef(oid) ilike '%comment_reaction%'
    and pg_get_constraintdef(oid) ilike '%evolution%'
  ) as notifications_constraint_count, -- expect 1
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in
    ('toggle_comment_reaction','get_comment_reactions','compute_dominant_style_and_stage',
     'check_and_record_companion_evolution','get_pending_companion_evolution',
     'mark_companion_evolutions_celebrated')
  ) as rpc_count, -- expect 6
  (select count(*) from pg_trigger where tgrelid = 'public.comment_reactions'::regclass
    and tgname = 'on_comment_reaction_insert_notify'
  ) as comment_reaction_trigger_count, -- expect 1
  (select count(*) from pg_trigger where tgrelid = 'public.reactions'::regclass
    and tgname = 'on_reaction_change_check_evolution'
  ) as evolution_trigger_count; -- expect 1

-- ============================================================
-- Manual verification, part 2 — POSITIVE checks, not just "the objects
-- exist." The trigger above is exception-wrapped specifically so a
-- partial/failed run of this file (a paste that dies partway through —
-- see profile_daily_question.sql's own header for the exact incident)
-- degrades SILENTLY: reactions keep working, but zero evolutions ever
-- get recorded and nothing surfaces that fact. Run these as a real
-- authenticated user (not just as the SQL-editor's own role) after the
-- block above:
--
-- 1. Nested SECURITY DEFINER call chain actually resolves —
--    compute_dominant_style_and_stage (definer) calls get_style_counts
--    (also definer); same "verify end-to-end, don't assume from reading
--    the code" caution comments.sql's post_comment gives its own nested
--    definer call to check_and_increment_rate_limit:
--      select * from public.compute_dominant_style_and_stage('<a real user id with reactions>');
--    Expect a row back, not a permission error.
--
-- 2. An evolution actually gets recorded end-to-end (proves the
--    exception wrapper ISN'T silently swallowing a broken constraint):
--    react to someone else's answer with a fresh account/style
--    combination that should cross a threshold, then:
--      select * from public.companion_evolutions order by created_at desc limit 5;
--      select * from public.notifications where type = 'evolution' order by created_at desc limit 5;
--    Both must show the new row. If reactions still work but these stay
--    empty, the trigger's exception handler is catching a real failure
--    (most likely: this file didn't fully apply) — re-run this file in
--    full before assuming the feature itself is broken.
