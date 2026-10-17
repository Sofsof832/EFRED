// Local test for docs/today_curation/m2_start_mapping_query.sql (PGlite).
//
//   node supabase/sql/tests/local/m2_start_mapping_query.test.mjs
//
// Runs the read-only M2 start-set mapping query against a synthetic
// public.questions table built from the 90 candidates themselves: texts from
// m2_start_candidates.md, expected type/category/tier from the query's own
// values block. Checks every mapping status (OK, NOT FOUND, AMBIGUOUS,
// ID DIFFERS, VALUES DIFFER, ALREADY APPROVED, STATUS BLOCKED), tolerance of
// missing optional columns, and that the query is one read-only statement.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const docs = join(here, "..", "..", "..", "..", "docs", "today_curation");
const sql = readFileSync(join(docs, "m2_start_mapping_query.sql"), "utf8");
const md = readFileSync(join(docs, "m2_start_candidates.md"), "utf8");
const byFp = new Map();
let ok = 0, fail = 0;
const expect = (name, cond, extra = "") => { if (cond) ok++; else { fail++; console.log("FAIL", name, extra); } };

async function setup({ withM1 = true, withOwner = true } = {}) {
  const db = new PGlite();
  await db.exec(`create table public.questions (id uuid primary key, text_de text, text_en text, text_ar text,
    question_type text, category text, tier text, is_active boolean, is_daily boolean
    ${withOwner ? ", profile_owner_id uuid, submitted_by_user_id uuid" : ""}
    ${withM1 ? ", today_status text not null default 'unreviewed'" : ""})`);
  return db;
}
// candidates in the query: parse values rows
const unq = (v) => (v === "null" ? null : v.slice(1, -1).replace(/''/g, "'"));
const qrows = [...sql.matchAll(/\((\d), (\d+), (null::uuid|'[^']+'::uuid), '([0-9a-f]{32})', ('[^']*'|null), ('[^']*'|null), ('[^']*'|null), '([0-9a-f]{32})', '([0-9a-f]{32})'\)/g)];
const rows = qrows.map((m) => ({ list: +m[1], nr: +m[2], repo_id: m[3].startsWith("null") ? null : m[3].slice(1, 37), fp: m[4] }));
// candidate texts from the markdown tables (| # | Live-ID | Typ | Note | DE | EN | AR | …)
const texts = new Map();
{
  let slot = 0;
  for (const line of md.split(/\r?\n/)) {
    const h = line.match(/^## Slot (\d)/);
    if (/^## /.test(line)) slot = h ? +h[1] : 0; // other sections (e.g. "Zurückgestellt") are not candidates
    const m = line.match(/^\| (\d+) \|/);
    if (!m || !slot) continue;
    const cells = line.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
    texts.set(`${slot}-${m[1]}`, { text_de: cells[5], text_en: cells[6], text_ar: cells[7] });
  }
}
// map fingerprints back to candidate rows (recompute in PGlite, same expression as the query)
{
  const db = await new PGlite();
  await db.exec("create table t (k text, d text)");
  for (const [k, t] of texts) await db.query("insert into t values ($1,$2)", [k, t.text_de]);
  const fpOf = new Map((await db.query(`select k, md5(lower(btrim(regexp_replace(d, '\\s+', ' ', 'g')))) h from t`)).rows.map((x) => [x.k, x.h]));
  await db.close();
  for (const m of qrows) {
    const k = `${m[1]}-${m[2]}`, t = texts.get(k);
    if (t && fpOf.get(k) === m[4]) byFp.set(m[4], { ...t, type: unq(m[5]), category: unq(m[6]), tier: unq(m[7]) });
  }
}
console.log("candidates in query:", rows.length, "all fp resolvable:", rows.every((r) => byFp.has(r.fp)));
if (!rows.length || !rows.every((r) => byFp.has(r.fp))) { console.log("FAIL candidate list and query out of sync"); process.exit(1); }
async function load(db, mutate = () => {}) {
  for (const c of rows) {
    const r = byFp.get(c.fp);
    const row = { id: c.repo_id ?? randomUUID(), text_de: r.text_de, text_en: r.text_en, text_ar: r.text_ar, question_type: r.type, category: r.category, tier: r.tier, is_active: true, is_daily: false };
    const out = mutate(c, row);
    for (const x of out ?? [row]) {
      const cols = Object.keys(x);
      await db.query(`insert into public.questions (${cols.join(",")}) values (${cols.map((_, i) => "$" + (i + 1)).join(",")})`, cols.map((k) => x[k]));
    }
  }
}
const run = async (db) => (await db.query(sql)).rows;
const st = (res, list, nr) => res.find((x) => x.slot === list && x.nr === nr);

// 1. clean import → all OK
{
  const db = await setup(); await load(db);
  const res = await run(db);
  expect("clean: one row per candidate", res.length === rows.length);
  expect("clean: all OK", res.every((x) => x.mapping === "OK"), JSON.stringify(res.filter((x) => x.mapping !== "OK").slice(0, 3)));
  expect("clean: live_id set", res.every((x) => x.live_id));
  expect("clean: today_status shown", res.every((x) => x.live_today_status === "unreviewed"));
  await db.close();
}
// 2. perturbations
const fixed = rows.find((r) => r.repo_id), fixed2 = rows.filter((r) => r.repo_id)[1], fixed3 = rows.filter((r) => r.repo_id)[2];
const batch = rows.filter((r) => !r.repo_id);
const key = (c) => c.list + "-" + c.nr;
const M = {
  [key(batch[0])]: (c, row) => [row, { ...row, id: randomUUID() }],                    // duplicate → AMBIGUOUS
  [key(batch[1])]: (c, row) => [{ ...row, text_de: row.text_de + " (bearbeitet)" }],   // edited → NOT FOUND
  [key(batch[2])]: () => [],                                                          // missing → NOT FOUND
  [key(fixed)]: (c, row) => [{ ...row, id: randomUUID() }],                           // other id → ID DIFFERS
  [key(fixed2)]: (c, row) => [{ ...row, text_de: row.text_de + "!" }],                // repo id present, text differs → NOT FOUND
  [key(batch[3])]: (c, row) => [{ ...row, is_active: false }],
  [key(batch[4])]: (c, row) => [{ ...row, tier: "adult" }],
  [key(batch[5])]: (c, row) => [{ ...row, question_type: c.list === 3 ? "hot_take" : "memory" }],
  [key(batch[6])]: (c, row) => [{ ...row, text_en: row.text_en + " now" }],
  [key(batch[7])]: (c, row) => [{ ...row, text_ar: "" }],
  [key(batch[8])]: (c, row) => [{ ...row, category: "debate" }],
  [key(batch[9])]: (c, row) => [{ ...row, profile_owner_id: randomUUID() }],
  [key(batch[10])]: (c, row) => [{ ...row, submitted_by_user_id: randomUUID() }],
  [key(fixed3)]: (c, row) => [{ ...row, text_de: "  " + row.text_de.toUpperCase().replace(/ /g, "   ") + " " }], // whitespace/case only → still OK
};
{
  const db = await setup(); await load(db, (c, row) => (M[key(c)] ? M[key(c)](c, row) : [row]));
  const res = await run(db);
  const s = (c) => st(res, c.list, c.nr);
  expect("dup → AMBIGUOUS", s(batch[0]).mapping === "AMBIGUOUS" && !s(batch[0]).live_id && /2 Treffer/.test(s(batch[0]).detail));
  expect("edited → NOT FOUND", s(batch[1]).mapping === "NOT FOUND");
  expect("missing → NOT FOUND", s(batch[2]).mapping === "NOT FOUND");
  expect("other id → ID DIFFERS", s(fixed).mapping === "ID DIFFERS" && /Repo-ID/.test(s(fixed).detail), JSON.stringify(s(fixed)));
  expect("repo id, text differs → NOT FOUND + detail", s(fixed2).mapping === "NOT FOUND" && /DE-Text abweichend/.test(s(fixed2).detail), JSON.stringify(s(fixed2)));
  expect("inactive → VALUES DIFFER", s(batch[3]).mapping === "VALUES DIFFER" && /inaktiv/.test(s(batch[3]).detail));
  expect("adult → VALUES DIFFER", s(batch[4]).mapping === "VALUES DIFFER" && /2A: adult/.test(s(batch[4]).detail));
  expect("type → VALUES DIFFER", s(batch[5]).mapping === "VALUES DIFFER" && /Typ nicht in Slot/.test(s(batch[5]).detail));
  expect("EN changed → VALUES DIFFER", s(batch[6]).mapping === "VALUES DIFFER" && /EN weicht ab/.test(s(batch[6]).detail));
  expect("AR empty → VALUES DIFFER", s(batch[7]).mapping === "VALUES DIFFER" && /AR fehlt/.test(s(batch[7]).detail));
  expect("debate → VALUES DIFFER", s(batch[8]).mapping === "VALUES DIFFER" && /2A: Kategorie debate/.test(s(batch[8]).detail));
  expect("profile owner → VALUES DIFFER", /profile_owner_id/.test(s(batch[9]).detail) && s(batch[9]).mapping === "VALUES DIFFER");
  expect("submitted → VALUES DIFFER", /submitted_by_user_id/.test(s(batch[10]).detail) && s(batch[10]).mapping === "VALUES DIFFER");
  expect("whitespace/case only → OK", s(fixed3).mapping === "OK", JSON.stringify(s(fixed3)));
  const touched = new Set(Object.keys(M));
  expect("untouched rows stay OK", res.filter((x) => !touched.has(x.slot + "-" + x.nr)).every((x) => x.mapping === "OK"));
  // read-only: table unchanged by the query
  const before = (await db.query("select md5(string_agg(q::text, '|' order by id)) h from public.questions q")).rows[0].h;
  await run(db);
  const after = (await db.query("select md5(string_agg(q::text, '|' order by id)) h from public.questions q")).rows[0].h;
  expect("read-only", before === after);
  await db.close();
}
// 2b. today_status gate for a first approval: only 'unreviewed' may be OK
{
  const [rej, appr, odd, plain] = [batch[0], batch[1], fixed, batch[2]];
  const SM = { [key(rej)]: "rejected", [key(appr)]: "approved", [key(odd)]: "pending" };
  const db = await setup(); await load(db, (c, row) => [SM[key(c)] ? { ...row, today_status: SM[key(c)] } : row]);
  const res = await run(db);
  const s = (c) => st(res, c.list, c.nr);
  expect("rejected → not OK", s(rej).mapping !== "OK", JSON.stringify(s(rej)));
  expect("rejected → STATUS BLOCKED", s(rej).mapping === "STATUS BLOCKED" && s(rej).live_today_status === "rejected");
  expect("approved → ALREADY APPROVED (not OK)", s(appr).mapping === "ALREADY APPROVED");
  expect("unexpected status → STATUS BLOCKED", s(odd).mapping === "STATUS BLOCKED");
  expect("unreviewed → OK", s(plain).mapping === "OK" && s(plain).live_today_status === "unreviewed");
  expect("slot_ok excludes blocked/approved", res.filter((x) => x.slot === rej.list)[0].slot_ok
    === res.filter((x) => x.slot === rej.list && x.mapping === "OK").length);
  await db.close();
}
{
  // a rejected row whose values also differ is still never OK
  const c0 = batch[3];
  const db = await setup(); await load(db, (c, row) => [key(c) === key(c0) ? { ...row, today_status: "rejected", is_active: false } : row]);
  const r = st(await run(db), c0.list, c0.nr);
  expect("rejected + inactive → not OK", r.mapping === "VALUES DIFFER", JSON.stringify(r));
  await db.close();
}
// 3. missing optional columns (pre-M1 / no owner columns) → still runs; M1 missing flagged
{
  const db = await setup({ withM1: false, withOwner: false }); await load(db);
  const res = await run(db);
  expect("no M1: runs", res.length === rows.length);
  expect("no M1: VALUES DIFFER with hint", res.every((x) => x.mapping === "VALUES DIFFER" && /today_status fehlt/.test(x.detail)));
  await db.close();
}
// 4. single statement
expect("single statement", sql.replace(/--[^\n]*/g, "").trim().split(";").filter((x) => x.trim()).length === 1);
expect("no write keywords", !/\b(insert|update|delete|alter|create|drop|grant|revoke|truncate)\b/i.test(sql.replace(/--[^\n]*/g, "").replace(/'[^']*'/g, "''")));
console.log(`${ok}/${ok + fail} passed`);
process.exit(fail ? 1 : 0);
