-- level_thresholds_align_curve.sql
--
-- Fix (2026-09-28, Reward Step 0): server and client disagree on levels.
--
-- lib/leveling.ts (the client) defines the level curve by five anchors —
-- (1,0) (2,100) (3,300) (5,800) (10,2500) — and interpolates every level in
-- between, then keeps going at the last slope (+340 XP per level past 10).
-- public.level_thresholds (the server, read by award_xp_event and
-- room-actions' close_round) only ever had rows for levels
-- 1, 2, 3, 5, 10, 20 and 50, and the lookup takes the highest row
-- <= xp — so the server skips 4, 6-9, 11-19 and 21-49 entirely.
--
-- Live effect before this file (checked 2026-09-28): players with
-- 1221-1515 XP are level 5 on the server but level 6-7 on the client.
--   - Heute's local addXP computes the client level, shows "Level 6!", then
--     the server reconcile drops it back to 5 — so the same "Level 6!"
--     fires again on EVERY answer.
--   - Profile's level ring (client curve, 800 -> 1140 for level 5) sits
--     permanently full.
--   - "Noch X XP bis Level N+1" would go negative.
--
-- FIX: make the server table follow the client curve exactly, levels
-- 1-100. The five anchors keep their values; 20 and 50 move onto the curve
-- (8000 -> 5900, 50000 -> 16100 — nobody is above level 5 today); every
-- missing level is inserted. Titles: title_de/title_ar are not read by the
-- app (rank titles come from lib/ranks.ts + lib/i18n.ts); new rows inherit
-- the title of the level below so the columns stay filled.
--
-- Then users.level is recomputed from the new table so the stored level
-- matches xp right away instead of only after that player's next XP event.
-- This raises some players by 1-2 levels; app/_layout.tsx's sync sees the
-- higher level on next app start and Heute plays the catch-up "Level N!".
-- users.xp is NOT touched.
--
-- Does NOT touch award_xp_event, toggle_reaction, room-actions, xp_events,
-- ranks (lib/ranks.ts tiers are by level number: 5/10/20/35 unchanged), or
-- anything companion-related.
--
-- Curve, identical to lib/leveling.ts's xpForLevel:
--   level 1 -> 0, level 2 -> 100, levels 3-5 -> 300 + (level-3)*250,
--   level >= 5 -> 800 + (level-5)*340
--
-- Run in the Supabase dashboard's SQL editor. Idempotent.

begin;

-- ============================================================
-- 1. Thresholds on the curve
-- ============================================================
with curve as (
  select
    l as level,
    case
      when l = 1 then 0
      when l = 2 then 100
      when l <= 5 then 300 + (l - 3) * 250
      else 800 + (l - 5) * 340
    end as xp_required
  from generate_series(1, 100) as l
)
update public.level_thresholds lt
set xp_required = c.xp_required
from curve c
where lt.level = c.level
  and lt.xp_required is distinct from c.xp_required;

with curve as (
  select
    l as level,
    case
      when l = 1 then 0
      when l = 2 then 100
      when l <= 5 then 300 + (l - 3) * 250
      else 800 + (l - 5) * 340
    end as xp_required
  from generate_series(1, 100) as l
)
insert into public.level_thresholds (level, xp_required, title_de, title_ar)
select c.level, c.xp_required, prev.title_de, prev.title_ar
from curve c
cross join lateral (
  select p.title_de, p.title_ar
  from public.level_thresholds p
  where p.level < c.level
  order by p.level desc
  limit 1
) prev
where not exists (
  select 1 from public.level_thresholds x where x.level = c.level
);

-- ============================================================
-- 2. Stored levels follow the new table (same lookup award_xp_event uses)
-- ============================================================
update public.users u
set level = coalesce((
  select lt.level
  from public.level_thresholds lt
  where lt.xp_required <= u.xp
  order by lt.xp_required desc
  limit 1
), 1)
where u.level is distinct from coalesce((
  select lt.level
  from public.level_thresholds lt
  where lt.xp_required <= u.xp
  order by lt.xp_required desc
  limit 1
), 1);

commit;

-- ============================================================
-- Verification — run after applying:
-- 1. select level, xp_required from public.level_thresholds
--    where level <= 12 order by level;
--    expect 0, 100, 300, 550, 800, 1140, 1480, 1820, 2160, 2500, 2840, 3180
-- 2. select count(*) from public.level_thresholds;          -- expect 100
-- 3. select level, xp from public.users order by xp desc limit 10;
--    e.g. 1221 XP -> level 6, 1515 XP -> level 7, 563 XP -> level 4
-- ============================================================
