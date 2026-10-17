// Local test for today_approval_m2_batch1.sql, its precheck and rollback (PGlite).
//
//   node supabase/sql/tests/local/today_approval_m2_batch1.test.mjs
//
// Stub with Supabase-like roles and the REAL M1 (today_approval_m1.sql, incl.
// the questions_today_status_guard trigger and admin_set_today_status) and
// is_admin() (admin_setup.sql). The 90 candidates are seeded from the
// curation docs (texts) and the M2 values block (type/category/tier/IDs),
// plus the 6 replaced originals and Block-2A / noise rows that must never be
// approved. Every abort scenario must leave the table byte-identical.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const sqlDir = join(here, "..", "..");
const docs = join(here, "..", "..", "..", "..", "docs", "today_curation");
const read = (f) => readFileSync(join(sqlDir, f), "utf8");
const readDoc = (f) => readFileSync(join(docs, f), "utf8");
const fnFrom = (src, start) => {
  const a = src.indexOf(start);
  if (a < 0) throw new Error(`${start} not found`);
  return src.slice(a, src.indexOf("$$;", src.indexOf("as $$", a) + 5) + 3);
};
const M1 = read("today_approval_m1.sql");
const M2 = read("today_approval_m2_batch1.sql");
const PRE = read("today_approval_m2_batch1_precheck.sql");
const RB = read("today_approval_m2_batch1_rollback.sql");
const IS_ADMIN = fnFrom(read("admin_setup.sql"), "create or replace function public.is_admin()");
const NOTE = "M2 batch1: redaktionelle Today-Freigabe (Startbestand, 30 je Slot)";
const ADMIN = "00000000-0000-0000-0000-00000000ad01";
const USER = "00000000-0000-0000-0000-00000000a001";
const REPL_IDS = {
  "1-11": "86924b48-5cf1-40c4-9d2b-44fafa8f9bc7", "1-12": "5bb354a9-71e5-441d-86ae-aab67dba93b4",
  "1-20": "0a7193ed-b660-4fa7-bc68-bd3ad7e3ae7d", "1-24": "8da28150-3807-4306-ac0e-86925982686b",
  "2-19": "68146dff-5440-4f3d-b68c-bb104be17bf0", "3-7": "6953341b-da94-40cf-aafe-e58c134331c5",
};
const SLOT_TYPES = { 1: ["hot_take", "judgment", "dilemma", "persuade", "prediction"], 2: ["hypothetical", "superlative", "perspective"], 3: ["confession", "memory"] };

let failures = 0;
const check = (c, m) => { if (c) console.log("  ok   " + m); else { failures++; console.log("  FAIL " + m); } };

// ── candidate data ──
const unq = (v) => (v === "null" ? null : v.slice(1, -1));
const RX = /\((\d), (\d+), (null::uuid|'[^']+'::uuid), '([0-9a-f]{32})', ('[^']*'|null), ('[^']*'|null), ('[^']*'|null), '([0-9a-f]{32})', '([0-9a-f]{32})'\)/g;
const parse = (src) => [...src.matchAll(RX)].map((m) => ({ slot: +m[1], nr: +m[2], id: m[3].startsWith("null") ? null : m[3].slice(1, 37),
  fp: m[4], type: unq(m[5]), category: unq(m[6]), tier: unq(m[7]), fp_en: m[8], fp_ar: m[9], key: `${m[1]}-${m[2]}` }));
