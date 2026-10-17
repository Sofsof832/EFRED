// Local test for supabase/sql/question_content_audit_precheck.sql (PGlite).
//
//   node supabase/sql/tests/local/question_content_audit_precheck.test.mjs
//
// Builds a production-like stub: every question from the repo seeds (read
// from the SQL files themselves, so this is the real catalogue), the live
// picker (daily_picker_exclusions.sql) and ensure_daily_questions()
// (daily_slot_groups.sql) exactly as in the repo, 3 junior questions, and
// today's 3 published questions. Then checks the precheck is a single
// read-only statement, returns the expected inventory, prints question
// texts only in checks 8/11, and turns each fault into WARNING/FAIL.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const sqlDir = join(here, "..", "..");
const read = (f) => readFileSync(join(sqlDir, f), "utf8");
const extractFn = (src, start) => {
  const a = src.indexOf(start);
  if (a < 0) throw new Error(`${start} not found`);
  return src.slice(a, src.indexOf("$$;", src.indexOf("as $$", a) + 5) + 3);
};
const PRECHECK = read("question_content_audit_precheck.sql");
const PICKER_2A = extractFn(read("daily_picker_exclusions.sql"), "create or replace function public._pick_daily_fallback_candidate(");
const PICKER_OLD = extractFn(read("new_questions_priority.sql"), "create or replace function public._pick_daily_fallback_candidate(");
const ENSURE = extractFn(read("daily_slot_groups.sql"), "create or replace function public.ensure_daily_questions()");

