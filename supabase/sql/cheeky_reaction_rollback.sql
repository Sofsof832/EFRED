-- cheeky_reaction_rollback.sql — undoes cheeky_reaction.sql (the 😈
-- reaction / companion Fanak). DRAFT — only if 😈 has to come out again.
--
-- ORDER: take 😈 out of the app first (or at the same moment) — an app that
-- still shows 😈 gets "Invalid emoji" after this and silently takes the
-- tap back. Then run this file in one go; it ends with a check table,
-- every row must say OK.
--
-- ⚠ DESTRUCTIVE for 😈 data, by necessity: the 4-emoji check can't come
-- back while 😈 rows exist, and a leftover 😈 could never be removed again
-- (toggle_reaction's guard would reject it). To see what goes, first run:
--   select count(*) from public.reactions         where emoji = '😈';
--   select count(*) from public.comment_reactions where emoji = '😈';
--
-- WHAT IT DOES:
--   1. deletes every 😈 reaction (on answers and on comments)
--   2. emoji checks back to the four emojis
--   3. reverses the live patches in toggle_reaction, toggle_comment_reaction,
--      get_style_counts and compute_dominant_style_and_stage — the same
--      patch list as cheeky_reaction.sql, applied backwards (grants stay)
--   4. get_today_reaction_stats back to its original 5-column shape and
--      grants (reaction_worldmood_and_winner.sql)
--   5. companions: whoever currently has Fanak gets their state recomputed
--      without 😈 — silently (no evolution row, no notification: a rollback
--      is not an evolution). Fanak celebrations not shown yet are marked as
--      shown, so no client tries to celebrate a companion that's gone.
--
-- WHAT IT CAN'T UNDO:
--   - the enum value 'cheeky' (Postgres can't drop a single enum value;
--     unused it does nothing — cheeky_reaction.sql can simply run again)
--   - the +2 XP each 😈 already paid its author (xp_events stores no
--     reaction reference — same limit as the XP cap note in
--     reaction_companion_migration.sql), and notifications already sent
--   - companion_evolutions history rows (a never-deleted log by design)
--
-- Idempotent: anything already undone is skipped. If a live function no
-- longer looks like cheeky_reaction.sql left it, it raises and changes
-- nothing.

begin;

-- ============================================================
-- 0. The patch list — identical to cheeky_reaction.sql's.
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
-- 1. 😈 data out (see the ⚠ note above). No DELETE trigger exists on
--    either table (only insert/update ones), so nothing else fires.
-- ============================================================
delete from public.reactions         where emoji = '😈';
delete from public.comment_reactions where emoji = '😈';

-- ============================================================
-- 2. Emoji checks back to the four emojis.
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
  check (emoji in ('😂', '🔥', '💯', '🤝'));

alter table public.comment_reactions
  add constraint comment_reactions_emoji_check
  check (emoji in ('😂', '🔥', '💯', '🤝'));

-- ============================================================
-- 3. Live patches backwards.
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
      v_hits := (length(v_def) - length(replace(v_def, p.new_text, ''))) / length(p.new_text);

      if v_hits = 0 then
        -- Not applied (any more) — fine, as long as the original is intact.
        if (length(v_def) - length(replace(v_def, p.old_text, ''))) / length(p.old_text) <> 1 then
          raise exception '% (%): weder gepatcht noch im Originalzustand — nichts geändert. Bitte pg_get_functiondef(''%''::regprocedure) schicken.',
            v_fn, p.part, v_fn;
        end if;
        continue;
      end if;

      if v_hits <> 1 then
        raise exception '% (%): Patch %x statt 1x gefunden — nichts geändert.', v_fn, p.part, v_hits;
      end if;

      v_def := replace(v_def, p.new_text, p.old_text);
      v_applied := v_applied + 1;
    end loop;

    if v_applied > 0 then
      execute v_def;
    end if;
  end loop;
end $$;

-- ============================================================
-- 4. get_today_reaction_stats exactly as in
--    reaction_worldmood_and_winner.sql.
-- ============================================================
drop function if exists public.get_today_reaction_stats();

create function public.get_today_reaction_stats()
returns table (
  funny_count     bigint,
  honest_count    bigint,
  brave_count     bigint,
  empathy_count   bigint,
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
    count(*) as total_reactions
  from public.reactions r
  join public.answers a on a.id = r.answer_id
  where a.created_at::date = current_date
    and a.is_flagged = false;
$$;

revoke all on function public.get_today_reaction_stats() from public;
grant execute on function public.get_today_reaction_stats() to authenticated;
grant execute on function public.get_today_reaction_stats() to anon;

-- ============================================================
-- 5. Companions. Compared as text, so this file also runs on a database
--    where the enum value was never added.
-- ============================================================
update public.companion_state cs
set (style, stage, updated_at) = (
  select d.out_style, d.out_stage, now()
  from public.compute_dominant_style_and_stage(cs.user_id) d
)
where cs.style::text = 'cheeky';

update public.companion_evolutions
set celebrated_at = now()
where celebrated_at is null
  and (previous_style::text = 'cheeky' or new_style::text = 'cheeky');

notify pgrst, 'reload schema';

commit;

-- ============================================================
-- 6. Check table — every row must say OK.
-- ============================================================
select nr, pruefung, case when ok then 'OK' else 'FEHLT' end as ergebnis
from (
  select 1 as nr, 'keine 😈-Reaktionen mehr (Antworten + Kommentare)'::text as pruefung,
    not exists (select 1 from public.reactions where emoji = '😈')
    and not exists (select 1 from public.comment_reactions where emoji = '😈') as ok
  union all
  select 2, 'Emoji-Checks wieder ohne 😈 (reactions + comment_reactions)',
    (select count(*) from pg_constraint con
       join pg_class rel on rel.oid = con.conrelid
       join pg_namespace nsp on nsp.oid = rel.relnamespace
      where nsp.nspname = 'public' and rel.relname in ('reactions', 'comment_reactions')
        and con.contype = 'c' and pg_get_constraintdef(con.oid) ilike '%emoji%'
        and pg_get_constraintdef(con.oid) like '%🤝%'
        and pg_get_constraintdef(con.oid) not like '%😈%') = 2
  union all
  select 2 + p.ord, p.fn || ' — ' || p.part || ' zurückgenommen',
    coalesce(strpos(pr.prosrc, p.new_text) = 0
             and (length(pr.prosrc) - length(replace(pr.prosrc, p.old_text, ''))) / length(p.old_text) = 1, false)
  from pg_temp.cheeky_patches p
  left join pg_proc pr on pr.oid = to_regprocedure(p.fn)
  union all
  select 8, 'get_today_reaction_stats: wieder ohne cheeky_count, Rechte authenticated + anon',
    coalesce(pg_get_function_result(to_regprocedure('public.get_today_reaction_stats()'))
               = 'TABLE(funny_count bigint, honest_count bigint, brave_count bigint, empathy_count bigint, total_reactions bigint)'
         and has_function_privilege('authenticated', to_regprocedure('public.get_today_reaction_stats()'), 'EXECUTE')
         and has_function_privilege('anon',          to_regprocedure('public.get_today_reaction_stats()'), 'EXECUTE'), false)
  union all
  select 9, 'kein Begleiter-Zustand mehr auf Fanak, keine offene Fanak-Feier',
    not exists (select 1 from public.companion_state where style::text = 'cheeky')
    and not exists (select 1 from public.companion_evolutions
                    where celebrated_at is null
                      and (previous_style::text = 'cheeky' or new_style::text = 'cheeky'))
) checks
order by nr;