// the candidate rows following `start` (M2 ends them with ";", the precheck with ")")
const valuesBlock = (src, start) => {
  const lines = src.slice(src.indexOf("values\n", src.indexOf(start)) + 7).split("\n");
  const out = [];
  for (const l of lines) { if (!l.startsWith("    (")) break; out.push(l); }
  return out.join("\n").replace(/;$/, "");
};
const cand = parse(valuesBlock(M2, "insert into m2b1_cand"));
const docMain = parse(readDoc("m2_start_mapping_query.sql"));
const docRepl = parse(readDoc("m2_start_replacement_query.sql"));
const cells = (line) => line.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const textOf = new Map(); // "slot-nr" → texts of the ORIGINAL start list
{
  let slot = 0;
  for (const line of readDoc("m2_start_candidates.md").split(/\r?\n/)) {
    const h = line.match(/^## Slot (\d)/);
    if (/^## /.test(line)) slot = h ? +h[1] : 0;
    const m = line.match(/^\| (\d+) \|/);
    if (m && slot) { const c = cells(line); textOf.set(`${slot}-${m[1]}`, { text_de: c[5], text_en: c[6], text_ar: c[7] }); }
  }
}
const replText = new Map();
for (const line of readDoc("m2_start_replacements.md").split(/\r?\n/)) {
  const m = line.match(/^\| (\d) \| (\d+) \|/);
  if (m) { const c = cells(line); replText.set(`${m[1]}-${m[2]}`, { text_de: c[4], text_en: c[5], text_ar: c[6] }); }
}

console.log("Static checks:");
{
  check(cand.length === 90 && new Set(cand.map((c) => c.fp)).size === 90 && new Set(cand.map((c) => c.key)).size === 90, "M2: 90 distinct candidates");
  check([1, 2, 3].every((s) => cand.filter((c) => c.slot === s).length === 30), "M2: 30 per slot");
  check(cand.every((c) => SLOT_TYPES[c.slot].includes(c.type)), "M2: every expected type belongs to its slot group");
  const expect = [...docMain.filter((c) => !(c.key in REPL_IDS)), ...docRepl];
  const sig = (c) => [c.key, c.fp, c.type, c.category, c.tier, c.fp_en, c.fp_ar].join("|");
  check(JSON.stringify(expect.map(sig).sort()) === JSON.stringify(cand.map(sig).sort()),
    "M2 set = 84 kept from m2_start_mapping_query.sql + 6 from m2_start_replacement_query.sql (same fingerprints/type/category/tier)");
  check(Object.entries(REPL_IDS).every(([k, id]) => cand.find((c) => c.key === k).id === id), "M2: the 6 confirmed replacement IDs are pinned");
  check(docMain.filter((c) => c.id && !(c.key in REPL_IDS)).every((c) => cand.find((x) => x.key === c.key).id === c.id), "M2: fixed seed IDs of the 84 are pinned");
  check(valuesBlock(M2, "insert into m2b1_cand") === valuesBlock(PRE, "cand("), "precheck and M2 use the identical values block");
  const body = PRE.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''");
  check(body.split(";").map((s) => s.trim()).filter(Boolean).length === 1, "precheck: exactly one statement");
  const bad = body.match(/\b(insert|update|delete|merge|alter|create|drop|grant|revoke|truncate|copy|vacuum|comment|lock|set|reset|do|call|refresh|notify)\b/gi);
  check(!bad, `precheck: no write/DDL/session keyword (${bad ? [...new Set(bad)].join(",") : "none"})`);
  const code = M2.replace(/--[^\n]*/g, "");
  const updates = [...code.matchAll(/\bupdate\s+([\w.]+)[\s\S]*?\bset\b([\s\S]*?)\bfrom\b/gi)];
  check(updates.length === 1 && updates[0][1] === "public.questions", "M2: exactly one UPDATE, on public.questions");
  const setCols = updates[0][2].replace(/'(?:[^']|'')*'/g, "''").split(",").map((s) => s.trim().split(/\s*=/)[0]);
  check(setCols.length === 4 && setCols.every((c) => /^today_(status|reviewed_at|reviewed_by|review_note)$/.test(c)), `M2: UPDATE writes only today_* (${setCols.join(", ")})`);
  check(/where q\.id = r\.live_id\s+and q\.today_status = 'unreviewed'/.test(code), "M2: only 'unreviewed' rows are updated");
  check(!/_pick_daily_fallback_candidate|ensure_daily_questions|admin_set_daily|is_new\s*=|is_active\s*=/i.test(code), "M2: no picker/ensure/admin-daily call, no is_new/is_active write");
  check(/^update public\.questions\s+set today_status = 'unreviewed',\s+today_reviewed_at = null,\s+today_reviewed_by = null,\s+today_review_note = null\s+where today_status = 'approved'\s+and today_review_note = '[^']+';/m.test(RB)
    && RB.includes(NOTE) && M2.includes(NOTE), "rollback: only today_* reset, only rows carrying the M2 note");
}

