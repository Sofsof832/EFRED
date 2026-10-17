-- M2-Startbestand · ERGÄNZUNG: read-only Zuordnung der 6 Ersatzkandidaten zu Production
-- (Slot 1 Nr. 11, 12, 20, 24 · Slot 2 Nr. 19 · Slot 3 Nr. 7; nr = ersetzte Position).
-- Prüflogik identisch mit m2_start_mapping_query.sql; nur dieser Kopf und der values-Block unterscheiden sich.
-- Eine Anweisung, liest nur. NICHT Teil einer Migration. Ergebnis: eine Zeile je Kandidat.
-- mapping: OK | NOT FOUND | AMBIGUOUS | ID DIFFERS | VALUES DIFFER | ALREADY APPROVED | STATUS BLOCKED — nur OK darf in M2.
-- Erstfreigabe: OK nur bei today_status = 'unreviewed'. 'approved' → ALREADY APPROVED (nicht erneut setzen),
-- 'rejected' oder jeder andere Wert → STATUS BLOCKED (nicht freigeben).
-- Fingerabdruck = md5(lower(btrim(regexp_replace(text, '\s+', ' ', 'g')))) wie in question_content_audit_precheck.sql.
with cand(slot, nr, repo_id, fp, exp_type, exp_category, exp_tier, fp_en, fp_ar) as (
  values
    (1, 11, '86924b48-5cf1-40c4-9d2b-44fafa8f9bc7'::uuid, '4d585a8edb4e7ccfe60172b3a3dde508', 'persuade', 'general', 'standard', '9fa0717734ce1193225da9ac91fd350d', '24a518a7bb57cfdfe849df364648ef72'),
    (1, 12, '5bb354a9-71e5-441d-86ae-aab67dba93b4'::uuid, 'cde33468255bc06fc619a26f0482d2d0', 'hot_take', 'general', 'standard', '3280b07c954c052022c911bbcab815f1', '7493b14c9bbde8e2685e14b1fb9f9c4a'),
    (1, 20, '0a7193ed-b660-4fa7-bc68-bd3ad7e3ae7d'::uuid, '4a47657c0d88c2abcae764b3a5e0833b', 'dilemma', 'general', 'standard', 'acb32f48bb9c00ef061a73b574c1bb30', 'f17c2a69d6059bff9999dbc154f65f16'),
    (1, 24, '8da28150-3807-4306-ac0e-86925982686b'::uuid, 'fee734e546bd5105115eccb3be60b7c3', 'prediction', 'general', 'standard', '87c8b4463b7f820b78d4b99dc14a4003', '83ab7dcb9a170435cfa9cfd48056b121'),
    (2, 19, null::uuid, 'cc66e9e938f851758e2bed897cf07f1c', 'hypothetical', 'general', 'standard', '7d1d61735514eb9a864ab48ba38dad32', '87c15da0586faece451a1f13938148dc'),
    (3, 7, '6953341b-da94-40cf-aafe-e58c134331c5'::uuid, '863c7361df2f88a7dba6a6d8cd358e5d', 'memory', 'general', 'standard', '2407074aa7a483093c898451904ad722', '5c0e818363a1d0a535a914d64ed8de41')
),
slot_types(slot, qtype) as (
  values (1, 'hot_take'), (1, 'judgment'), (1, 'dilemma'), (1, 'persuade'), (1, 'prediction'), (2, 'hypothetical'), (2, 'superlative'), (2, 'perspective'), (3, 'confession'), (3, 'memory')
),
live as (
  select q.id, to_jsonb(q) as j, md5(lower(btrim(regexp_replace(q.text_de, '\s+', ' ', 'g')))) as fp
  from public.questions q
),
hits as (
  select c.slot, c.nr, count(l.id) as n, (array_agg(l.id order by l.id))[1] as one_id,
         string_agg(l.id::text, ',' order by l.id) as live_ids
  from cand c left join live l on l.fp = c.fp
  group by c.slot, c.nr
),
chk as (
  select c.*, h.n, h.live_ids, h.one_id, l.j,
         exists (select 1 from live l2 where l2.id = c.repo_id) as repo_id_exists,
         array_remove(array[
           case when coalesce(l.j->>'question_type','') <> coalesce(c.exp_type,'') then 'Typ=' || coalesce(l.j->>'question_type','NULL') end,
           case when not exists (select 1 from slot_types st where st.slot = c.slot and st.qtype = l.j->>'question_type') then 'Typ nicht in Slot ' || c.slot end,
           case when coalesce(l.j->>'category','') <> coalesce(c.exp_category,'') then 'Kategorie=' || coalesce(l.j->>'category','NULL') end,
           case when coalesce(l.j->>'tier','') <> coalesce(c.exp_tier,'') then 'Tier=' || coalesce(l.j->>'tier','NULL') end,
           case when coalesce(l.j->>'is_active','') <> 'true' then 'inaktiv' end,
           case when l.j->>'tier' = 'adult' then '2A: adult' end,
           case when l.j->>'category' like 'couple_%' or l.j->>'category' like 'impostor%' then '2A: Couple/Impostor' end,
           case when l.j->>'category' in ('profile','community','debate') then '2A: Kategorie ' || (l.j->>'category') end,
           case when l.j->>'profile_owner_id' is not null then '2A: profile_owner_id' end,
           case when l.j->>'submitted_by_user_id' is not null then '2A: submitted_by_user_id' end,
           case when not (l.j ? 'today_status') then 'today_status fehlt (M1?)' end,
           case when coalesce(btrim(l.j->>'text_en'),'') = '' then 'EN fehlt'
                when md5(lower(btrim(regexp_replace(l.j->>'text_en', '\s+', ' ', 'g')))) <> c.fp_en then 'EN weicht ab' end,
           case when coalesce(btrim(l.j->>'text_ar'),'') = '' then 'AR fehlt'
                when md5(lower(btrim(regexp_replace(l.j->>'text_ar', '\s+', ' ', 'g')))) <> c.fp_ar then 'AR weicht ab' end
         ], null) as diffs
  from cand c
  join hits h on h.slot = c.slot and h.nr = c.nr
  left join live l on l.id = h.one_id and h.n = 1
),
res as (
  select slot, nr,
         case when n = 0 then 'NOT FOUND'
              when n > 1 then 'AMBIGUOUS'
              when repo_id is not null and one_id <> repo_id then 'ID DIFFERS'
              when cardinality(diffs) > 0 then 'VALUES DIFFER'
              when j->>'today_status' = 'approved' then 'ALREADY APPROVED'
              when j->>'today_status' is distinct from 'unreviewed' then 'STATUS BLOCKED'
              else 'OK' end as mapping,
         case when n = 1 then one_id end as live_id,
         j->>'question_type' as live_type, j->>'category' as live_category, j->>'tier' as live_tier,
         j->>'is_active' as live_active, j->>'today_status' as live_today_status,
         concat_ws(' | ',
           case when n > 1 then n || ' Treffer: ' || live_ids end,
           case when n = 0 and repo_id is not null and repo_id_exists then 'Repo-ID live vorhanden, DE-Text abweichend' end,
           case when n = 0 and repo_id is not null and not repo_id_exists then 'Repo-ID live nicht vorhanden' end,
           case when repo_id is not null and n = 1 and one_id <> repo_id then 'Repo-ID ' || repo_id end,
           case when cardinality(diffs) > 0 then array_to_string(diffs, ', ') end) as detail,
         j->>'text_de' as live_text_de
  from chk
)
select slot, nr, mapping, live_id, live_type, live_category, live_tier, live_active, live_today_status,
       count(*) filter (where mapping = 'OK') over (partition by slot) as slot_ok,
       detail, live_text_de
from res
order by slot, nr;
