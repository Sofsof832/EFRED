-- cheeky_reaction.sql — STEP 3 of the 😈 rollout: the server side of the
-- fifth reaction "fies & frech" (😈 → answer_style 'cheeky' → companion
-- Fanak, the fennec fox). The one negative-playful reaction: receiving 😈
-- doesn't punish anybody, it grows the author's mischievous companion.
--
-- RUN ORDER (same as in cheeky_reaction_precheck.sql):
--   1. cheeky_reaction_precheck.sql → every row GO / GO*
--   2. cheeky_reaction_enum.sql     → ON ITS OWN first (commits 'cheeky')
--   3. this file                    → in one go; it ends with a check
--                                     table — every row must say OK
--   4. the app update that shows 😈 → to every tester promptly (⚠ below)
--
-- WHAT IT CHANGES — nothing else:
--   a. reactions + comment_reactions: emoji check 4 → 5 emojis (+ 😈).
--      The old check is looked up by definition (same as
--      reaction_companion_migration.sql does), then re-added under its
--      usual name.
--   b. toggle_reaction + toggle_comment_reaction: 😈 joins the emoji guard.
--   c. get_style_counts: 😈 counts as 'cheeky' (→ Fanak).
--   d. compute_dominant_style_and_stage: 'cheeky' joins the tie-break order
--      as 5th, mirroring STYLE_ORDER in lib/companions.ts
--      (funny, honest, brave, empathy, cheeky). Thresholds 10/25/50/100 stay.
--   b–d are patched in the LIVE definition (pg_get_functiondef → replace one
--   exact anchor text → execute), never rewritten from a repo copy: whatever
--   is live (e.g. the XP savepoint from reaction_toggle_xp_isolation.sql)
--   stays byte-for-byte, and CREATE OR REPLACE keeps owner and grants. A
--   whole-body rewrite from an older copy is exactly what once dropped the
--   reaction_received XP branch (see reaction_xp_regression_fix.sql).
--   e. get_today_reaction_stats: new column cheeky_count for the world-mood
--      bar. A return type can't change via CREATE OR REPLACE, so this one
--      is dropped and recreated — same body plus one line — with the same
--      grants as reaction_worldmood_and_winner.sql.
--
-- DELIBERATELY UNTOUCHED: award_xp_event (😈 pays the author the same +2 XP
-- as every reaction — emoji-agnostic branch, same 10-reaction cap), feed
-- ranking, notifications (push text is emoji-agnostic), answers.style /
-- pickers / party modes (the app's StyleKey stays at the four picker
-- styles — 'cheeky' only ever comes from received 😈), and comment
-- reactions still never feed companions (get_style_counts only reads
-- public.reactions).
--
-- ⚠ OLD APP BUILDS: a build without the 😈 update can't map 'cheeky' to a
-- companion. If a player on such a build gets a companion SWAP to or from
-- Fanak, opening Profile hits the app's error screen (the old
-- CompanionEvolutionOverlay calls companionForStyle('cheeky') → undefined).
-- Only updated clients can send 😈 at all — so run this, then get the
-- update to all testers promptly (eas update on their channel, or the new
-- build).
--
-- SAFETY: one transaction (begin … commit). Every step detects an
-- already-applied state and skips it, so re-running is a no-op. If a live
-- function doesn't look as expected, it raises and NOTHING is applied.
-- Undo: cheeky_reaction_rollback.sql.

begin;

-- ============================================================
-- 0. Guard: step 2 must be done — and committed in its own run.
--    (The SQL editor runs one paste as one transaction: pasted together,
--    the new enum value would exist but still be unusable.)
-- ============================================================
do $$
begin
  if not exists (
    select 1 from pg_enum e
    where e.enumtypid = 'public.answer_style'::regtype and e.enumlabel = 'cheeky'
  ) then
    raise exception 'answer_style hat noch keinen Wert cheeky — zuerst cheeky_reaction_enum.sql allein ausführen, dann diese Datei.';
  end if;

  begin
    perform 'cheeky'::public.answer_style;
  exception when sqlstate '55P04' then  -- unsafe_new_enum_value_usage
    raise exception 'cheeky wurde im selben Lauf angelegt — cheeky_reaction_enum.sql zuerst in einem eigenen Lauf ausführen, dann diese Datei.';
  end;