// ── seeded database ──
const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable
  as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create type public.question_type as enum ('hypothetical','confession','memory','dilemma','hot_take','prediction','persuade','superlative','judgment','perspective');
create type public.question_tier as enum ('junior','standard','adult');
create table public.admin_flags (user_id uuid primary key, is_admin boolean not null default false);
insert into public.admin_flags values ('${ADMIN}', true);
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  text_de text not null, text_ar text not null, text_en text,
  tier public.question_tier not null default 'standard', category text not null default 'general',
  is_active boolean not null default true, is_daily boolean not null default false,
  daily_date date, daily_slot smallint, source text,
  question_type public.question_type not null default 'hypothetical',
  is_new boolean not null default false, is_reviewed boolean not null default false,
  profile_owner_id uuid, submitted_by_user_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz default now());
alter table public.questions enable row level security;
create policy questions_select_public on public.questions for select using (true);
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.questions to anon, authenticated;
create or replace function public.handle_updated_at() returns trigger language plpgsql as $f$ begin new.updated_at = now(); return new; end $f$;
create trigger questions_updated_at before update on public.questions for each row execute procedure handle_updated_at();
`;
const ins = async (db, r) => {
  const cols = Object.keys(r);
  await db.query(`insert into public.questions (${cols.join(",")}) values (${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((k) => r[k]));
};
async function fresh({ withM1 = true } = {}) {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(IS_ADMIN);
  if (withM1) await db.exec(M1);
  const ids = {};
  for (const [i, c] of cand.entries()) {
    const t = c.key in REPL_IDS ? replText.get(c.key) : textOf.get(c.key);
    ids[c.key] = c.id ?? randomUUID();
    await ins(db, { id: ids[c.key], ...t, question_type: c.type, category: c.category, tier: c.tier, is_new: i % 3 === 0 });
  }
  // the 6 replaced originals (must stay unreviewed), random IDs
  for (const k of Object.keys(REPL_IDS)) {
    const o = docMain.find((c) => c.key === k);
    await ins(db, { ...textOf.get(k), question_type: o.type, category: o.category, tier: o.tier });
  }
  // noise / Block-2A rows that must never be approved
  await ins(db, { text_de: "Couple-Frage?", text_en: "c?", text_ar: "ج؟", question_type: "hot_take", category: "couple_icebreaker" });
  await ins(db, { text_de: "Adult-Frage?", text_en: "a?", text_ar: "ب؟", question_type: "dilemma", tier: "adult", category: "debate" });
  await ins(db, { text_de: "Profilfrage?", text_en: "p?", text_ar: "د؟", question_type: "hypothetical", profile_owner_id: USER });
  return { db, ids };
}
// sanity: seeded texts reproduce the fingerprints of the M2 values block
{
  const { db, ids } = await fresh();
  const fps = (await db.query(`select id, md5(lower(btrim(regexp_replace(text_de, '\\s+', ' ', 'g')))) d,
    md5(lower(btrim(regexp_replace(text_en, '\\s+', ' ', 'g')))) e, md5(lower(btrim(regexp_replace(text_ar, '\\s+', ' ', 'g')))) a from public.questions`)).rows;
  const byId = new Map(fps.map((r) => [r.id, r]));
  check(cand.every((c) => { const r = byId.get(ids[c.key]); return r.d === c.fp && r.e === c.fp_en && r.a === c.fp_ar; }),
    "seed: doc texts reproduce all 90 DE/EN/AR fingerprints");
  await db.close();
}

const snap = async (db, withUpdated = false) => JSON.stringify((await db.query(
  `select * from public.questions order by id`)).rows.map((r) => { if (!withUpdated) delete r.updated_at; return r; }));
const nonToday = async (db) => JSON.stringify((await db.query(
  `select id, text_de, text_en, text_ar, tier, category, is_active, is_daily, daily_date, daily_slot, source, question_type, is_new, is_reviewed,
          profile_owner_id, submitted_by_user_id, created_at from public.questions order by id`)).rows);