// Same statement splitter as the audit extraction: respects '' strings.
function statements(sql) {
  const out = []; let cur = ""; let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    if (c === "-" && sql[i + 1] === "-") { const e = sql.indexOf("\n", i); cur += sql.slice(i, e < 0 ? sql.length : e); i = e < 0 ? sql.length : e; continue; }
    if (c === "'") { let j = i + 1; for (;;) { if (sql[j] === "'" && sql[j + 1] === "'") { j += 2; continue; } if (sql[j] === "'") break; j++; } cur += sql.slice(i, j + 1); i = j + 1; continue; }
    if (c === "$") { const m = sql.slice(i).match(/^\$[a-zA-Z_]*\$/); if (m) { const e = sql.indexOf(m[0], i + m[0].length); cur += sql.slice(i, e + m[0].length); i = e + m[0].length; continue; } }
    if (c === ";") { out.push(cur.trim()); cur = ""; i++; continue; }
    cur += c; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const SEED_FILES = [
  "hardcoded_questions_seed.sql", "debate_questions_seed.sql", "question_types_content.sql",
  "question_types_v2_content.sql", "personal_questions_expansion.sql", "new_questions_batch.sql",
  "couple_new_questions.sql", "impostor_pairs.sql", "impostor_pairs_revision.sql",
];
const SEED_INSERTS = SEED_FILES.flatMap((f) => statements(read(f))
  .map((s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n").trim())
  .filter((s) => /^insert\s+into\s+public\.questions\b/i.test(s)));

const STUB = `
create type public.question_type as enum ('hypothetical','confession','memory','dilemma','hot_take','prediction','persuade','superlative','judgment','perspective');
create type public.question_tier as enum ('junior','standard','adult');
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  text_de text not null, text_ar text not null, text_en text,
  tier public.question_tier not null default 'standard',
  category text not null default 'general',
  ai_generated boolean not null default true,
  is_active boolean not null default true,
  is_daily boolean not null default false,
  daily_date date, daily_slot smallint, source text,
  sub_level int,
  question_type public.question_type not null default 'hypothetical',
  is_new boolean not null default false,
  profile_owner_id uuid, submitted_by_user_id uuid,
  created_at timestamptz not null default now());
create table public.daily_question_log (question_id uuid not null references public.questions(id), daily_date date not null,
  primary key (question_id, daily_date));
create table public.answers (id uuid primary key default gen_random_uuid(), question_id uuid, text text);
`;
const SECRET_ANSWER = "SECRET_ANSWER_TEXT_should_never_appear";

async function seed(db) {
  await db.exec(STUB);
  for (const st of SEED_INSERTS) await db.exec(st);
  await db.exec(PICKER_2A);
  await db.exec(ENSURE);
  // 3 junior questions (general, slot 2 type)
  await db.exec(`insert into public.questions (text_de, text_ar, text_en, tier, question_type) values
    ('zz junior 1?', 'ar', 'en', 'junior', 'hypothetical'), ('zz junior 2?', 'ar', 'en', 'junior', 'superlative'),
    ('zz junior 3?', 'ar', 'en', 'junior', 'memory');`);
  // today's 3 published questions: older (non-new) question_types_content rows, one per slot
  await db.exec(`
    with pick as (
      select distinct on (s.slot) q.id, s.slot from public.questions q
      join (values (1, 'hot_take'), (2, 'superlative'), (3, 'memory')) s(slot, t) on q.question_type::text = s.t
      where not q.is_new and q.category = 'general' and q.tier = 'standard' and q.text_de not like 'zz%'
      order by s.slot, q.text_de)
    update public.questions q set is_daily = true, daily_slot = pick.slot, daily_date = current_date, source = 'auto'
    from pick where q.id = pick.id;
    insert into public.daily_question_log select id, current_date from public.questions where is_daily;
    insert into public.answers (text) values ('${SECRET_ANSWER}');`);
}

let failures = 0;
const check = (c, m) => { if (c) console.log("  ok   " + m); else { failures++; console.log("  FAIL " + m); } };
const run = async (db) => (await db.query(PRECHECK)).rows;
const main = (rows, nr) => rows.find((r) => r.nr === nr && r.sub === 0);
const sub = (rows, nr, s) => rows.find((r) => r.nr === nr && r.sub === s);

console.log("Static: one read-only statement");
{
  const body = PRECHECK.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''");
  const st = body.split(";").map((s) => s.trim()).filter(Boolean);
  check(st.length === 1, `exactly one statement (${st.length})`);
  const bad = body.match(/\b(insert|update|delete|merge|alter|create|drop|grant|revoke|truncate|copy|vacuum|reindex|cluster|comment|lock|set|reset|do|call|refresh|notify|query_to_xml|dblink)\b/gi);
  check(!bad, `no write/DDL/session/dynamic-SQL keyword outside comments and literals (${bad ? [...new Set(bad)].join(",") : "none"})`);
  check(!/\banswers\b/i.test(body.replace(/daily_question_log/g, "")), "never reads the answers table");
}

console.log("Production-like baseline:");
let baseline;
{
  const db = new PGlite();
  await seed(db);
  await db.exec("begin transaction read only");
  try { baseline = await run(db); } finally { await db.exec("rollback"); }
  check(true, "runs inside a READ ONLY transaction");
  for (const r of baseline.filter((r) => r.sub === 0)) console.log(`       ${String(r.nr).padStart(2)} ${r.check_name.padEnd(30)} ${r.status.padEnd(7)} ${r.detail.slice(0, 160)}`);
  const exp = { 0: "PASS", 1: "PASS", 2: "INFO", 6: "WARNING", 7: "PASS", 8: "PASS", 9: "PASS", 10: "PASS", 11: "WARNING", 12: "PASS" };
  for (const [nr, st] of Object.entries(exp)) check(main(baseline, +nr)?.status === st, `check ${nr} ${main(baseline, +nr)?.check_name} = ${st}`);
  check(/picker=daily_picker_exclusions\.sql \(Block 2A\); ensure_daily_questions=daily_slot_groups\.sql; live slot groups MATCH/.test(main(baseline, 1).detail), "check 1 identifies picker 2A + ensure daily_slot_groups, groups match");
  check(/junior=3, standard=1111, adult=0/.test(main(baseline, 6).detail), `check 6: junior 3 / standard 1111 reach Today (${main(baseline, 6).detail.slice(0, 60)})`);
  check(/Tier-0 candidates now=572\b/.test(sub(baseline, 4, 1).detail) && /=160\b/.test(sub(baseline, 4, 2).detail) && /=168\b/.test(sub(baseline, 4, 3).detail),
    "check 4: Tier-0 572 / 160 / 168 (repo is_new per slot)");
  // repo older (non-new) per slot: 122 / 38 / 54; minus today's published
  // one per slot; plus the junior questions (2 in slot 2, 1 in slot 3).
  check(/older eligible=121\b/.test(sub(baseline, 5, 1).detail) && /older eligible=39\b/.test(sub(baseline, 5, 2).detail) && /older eligible=54\b/.test(sub(baseline, 5, 3).detail),
    `check 5: older eligible slot1/2/3 (${[1, 2, 3].map((s) => sub(baseline, 5, s).detail.match(/older eligible=(\d+)/)[1]).join("/")})`);
  check(/batch signature created_at > now\(\)\+30d=900\b/.test(main(baseline, 9).detail) && /found live=1392\b/.test(main(baseline, 9).detail), "check 9: all 1392 seeds found, batch signature 900");
  check(/eligible without EN=6\b/.test(main(baseline, 11).detail), "check 11: the 6 hardcoded questions without EN");
  check(/debate=100\b/.test(main(baseline, 10).detail) && /couple=120\b/.test(main(baseline, 10).detail) && /impostor=58\b/.test(main(baseline, 10).detail), "check 10: excluded debate 100 / couple 120 / impostor 58");
  const textRows = baseline.filter((r) => ![8, 11].includes(r.nr));
  const sampleTexts = ["Was war dein größter Fehlkauf aller Zeiten?", "Wenn dein Leben ein Warnhinweis wäre", "Ist Gleichbehandlung automatisch fair?"];
  check(!textRows.some((r) => sampleTexts.some((t) => r.detail.includes(t))), "no question text outside checks 8/11");
  check(!baseline.some((r) => r.detail.includes(SECRET_ANSWER)), "no answer text anywhere");
  await db.close();
}

console.log("Faults are surfaced:");
const fault = async (label, sql, nr, status, re, subNo = 0) => {
  const db = new PGlite();
  await seed(db);
  await db.exec(sql);
  const rows = await run(db);
  const r = sub(rows, nr, subNo);
  check(r?.status === status && (!re || re.test(r.detail)), `${label} -> check ${nr}/${subNo} ${status} (${r?.status}: ${r?.detail.slice(0, 110)})`);
  await db.close();
  return rows;
};
const noNew = await fault("is_new column missing", `alter table public.questions drop column is_new`, 0, "FAIL", /missing required=is_new/);
check(sub(noNew, 4, 1).status === "WARNING", "  -> Tier-0 counts flagged (0 candidates), not silently wrong");
const twice = await fault("new_questions_batch.sql ran twice", SEED_INSERTS.find((s) => s.includes("now() + interval '1 year'")), 9, "WARNING", /signature created_at > now\(\)\+30d=1800/);
check(main(twice, 8).status === "WARNING" && /duplicate text groups=900, surplus rows=900/.test(main(twice, 8).detail), "  -> check 8 lists 900 duplicate groups");
check(twice.some((r) => r.nr === 9 && /batch:dark_humor: expected=100, found=100, live rows=200 — DUPLICATED/.test(r.detail)), "  -> per-source row says DUPLICATED");
await fault("live slot groups differ from the repo", ENSURE.replace("array['confession', 'memory']", "array['confession', 'memory', 'perspective']"), 1, "FAIL", /DIFFER from the repo/);
await fault("live picker still the pre-2A version", PICKER_OLD, 1, "WARNING", /picker=new_questions_priority\.sql \(before 2A\)/);
await fault("picker missing", `drop function public._pick_daily_fallback_candidate(date, public.question_type[])`, 1, "FAIL", /picker=MISSING/);
{
  // enum value must be committed before it can be used, hence separate exec calls
  const db = new PGlite();
  await seed(db);
  await db.exec(`alter type public.question_type add value if not exists 'story'`);
  await db.exec(`insert into public.questions (text_de, text_ar, text_en, question_type) values ('zz story?', 'ar', 'en', 'story')`);
  const rows = await run(db);
  check(main(rows, 10).status === "WARNING" && /reachable only via Tier 3\)=1/.test(main(rows, 10).detail), "an eligible question with type in no slot group -> check 10 WARNING");
  await db.close();
}
await fault("a duplicate question text", `insert into public.questions (text_de, text_ar, text_en) select text_de, text_ar, text_en from public.questions where text_de = 'Was war dein größter Fehlkauf aller Zeiten?'`,
  8, "WARNING", /duplicate text groups=1, surplus rows=1/);
{
  // Several eligible questions with NULL / empty / whitespace text_de (the
  // live column is NOT NULL in the repo schema, so this models drift).
  const db = new PGlite();
  await seed(db);
  await db.exec(`alter table public.questions alter column text_de drop not null;
    insert into public.questions (text_de, text_ar, text_en, question_type) values
      (null, 'ar', 'en', 'hypothetical'), (null, 'ar', null, 'memory'),
      ('', 'ar', 'en', 'hot_take'), ('   ', 'ar', 'en', 'confession');`);
  const rows = await run(db);
  check(main(rows, 8).status === "PASS" && /duplicate text groups=0, surplus rows=0/.test(main(rows, 8).detail),
    "2x NULL + empty + whitespace text_de -> NOT reported as duplicates (check 8 PASS)");
  check(main(rows, 12).status === "FAIL" && /without text_de=4 \(NULL=2, empty\/whitespace=2\), active=4, eligible for Today=4/.test(main(rows, 12).detail),
    `  -> check 12 FAIL, counts NULL vs empty separately (${main(rows, 12).detail.slice(0, 90)})`);
  check(rows.filter((r) => r.nr === 12 && r.sub > 0).length === 4 && rows.filter((r) => r.nr === 12 && r.sub > 0).every((r) => /^id=\S+ text_de=(NULL|empty\/whitespace) /.test(r.detail)),
    "  -> one detail row per question, by id, no text");
  check(/with a text NOT from any repo seed=3\b/.test(main(rows, 9).detail) && /without text_de \(cannot be matched, see check 12\)=4\b/.test(main(rows, 9).detail),
    "  -> check 9 counts them in their own category instead of losing them (NULL NOT IN)");
  check(rows.some((r) => r.nr === 9 && /^no text_de \(unmatchable\): category=general -> 4$/.test(r.detail)), "  -> check 9 detail row 'no text_de (unmatchable)'");
  check(rows.filter((r) => r.nr === 11 && r.sub > 0).every((r) => typeof r.detail === "string") &&
        rows.some((r) => r.nr === 11 && /text_de missing \(check 12\)/.test(r.detail)), "  -> check 11 detail stays readable for a NULL text (no NULL row)");
  check(rows.every((r) => typeof r.detail === "string" && r.detail.length > 0), "  -> no NULL detail anywhere");
  await db.close();
}
{
  // Only inactive questions with empty text -> visible, but not a Today risk.
  const db = new PGlite();
  await seed(db);
  await db.exec(`insert into public.questions (text_de, text_ar, text_en, is_active) values ('', 'ar', 'en', false), (' ', 'ar', 'en', false);`);
  const rows = await run(db);
  check(main(rows, 12).status === "WARNING" && /without text_de=2 .*active=0, eligible for Today=0/.test(main(rows, 12).detail), "2 inactive empty texts -> check 12 WARNING (not FAIL)");
  check(main(rows, 8).status === "PASS", "  -> still no duplicate group");
  await db.close();
}
await fault("nothing published today", `update public.questions set is_daily = false, daily_slot = null, daily_date = null`, 7, "WARNING", /published today=0/);
{
  const db = new PGlite();
  await seed(db);
  await db.exec(`drop table public.daily_question_log`);
  let err = null;
  try { await run(db); } catch (e) { err = e; }
  check(err && /daily_question_log/.test(err.message), "daily_question_log missing -> statement stops with a clear 'does not exist' error (documented)");
  await db.close();
}

if (failures) { console.error(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nALL QUESTION AUDIT PRECHECK CHECKS PASSED");