end $$;

-- ============================================================
-- 1. The patch list for b–d — the same list is in
--    cheeky_reaction_precheck.sql (checked) and
--    cheeky_reaction_rollback.sql (applied backwards).
--    old_text must occur exactly once in the live definition;
--    new_text already present = this patch is already applied.
-- ============================================================
drop table if exists pg_temp.cheeky_patches;
create temp table cheeky_patches (
  ord      integer,
  fn       text,
  part     text,
  old_text text,
  new_text text
);

insert into cheeky_patches (ord, fn, part, old_text, new_text) values
  (1, 'public.toggle_reaction(uuid, text)',            'Emoji-Guard',
      $e$('😂', '🔥', '💯', '🤝')$e$,
      $e$('😂', '🔥', '💯', '🤝', '😈')$e$),
  (2, 'public.toggle_comment_reaction(uuid, text)',    'Emoji-Guard',
      $e$('😂', '🔥', '💯', '🤝')$e$,
      $e$('😂', '🔥', '💯', '🤝', '😈')$e$),
  (3, 'public.get_style_counts(uuid)',                 'Emoji-Filter',
      $e$('😂', '🔥', '💯', '🤝')$e$,
      $e$('😂', '🔥', '💯', '🤝', '😈')$e$),
  (4, 'public.get_style_counts(uuid)',                 'Zuordnung 😈 → cheeky',
      $e$when '🤝' then 'empathy'::public.answer_style$e$,
      $e$when '🤝' then 'empathy'::public.answer_style$e$ || chr(10) || '      '
        || $e$when '😈' then 'cheeky'::public.answer_style$e$),
  (5, 'public.compute_dominant_style_and_stage(uuid)', 'Tie-Break-Liste',
      $e$('empathy'::public.answer_style, 4)$e$,
      $e$('empathy'::public.answer_style, 4),$e$ || chr(10) || '      '
        || $e$('cheeky'::public.answer_style,  5)$e$);

-- ============================================================
-- 2. (a) Emoji checks: 4 → 5.
-- ============================================================
do $$
declare
  v_tbl text;
  v_con text;
begin
  foreach v_tbl in array array['reactions', 'comment_reactions'] loop
    for v_con in
      select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
      where nsp.nspname = 'public'
        and rel.relname = v_tbl
        and con.contype = 'c'
        and pg_get_constraintdef(con.oid) ilike '%emoji%'
    loop
      execute format('alter table public.%I drop constraint %I', v_tbl, v_con);
    end loop;
  end loop;
end $$;

alter table public.reactions
  add constraint reactions_emoji_check
  check (emoji in ('😂', '🔥', '💯', '🤝', '😈'));

alter table public.comment_reactions
  add constraint comment_reactions_emoji_check
  check (emoji in ('😂', '🔥', '💯', '🤝', '😈'));

-- ============================================================
-- 3. (b–d) Live patches.
-- ============================================================
do $$
declare
  v_fn      text;
  v_def     text;
  v_hits    integer;
  v_applied integer;
  p         record;
begin
  for v_fn in select fn from cheeky_patches group by fn order by min(ord) loop
    v_def := pg_get_functiondef(v_fn::regprocedure);
    v_applied := 0;

    for p in select * from cheeky_patches where fn = v_fn order by ord loop
      continue when strpos(v_def, p.new_text) > 0;  -- already applied

      v_hits := (length(v_def) - length(replace(v_def, p.old_text, ''))) / length(p.old_text);
      if v_hits <> 1 then
        raise exception '% (%): Anker % %x statt 1x gefunden — nichts geändert. Bitte cheeky_reaction_precheck.sql ausführen und das Ergebnis schicken.',
          v_fn, p.part, p.old_text, v_hits;
      end if;

      v_def := replace(v_def, p.old_text, p.new_text);
      v_applied := v_applied + 1;
    end loop;

    if v_applied > 0 then
      execute v_def;
    end if;
  end loop;
end $$;

-- ============================================================
-- 4. (e) get_today_reaction_stats + cheeky_count.
--    Body = reaction_worldmood_and_winner.sql's plus the 😈 line;
--    total_reactions still counts every reaction (😈 included), so the
--    app's five shares add up to 100 %.
-- ============================================================
drop function if exists public.get_today_reaction_stats();