const runM2 = async (db) => { try { await db.exec(M2); return null; } catch (e) { return e; } };
const pre = async (db) => {
  await db.exec("begin transaction read only");
  try { return (await db.query(PRE)).rows; } finally { await db.exec("rollback"); }
};
const row = (rows, nr) => rows.find((r) => r.nr === nr);
const statusOf = async (db, id) => (await db.query(`select today_status s, today_reviewed_at at, today_reviewed_by by, today_review_note note from public.questions where id = $1`, [id])).rows[0];
async function as(db, role, uid, sql, p = []) {
  await db.exec(`set role ${role}; select set_config('test.uid', '${uid ?? ""}', false);`);
  try { await db.query(sql, p); return null; } catch (e) { return e; } finally { await db.exec(`reset role; select set_config('test.uid', '', false);`); }
}

console.log("Happy path:");
{
  const { db, ids } = await fresh();
  const p0 = await pre(db);
  check(p0.length === 10 && p0.filter((r) => r.nr <= 7).every((r) => r.status === "PASS"), "precheck before: checks 0–7 PASS (read-only transaction)");
  check(row(p0, 9).status === "PASS" && /^GO/.test(row(p0, 9).detail), "precheck before: verdict GO");
  check(/to approve \(unreviewed\): 90 \[slot 1: 30, slot 2: 30, slot 3: 30\]; already approved \(left unchanged\): 0/.test(row(p0, 7).detail), `precheck before: 90 to approve, 30/30/30 (${row(p0, 7).detail})`);
  check(/slot 1: 0, slot 2: 0, slot 3: 0/.test(row(p0, 8).detail), "precheck before: approved Today-capable 0/0/0");
  const before = await nonToday(db);
  const e = await runM2(db);
  check(!e, `M2 runs as owner${e ? ": " + e.message : ""}`);
  const st = (await db.query(`select id, today_status, today_reviewed_at, today_reviewed_by, today_review_note from public.questions`)).rows;
  const candIds = new Set(Object.values(ids));
  const mine = st.filter((r) => candIds.has(r.id));
  check(mine.length === 90 && mine.every((r) => r.today_status === "approved" && r.today_review_note === NOTE && r.today_reviewed_at && r.today_reviewed_by === null),
    "M2: all 90 approved with note, reviewed_at set, reviewed_by NULL");
  check(st.filter((r) => !candIds.has(r.id)).every((r) => r.today_status === "unreviewed" && !r.today_review_note), "M2: replaced originals and 2A/noise rows stay unreviewed");
  check((await nonToday(db)) === before, "M2: no text/type/category/tier/is_active/is_new/daily column changed");
  const bySlot = (await db.query(`select question_type::text t, count(*)::int n from public.questions where today_status = 'approved' group by 1`)).rows;
  const slotN = (s) => bySlot.filter((r) => SLOT_TYPES[s].includes(r.t)).reduce((a, r) => a + r.n, 0);
  check(slotN(1) === 30 && slotN(2) === 30 && slotN(3) === 30, "M2: 30 approved per slot group");
  const s1 = await snap(db, true);
  const e2 = await runM2(db);
  check(!e2 && (await snap(db, true)) === s1, "M2 re-run: no error and no change at all (incl. reviewed_at, updated_at)");
  const p1 = await pre(db);
  check(row(p1, 9).status === "PASS" && /to approve \(unreviewed\): 0 .*already approved \(left unchanged\): 90/.test(row(p1, 7).detail), "precheck after: GO, 0 to approve, 90 already approved");
  check(/slot 1: 30, slot 2: 30, slot 3: 30/.test(row(p1, 8).detail), `precheck after: approved Today-capable 30/30/30 (${row(p1, 8).detail})`);
  // M1 trigger still works on approved rows: content change resets to unreviewed
  const anyId = ids["1-1"];
  await db.query(`update public.questions set text_en = text_en || ' (neu)' where id = $1`, [anyId]);
  const r1 = await statusOf(db, anyId);
  check(r1.s === "unreviewed" && /^auto: content changed/.test(r1.note), "M1 trigger: content change after M2 resets the approval");
  const p2 = await pre(db);
  check(row(p2, 9).status === "FAIL" && row(p2, 6).status === "FAIL", "precheck: changed EN after approval → language FAIL, NO-GO");
  await db.close();
}

