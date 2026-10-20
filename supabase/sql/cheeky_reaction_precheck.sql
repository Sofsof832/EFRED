-- cheeky_reaction_precheck.sql — READ-ONLY precheck for the 😈 reaction
-- ("fies & frech" → fifth companion Fanak, answer_style 'cheeky').
-- Changes nothing: ONE single SELECT on the system catalogs, reads no table
-- data. Safe inside `begin transaction read only; … rollback;`.
--
-- RUN ORDER for the whole 😈 rollout:
--   1. this file                  → every row GO or GO*
--   2. cheeky_reaction_enum.sql   → ON ITS OWN (a new enum value must be
--                                   committed before anything can use it)
--   3. cheeky_reaction.sql        → in one go
--   4. the app update that shows 😈 — to EVERY tester promptly (old builds:
--      see the ⚠ note in cheeky_reaction.sql)
--   3 before 4 matters: until 3 is live the server rejects 😈
--   ("Invalid emoji") and the app silently takes the tap back.
--
-- WHAT IS CHECKED — exactly the spots cheeky_reaction.sql changes:
--   1    answer_style enum            gets 'cheeky' (step 2)
--   2-3  emoji check on reactions /   4 → 5 emojis; must be exactly ONE
--        comment_reactions            validated emoji check per table
--   4-7  four functions that are patched in their LIVE definition (so
--        whatever is live — e.g. the XP savepoint from
--        reaction_toggle_xp_isolation.sql — stays untouched). Each anchor
--        text below must occur exactly once, or the patch would be
--        ambiguous. The anchor list is the same one cheeky_reaction.sql and
--        cheeky_reaction_rollback.sql use.
--   8    get_today_reaction_stats     replaced in full (new column
--                                     cheeky_count) — so the live body must
--                                     equal reaction_worldmood_and_winner.sql
--                                     (whitespace ignored)
--
-- READING IT (column verdict):
--   GO     live state is exactly what cheeky_reaction.sql expects
--   GO*    already migrated — re-running cheeky_reaction.sql changes nothing
--          (row 1 shows GO* as soon as step 2 has run)
--   NO-GO  live object differs from the repo — do NOT run the migration;
--          send me this result (columns live + hinweis) first
with
patches(nr, fn, part, old_text, new_text) as (
  values
    (4, 'public.toggle_reaction(uuid, text)',            'Emoji-Guard',
        $e$('😂', '🔥', '💯', '🤝')$e$,
        $e$('😂', '🔥', '💯', '🤝', '😈')$e$),
    (5, 'public.toggle_comment_reaction(uuid, text)',    'Emoji-Guard',
        $e$('😂', '🔥', '💯', '🤝')$e$,
        $e$('😂', '🔥', '💯', '🤝', '😈')$e$),
    (6, 'public.get_style_counts(uuid)',                 'Emoji-Filter',
        $e$('😂', '🔥', '💯', '🤝')$e$,
        $e$('😂', '🔥', '💯', '🤝', '😈')$e$),
    (6, 'public.get_style_counts(uuid)',                 'Zuordnung 😈 → cheeky',
        $e$when '🤝' then 'empathy'::public.answer_style$e$,
        $e$when '🤝' then 'empathy'::public.answer_style$e$ || chr(10) || '      '
          || $e$when '😈' then 'cheeky'::public.answer_style$e$),
    (7, 'public.compute_dominant_style_and_stage(uuid)', 'Tie-Break-Liste',
        $e$('empathy'::public.answer_style, 4)$e$,
        $e$('empathy'::public.answer_style, 4),$e$ || chr(10) || '      '
          || $e$('cheeky'::public.answer_style,  5)$e$)
),
enum_row as (
  select 1 as nr,
    'public.answer_style (Enum)'::text as objekt,
    case
      when x.labels is null                                         then 'NO-GO'
      when 'cheeky' = any(x.labels)                                 then 'GO*'
      when x.labels @> array['funny', 'honest', 'brave', 'empathy'] then 'GO'
      else 'NO-GO'
    end as verdict,
    coalesce(array_to_string(x.labels, ', '), '(Typ fehlt)') as live,
    case
      when x.labels is null         then 'Enum public.answer_style fehlt'
      when 'cheeky' = any(x.labels) then 'cheeky existiert — Schritt 2 erledigt'
      else 'Schritt 2 (cheeky_reaction_enum.sql) legt cheeky an'
    end as hinweis
  from (
    select array_agg(e.enumlabel::text order by e.enumsortorder) as labels
    from pg_enum e
    where e.enumtypid = to_regtype('public.answer_style')
  ) x
),
con_rows as (
  select case t.relname when 'reactions' then 2 else 3 end as nr,
    'public.' || t.relname || ' (Emoji-Check)' as objekt,
    case
      when c.n <> 1                    then 'NO-GO'
      when c.defs like '%😈%'          then 'GO*'
      when not c.validated             then 'NO-GO'
      when c.defs like '%😂%' and c.defs like '%🔥%'
       and c.defs like '%💯%' and c.defs like '%🤝%' then 'GO'
      else 'NO-GO'
    end as verdict,
    coalesce(c.defs, '(kein Emoji-Check gefunden)') as live,
    case
      when c.n = 0          then 'Tabelle oder Emoji-Check fehlt'
      when c.n > 1          then c.n || ' Emoji-Checks — die Migration würde alle ersetzen'
      when c.defs like '%😈%' then null
      when not c.validated  then 'Check ist NOT VALID — Altdaten könnten das Neuanlegen blockieren'
    end as hinweis
  from (values ('reactions'), ('comment_reactions')) as t(relname)
  cross join lateral (
    select count(*) as n,
           string_agg(pg_get_constraintdef(con.oid), ' | ') as defs,
           coalesce(bool_and(con.convalidated), false) as validated
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = t.relname
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%emoji%'
  ) c
),
patch_eval as (
  select p.nr, p.fn, p.part,
    case
      when pr.oid is null                                   then 'fehlt'
      when strpos(pr.prosrc, p.new_text) > 0                then 'done'
      when (length(pr.prosrc) - length(replace(pr.prosrc, p.old_text, '')))
           / length(p.old_text) = 1                         then 'ready'
      else 'blocked'
    end as state,
    (length(coalesce(pr.prosrc, '')) - length(replace(coalesce(pr.prosrc, ''), p.old_text, '')))
      / length(p.old_text) as hits
  from patches p
  left join pg_proc pr on pr.oid = to_regprocedure(p.fn)
),
fn_rows as (
  select nr,
    fn as objekt,
    case
      when bool_or(state in ('fehlt', 'blocked')) then 'NO-GO'
      when bool_and(state = 'done')               then 'GO*'
      else 'GO'
    end as verdict,
    string_agg(part || ': ' || case state
                 when 'ready'   then 'Anker 1x gefunden'
                 when 'done'    then 'schon gepatcht'
                 when 'blocked' then 'Anker ' || hits || 'x gefunden (erwartet 1x)'
                 else 'Funktion fehlt'
               end, ' · ' order by part) as live,
    case
      when bool_or(state = 'fehlt')   then 'Funktion fehlt in public'
      when bool_or(state = 'blocked') then 'Live-Definition weicht vom Repo ab — nicht automatisch patchbar'
    end as hinweis
  from patch_eval
  group by nr, fn
),
stats_row as (
  select 8 as nr,
    'public.get_today_reaction_stats()'::text as objekt,
    case
      when pr.oid is null then 'NO-GO'
      when pg_get_function_result(pr.oid) like '%cheeky_count%' then 'GO*'
      when pg_get_function_result(pr.oid) = 'TABLE(funny_count bigint, honest_count bigint, brave_count bigint, empathy_count bigint, total_reactions bigint)'
       and btrim(regexp_replace(pr.prosrc, '\s+', ' ', 'g')) = btrim(regexp_replace(x.expected, '\s+', ' ', 'g'))
        then 'GO'
      else 'NO-GO'
    end as verdict,
    coalesce(pg_get_function_result(pr.oid), '(fehlt)') as live,
    case
      when pr.oid is null then 'Funktion fehlt — reaction_worldmood_and_winner.sql nicht eingespielt?'
      when pg_get_function_result(pr.oid) like '%cheeky_count%' then null
      when btrim(regexp_replace(pr.prosrc, '\s+', ' ', 'g')) <> btrim(regexp_replace(x.expected, '\s+', ' ', 'g'))
        then 'Body weicht von reaction_worldmood_and_winner.sql ab — die Migration würde ihn überschreiben'
    end as hinweis
  from (select $body$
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
$body$::text as expected) x
  left join pg_proc pr on pr.oid = to_regprocedure('public.get_today_reaction_stats()')
)
select nr, objekt, verdict, live, hinweis
from (
  select nr, objekt, verdict, live, hinweis from enum_row
  union all
  select nr, objekt, verdict, live, hinweis from con_rows
  union all
  select nr, objekt, verdict, live, hinweis from fn_rows
  union all
  select nr, objekt, verdict, live, hinweis from stats_row
) checks
order by nr;