create function public.get_today_reaction_stats()
returns table (
  funny_count     bigint,
  honest_count    bigint,
  brave_count     bigint,
  empathy_count   bigint,
  cheeky_count    bigint,
  total_reactions bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    count(*) filter (where r.emoji = '😂') as funny_count,
    count(*) filter (where r.emoji = '💯') as honest_count,
    count(*) filter (where r.emoji = '🔥') as brave_count,
    count(*) filter (where r.emoji = '🤝') as empathy_count,
    count(*) filter (where r.emoji = '😈') as cheeky_count,
    count(*) as total_reactions
  from public.reactions r
  join public.answers a on a.id = r.answer_id
  where a.created_at::date = current_date
    and a.is_flagged = false;
$$;

revoke all on function public.get_today_reaction_stats() from public;
grant execute on function public.get_today_reaction_stats() to authenticated;
grant execute on function public.get_today_reaction_stats() to anon;

-- PostgREST: pick up the new column right away. Supabase usually reloads on
-- DDL by itself; harmless if it already did. Delivered at commit.
notify pgrst, 'reload schema';

commit;

-- ============================================================
-- 5. Check table — every row must say OK. (Read-only; row 11 calls the
--    patched functions once for a user id that can't exist, so a broken
--    body would show up here instead of silently stopping evolutions —
--    the evolution trigger swallows errors on purpose.)
-- ============================================================
select nr, pruefung, case when ok then 'OK' else 'FEHLT' end as ergebnis
from (
  select 1 as nr, 'reactions: Emoji-Check erlaubt 😈'::text as pruefung,
    exists (
      select 1 from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
      where nsp.nspname = 'public' and rel.relname = 'reactions'
        and con.contype = 'c' and pg_get_constraintdef(con.oid) like '%😈%'
    ) as ok
  union all
  select 2, 'comment_reactions: Emoji-Check erlaubt 😈',
    exists (
      select 1 from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace nsp on nsp.oid = rel.relnamespace
      where nsp.nspname = 'public' and rel.relname = 'comment_reactions'
        and con.contype = 'c' and pg_get_constraintdef(con.oid) like '%😈%'
    )
  union all
  select 2 + p.ord, p.fn || ' — ' || p.part,
    coalesce(strpos(pr.prosrc, p.new_text) > 0, false)
  from pg_temp.cheeky_patches p
  left join pg_proc pr on pr.oid = to_regprocedure(p.fn)
  union all
  select 8, 'get_today_reaction_stats: Spalte cheeky_count',
    coalesce(pg_get_function_result(to_regprocedure('public.get_today_reaction_stats()')) like '%cheeky_count%', false)
  union all
  select 9, 'Rechte: get_today_reaction_stats → authenticated + anon',
    coalesce(has_function_privilege('authenticated', to_regprocedure('public.get_today_reaction_stats()'), 'EXECUTE')
         and has_function_privilege('anon',          to_regprocedure('public.get_today_reaction_stats()'), 'EXECUTE'), false)
  union all
  select 10, 'Rechte unverändert: toggle_* → authenticated, get_style_counts → authenticated + anon',
    coalesce(has_function_privilege('authenticated', to_regprocedure('public.toggle_reaction(uuid, text)'), 'EXECUTE')
         and has_function_privilege('authenticated', to_regprocedure('public.toggle_comment_reaction(uuid, text)'), 'EXECUTE')
         and has_function_privilege('authenticated', to_regprocedure('public.get_style_counts(uuid)'), 'EXECUTE')
         and has_function_privilege('anon',          to_regprocedure('public.get_style_counts(uuid)'), 'EXECUTE'), false)
  union all
  select 11, 'Probelauf: Begleiter-Berechnung + Weltstimmung laufen fehlerfrei',
    exists (
      select 1
      from public.compute_dominant_style_and_stage('00000000-0000-0000-0000-000000000000'::uuid) d
      where d.out_style is null and d.out_stage = 1
    )
    and (select count(*) from public.get_today_reaction_stats()) = 1
) checks
order by nr;