console.log("Pre-approved row + rollback:");
{
  const { db, ids } = await fresh();
  const pre1 = ids["2-1"];
  check(!(await as(db, "authenticated", ADMIN, `select public.admin_set_today_status($1, 'approved', 'manuell')`, [pre1])), "admin approves one candidate via RPC before M2");
  const a0 = await statusOf(db, pre1);
  check(!(await runM2(db)), "M2 runs with one candidate already approved");
  const a1 = await statusOf(db, pre1);
  check(a1.s === "approved" && a1.note === "manuell" && a1.by === ADMIN && String(a1.at) === String(a0.at), "already approved row left untouched (note, reviewer, timestamp)");
  check((await db.query(`select count(*)::int n from public.questions where today_review_note = $1`, [NOTE])).rows[0].n === 89, "89 newly approved by M2");
  const beforeRb = await nonToday(db);
  await db.exec(RB);
  const after = (await db.query(`select today_status s, count(*)::int n from public.questions group by 1 order by 1`)).rows;
  check(JSON.stringify(after) === JSON.stringify([{ s: "approved", n: 1 }, { s: "unreviewed", n: 98 }]), `rollback: M2 rows unreviewed, admin approval kept (${JSON.stringify(after)})`);
  check((await statusOf(db, pre1)).note === "manuell", "rollback: admin-approved row keeps its note");
  check((await nonToday(db)) === beforeRb, "rollback: no non-today column changed");
  const s = await snap(db, true);
  await db.exec(RB);
  check((await snap(db, true)) === s, "rollback re-run: no change");
  check(!(await runM2(db)) && (await db.query(`select count(*)::int n from public.questions where today_status = 'approved'`)).rows[0].n === 90, "M2 after rollback: 90 approved again");
  await db.close();
}

console.log("Abort scenarios (precheck NO-GO, M2 aborts, table unchanged):");
const fixedKey = cand.find((c) => c.id && !(c.key in REPL_IDS)).key;
const fpOnly = cand.filter((c) => !c.id).map((c) => c.key);
const S = [
  ["rejected", 7, /today_status=rejected/, async (db, ids) => db.query(`update public.questions set today_status = 'rejected' where id = $1`, [ids["1-2"]])],
  ["DE text changed (not found)", 2, /NOT FOUND/, async (db, ids) => db.query(`update public.questions set text_de = text_de || ' neu' where id = $1`, [ids["2-3"]])],
  ["candidate deleted (not found)", 2, /NOT FOUND/, async (db, ids) => db.query(`delete from public.questions where id = $1`, [ids["3-4"]])],
  ["duplicate (ambiguous)", 2, /AMBIGUOUS/, async (db, ids) => db.query(`insert into public.questions (text_de, text_en, text_ar, question_type, category, tier)
      select text_de, text_en, text_ar, question_type, category, tier from public.questions where id = $1`, [ids[fpOnly[0]]])],
  ["fixed seed ID differs", 2, /ID DIFFERS/, async (db, ids) => db.query(`update public.questions set id = gen_random_uuid() where id = $1`, [ids[fixedKey]])],
  ["replacement 2/19 ID differs", 2, /S2\/19: ID DIFFERS/, async (db, ids) => db.query(`update public.questions set id = gen_random_uuid() where id = $1`, [ids["2-19"]])],
  ["inactive", 4, /inactive/, async (db, ids) => db.query(`update public.questions set is_active = false where id = $1`, [ids["1-5"]])],
  ["tier adult", 5, /2A: adult/, async (db, ids) => db.query(`update public.questions set tier = 'adult' where id = $1`, [ids["2-6"]])],
  ["tier junior (differs)", 3, /tier=junior/, async (db, ids) => db.query(`update public.questions set tier = 'junior' where id = $1`, [ids["3-6"]])],
  ["category debate", 5, /2A: category debate/, async (db, ids) => db.query(`update public.questions set category = 'debate' where id = $1`, [ids["1-7"]])],
  ["category couple_*", 5, /2A: couple\/impostor/, async (db, ids) => db.query(`update public.questions set category = 'couple_icebreaker' where id = $1`, [ids["2-7"]])],
  ["category impostor*", 5, /2A: couple\/impostor/, async (db, ids) => db.query(`update public.questions set category = 'impostor_words' where id = $1`, [ids["3-8"]])],
  ["category profile", 5, /2A: category profile/, async (db, ids) => db.query(`update public.questions set category = 'profile' where id = $1`, [ids["1-8"]])],
  ["profile_owner_id", 5, /2A: profile_owner_id/, async (db, ids) => db.query(`update public.questions set profile_owner_id = $2 where id = $1`, [ids["2-8"], USER])],
  ["submitted_by_user_id", 5, /2A: submitted_by_user_id/, async (db, ids) => db.query(`update public.questions set submitted_by_user_id = $2 where id = $1`, [ids["3-9"], USER])],
  ["type changed within slot group", 3, /question_type=/, async (db, ids) => db.query(`update public.questions set question_type = case when question_type = 'dilemma' then 'hot_take' else 'dilemma' end::public.question_type where id = $1`, [ids["1-9"]])],
  ["type changed to other slot", 3, /type not in slot 2/, async (db, ids) => db.query(`update public.questions set question_type = 'memory' where id = $1`, [ids["2-9"]])],
  ["EN changed", 6, /text_en differs/, async (db, ids) => db.query(`update public.questions set text_en = 'Something else?' where id = $1`, [ids["3-10"]])],
  ["EN missing", 6, /text_en missing/, async (db, ids) => db.query(`update public.questions set text_en = null where id = $1`, [ids["1-10"]])],
  ["AR changed", 6, /text_ar differs/, async (db, ids) => db.query(`update public.questions set text_ar = 'سؤال آخر؟' where id = $1`, [ids["2-10"]])],
  ["AR empty", 6, /text_ar missing/, async (db, ids) => db.query(`update public.questions set text_ar = '  ' where id = $1`, [ids["3-11"]])],
  ["two problems at once", 2, /2 problem\(s\)/, async (db, ids) => { await db.query(`update public.questions set today_status = 'rejected' where id = $1`, [ids["1-3"]]); await db.query(`delete from public.questions where id = $1`, [ids["3-3"]]); }],
];
for (const [name, nr, msg, mutate] of S) {
  const { db, ids } = await fresh();
  await mutate(db, ids);
  const p = await pre(db);
  const before = await snap(db, true);
  const e = await runM2(db);
  const unchanged = (await snap(db, true)) === before;
  check(row(p, nr).status === "FAIL" && row(p, 9).status === "FAIL" && e && msg.test(e.message) && /nothing changed/.test(e.message) && unchanged,
    `${name}: precheck check ${nr} FAIL + NO-GO, M2 aborts (${e ? e.message.slice(0, 90).replace(/\s+/g, " ") : "no error!"}…), nothing changed`);
  await db.close();
}
{
  const { db } = await fresh({ withM1: false });
  const p = await pre(db);
  const before = await snap(db, true);
  const e = await runM2(db);
  check(row(p, 0).status === "FAIL" && row(p, 9).status === "FAIL" && e && /M1 is not/.test(e.message) && (await snap(db, true)) === before,
    "M1 missing: precheck check 0 FAIL, M2 aborts before any change");
  await db.close();
}
{
  const { db } = await fresh();
  const before = await snap(db, true);
  const e = await as(db, "authenticated", ADMIN, M2);
  check(e && (await snap(db, true)) === before, `run as 'authenticated' (even admin): aborts, nothing changed (${e ? e.message.slice(0, 70) : "no error!"})`);
  await db.close();
}

console.log(failures ? `\n${failures} CHECK(S) FAILED` : "\nALL TODAY APPROVAL M2 BATCH1 CHECKS PASSED");
process.exit(failures ? 1 : 0);
