// Local test for today_approval_m1.sql, its rollback and its precheck (PGlite).
//
//   node supabase/sql/tests/local/today_approval_m1.test.mjs
//
// Stub with Supabase-like roles (anon / authenticated / service_role), RLS on
// questions (read-only policy, broad table grants like Supabase), and the
// REAL repo functions: is_admin() (admin_setup.sql), admin_update_question
// (question_review_flag.sql), the live picker (daily_picker_exclusions.sql),
// ensure_daily_questions (daily_slot_groups.sql), the updated_at / is_new /
// daily-log triggers and the legacy admin_set_daily_question.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const sqlDir = join(here, "..", "..");
const read = (f) => readFileSync(join(sqlDir, f), "utf8");
const fnFrom = (src, start) => {
  const a = src.indexOf(start);
  if (a < 0) throw new Error(`${start} not found`);
  return src.slice(a, src.indexOf("$$;", src.indexOf("as $$", a) + 5) + 3);
};
const M1 = read("today_approval_m1.sql");
const ROLLBACK = read("today_approval_m1_rollback.sql");
const PRECHECK = read("today_approval_m1_precheck.sql");
const IS_ADMIN = fnFrom(read("admin_setup.sql"), "create or replace function public.is_admin()");
const UPDATE_Q = fnFrom(read("question_review_flag.sql"), "create or replace function public.admin_update_question(");
const PICKER = fnFrom(read("daily_picker_exclusions.sql"), "create or replace function public._pick_daily_fallback_candidate(");
const PICKER_OLD = fnFrom(read("new_questions_priority.sql"), "create or replace function public._pick_daily_fallback_candidate(");
const ENSURE = fnFrom(read("daily_slot_groups.sql"), "create or replace function public.ensure_daily_questions()");
const CLEAR_NEW = fnFrom(read("new_questions_priority.sql"), "create or replace function public.clear_is_new_on_daily_publish()");
const LOG_FN = fnFrom(read("daily_fallback.sql"), "create or replace function public.log_daily_question_use()");
const LEGACY = fnFrom(read("admin_daily_question.sql"), "create or replace function public.admin_set_daily_question(");

const ADMIN = "00000000-0000-0000-0000-00000000ad01";
const USER = "00000000-0000-0000-0000-00000000a001";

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
create unique index questions_one_per_daily_slot on public.questions (daily_slot) where is_daily = true;
create table public.daily_question_log (question_id uuid not null references public.questions(id), daily_date date not null,
  primary key (question_id, daily_date));
alter table public.questions enable row level security;
create policy questions_select_public on public.questions for select using (true);
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.questions to anon, authenticated;
create or replace function public.handle_updated_at() returns trigger language plpgsql as $f$ begin new.updated_at = now(); return new; end $f$;
create trigger questions_updated_at before update on public.questions for each row execute procedure handle_updated_at();
`;
async function seed(db) {
  await db.exec(STUB);
  await db.exec(IS_ADMIN);
  await db.exec(`revoke all on function public.is_admin() from public; grant execute on function public.is_admin() to authenticated;`);
  await db.exec(UPDATE_Q);
  await db.exec(`revoke all on function public.admin_update_question(uuid, text, text, text, text, question_tier, public.question_type) from public;
                 grant execute on function public.admin_update_question(uuid, text, text, text, text, question_tier, public.question_type) to authenticated;`);
  await db.exec(PICKER); await db.exec(ENSURE);
  await db.exec(CLEAR_NEW);
  await db.exec(`create trigger trg_clear_is_new_on_daily_publish before insert or update of daily_date on public.questions for each row execute function public.clear_is_new_on_daily_publish();`);
  await db.exec(LOG_FN);
  await db.exec(`create trigger trg_log_daily_question_use after update of daily_date on public.questions for each row execute function public.log_daily_question_use();`);
  await db.exec(LEGACY);
  await db.exec(`revoke all on function public.admin_set_daily_question(uuid) from public; grant execute on function public.admin_set_daily_question(uuid) to authenticated;`);
  // a small pool: 2 per slot group, one is_new each, + 3 staged rows without slot
  await db.exec(`insert into public.questions (text_de, text_ar, text_en, question_type, is_new) values
    ('s1 neu?', 'ar', 'en', 'hot_take', true), ('s1 alt?', 'ar', 'en', 'dilemma', false),
    ('s2 neu?', 'ar', 'en', 'hypothetical', true), ('s2 alt?', 'ar', 'en', 'superlative', false),
    ('s3 neu?', 'ar', 'en', 'confession', true), ('s3 alt?', 'ar', 'en', 'memory', false);
    insert into public.questions (text_de, text_ar, text_en, question_type, is_daily) values
    ('staged a?', 'ar', 'en', 'hot_take', true), ('staged b?', 'ar', 'en', 'memory', true), ('staged c?', 'ar', 'en', 'superlative', true);`);
}

let failures = 0;
const check = (c, m) => { if (c) console.log("  ok   " + m); else { failures++; console.log("  FAIL " + m); } };
const one = async (db, sql, p = []) => (await db.query(sql, p)).rows[0];
const idOf = async (db, de) => (await one(db, `select id from public.questions where text_de = $1`, [de])).id;
const statusOf = async (db, id) => one(db, `select today_status s, today_reviewed_at at, today_reviewed_by by, today_review_note note, is_reviewed from public.questions where id = $1`, [id]);
async function as(db, role, uid, sql, p = []) {
  await db.exec(`set role ${role}; select set_config('test.uid', '${uid ?? ""}', false);`);
  try { await db.query(sql, p); return null; } catch (e) { return e; } finally { await db.exec(`reset role; select set_config('test.uid', '', false);`); }
}
const fingerprint = async (db) => one(db, `select
  (select md5(prosrc) from pg_proc where oid = to_regprocedure('public._pick_daily_fallback_candidate(date, public.question_type[])')) picker,
  (select md5(prosrc) from pg_proc where oid = to_regprocedure('public.ensure_daily_questions()')) ensure,
  (select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_set_daily_slot(smallint, uuid)')) slot`);
const precheck = async (db) => (await db.query(PRECHECK)).rows;
const main = (rows, nr) => rows.find((r) => r.nr === nr && r.sub === 0);

console.log("Static checks:");
{
  const body = PRECHECK.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''");
  check(body.split(";").map((s) => s.trim()).filter(Boolean).length === 1, "precheck: exactly one statement");
  const bad = body.match(/\b(insert|update|delete|merge|alter|create|drop|grant|revoke|truncate|copy|vacuum|comment|lock|set|reset|do|call|refresh|notify)\b/gi);
  check(!bad, `precheck: no write/DDL/session keyword outside comments and literals (${bad ? [...new Set(bad)].join(",") : "none"})`);
  const m1code = M1.replace(/--[^\n]*/g, "");
  check(!/_pick_daily_fallback_candidate|ensure_daily_questions\s*\(|admin_set_daily_slot|admin_confirm_daily_questions|admin_set_daily_question|get_random_question/i.test(m1code),
    "M1 code never touches the picker, ensure, admin daily RPCs or Party");
  check(!/\bupdate\s+public\.questions\s+set\b[\s\S]*?\bwhere\b(?![\s\S]*?p_question_id)/i.test(m1code.replace(/update public\.questions\s+set today_status = p_status[\s\S]*?where id = p_question_id;/i, "")),
    "M1 has no data-changing UPDATE outside the admin RPC");
}

console.log("Precheck before M1:");
const db = new PGlite();
await seed(db);
await db.exec("begin transaction read only");
let pre;
try { pre = await precheck(db); } finally { await db.exec("rollback"); }
check(true, "precheck runs inside a READ ONLY transaction");
for (const r of pre.filter((r) => r.sub === 0)) console.log(`       ${String(r.nr).padStart(2)} ${r.check_name.padEnd(32)} ${r.status.padEnd(7)} ${r.detail.slice(0, 130)}`);
check(main(pre, 0).status === "PASS" && /^M1 not applied yet/.test(main(pre, 0).detail), "check 0: M1 not applied yet");
check(main(pre, 1).status === "PASS", "check 1: is_admin(), auth.uid(), roles present");
check(main(pre, 2).status === "PASS" && /overloads=1\b/.test(main(pre, 2).detail), "check 2: exactly one admin_update_question");
check(main(pre, 5).status === "PASS", "check 5: RLS on, no client write policy");
check(main(pre, 6).status === "INFO" && /present: admin_set_daily_question\(question_id uuid\).*anon=false authenticated=true PUBLIC=false.*referenced by other functions: none/.test(main(pre, 6).detail), "check 6: legacy RPC found with grants and (no) references");
check(main(pre, 8).status === "PASS", "check 8: picker 2A + ensure daily_slot_groups");
check(/is_daily and daily_slot null=3/.test(main(pre, 9).detail), "check 9: the 3 staged rows without slot are visible");
const fpBefore = await fingerprint(db);
const staged = (await db.query(`select id, is_daily, daily_date, daily_slot, updated_at from public.questions where is_daily and daily_slot is null order by id`)).rows;

console.log("Apply M1 (twice):");
await db.exec(M1);
await db.exec(M1);
check(true, "M1 runs twice without error (idempotent)");
const post = await precheck(db);
check(main(post, 0).status === "PASS" && /^M1 fully applied/.test(main(post, 0).detail), "precheck after M1: fully applied");
check(main(post, 8).status === "PASS" && main(post, 8).detail === main(pre, 8).detail, "precheck after M1: picker/ensure fingerprints identical");
check(JSON.stringify(await fingerprint(db)) === JSON.stringify(fpBefore), "picker / ensure bodies byte-identical after M1");
check((await one(db, `select count(*)::int n from public.questions where today_status <> 'unreviewed'`)).n === 0, "every existing row starts 'unreviewed' (no data changed)");
check(JSON.stringify((await db.query(`select id, is_daily, daily_date, daily_slot, updated_at from public.questions where is_daily and daily_slot is null order by id`)).rows) === JSON.stringify(staged),
  "the 3 staged rows without slot are untouched");
check((await one(db, `select has_function_privilege('anon', 'public.admin_set_today_status(uuid, text, text)', 'execute') a,
  has_function_privilege('authenticated', 'public.admin_set_today_status(uuid, text, text)', 'execute') b`)).a === false, "anon cannot execute admin_set_today_status");

console.log("Admin RPC:");
const s1new = await idOf(db, "s1 neu?");
let e = await as(db, "authenticated", USER, `select public.admin_set_today_status($1, 'approved')`, [s1new]);
check(e?.code === "42501", `normal signed-in user -> 42501 Forbidden (${e?.code})`);
e = await as(db, "anon", null, `select public.admin_set_today_status($1, 'approved')`, [s1new]);
check(e?.code === "42501" && /permission denied/.test(e.message), "anon -> permission denied for function");
check((await statusOf(db, s1new)).s === "unreviewed", "  -> status unchanged");
e = await as(db, "authenticated", ADMIN, `select public.admin_set_today_status($1, 'approved', '  A: kurz, sozial  ')`, [s1new]);
let st = await statusOf(db, s1new);
check(!e && st.s === "approved" && st.by === ADMIN && st.at && st.note === "A: kurz, sozial", "admin -> approved, who/when/note recorded (note trimmed)");
e = await as(db, "authenticated", ADMIN, `select public.admin_set_today_status($1, 'maybe')`, [s1new]);
check(e?.code === "22023", "invalid status -> 22023");
e = await as(db, "authenticated", ADMIN, `select public.admin_set_today_status(gen_random_uuid(), 'approved')`);
check(e?.code === "P0002", "unknown question -> P0002");
e = await (async () => { try { await db.query(`update public.questions set today_status = 'maybe' where id = $1`, [s1new]); return null; } catch (x) { return x; } })();
check(e?.code === "23514", "check constraint rejects an invalid value even for the owner");

console.log("Normal app users cannot write today_* directly (even with a write policy):");
await db.exec(`create policy zz_worst_case_update on public.questions for update to authenticated using (true) with check (true);
               create policy zz_worst_case_insert on public.questions for insert to authenticated with check (true);`);
const s1old = await idOf(db, "s1 alt?");
e = await as(db, "authenticated", USER, `update public.questions set today_status = 'approved' where id = $1`, [s1old]);
check(e?.code === "42501", "authenticated UPDATE today_status -> 42501");
e = await as(db, "authenticated", USER, `update public.questions set today_review_note = 'x' where id = $1`, [s1new]);
check(e?.code === "42501", "authenticated UPDATE today_review_note -> 42501");
e = await as(db, "authenticated", USER, `insert into public.questions (text_de, text_ar, today_status) values ('zz', 'zz', 'approved')`);
check(e?.code === "42501", "authenticated INSERT with today_status approved -> 42501");
e = await as(db, "authenticated", USER, `insert into public.questions (text_de, text_ar) values ('zz client', 'zz')`);
check(!e && (await one(db, `select today_status s from public.questions where text_de = 'zz client'`)).s === "unreviewed", "authenticated INSERT without today_* -> allowed, stays unreviewed");
check((await statusOf(db, s1old)).s === "unreviewed" && (await statusOf(db, s1new)).s === "approved", "  -> statuses unchanged");
await db.exec(`drop policy zz_worst_case_update on public.questions; drop policy zz_worst_case_insert on public.questions;`);

console.log("Content changes revoke an approval, metadata changes keep it:");
const upd = (id, de, ar, en, cat, tier, type) => as(db, "authenticated", ADMIN,
  `select public.admin_update_question($1, $2, $3, $4, $5, $6::public.question_tier, $7::public.question_type)`, [id, de, ar, en, cat, tier, type]);
const approve = (id) => as(db, "authenticated", ADMIN, `select public.admin_set_today_status($1, 'approved')`, [id]);
const q = await one(db, `select id, text_de, text_ar, text_en, category, tier::text, question_type::text from public.questions where text_de = 's2 alt?'`);
for (const [label, args] of [
  ["text_de", [q.text_de + " (neu)", q.text_ar, q.text_en, q.category, q.tier, q.question_type]],
  ["text_ar", [q.text_de + " (neu)", q.text_ar + " ٢", q.text_en, q.category, q.tier, q.question_type]],
  ["text_en", [q.text_de + " (neu)", q.text_ar + " ٢", q.text_en + " (new)", q.category, q.tier, q.question_type]],
  ["question_type", [q.text_de + " (neu)", q.text_ar + " ٢", q.text_en + " (new)", q.category, q.tier, "perspective"]],
]) {
  await approve(q.id);
  check((await statusOf(db, q.id)).s === "approved", `  approved before ${label} change`);
  e = await upd(q.id, ...args);
  st = await statusOf(db, q.id);
  check(!e && st.s === "unreviewed" && st.at === null && st.by === null && /^auto: content changed .*was approved/.test(st.note ?? ""),
    `admin_update_question changing ${label} -> unreviewed, reviewer cleared, auto note`);
}
const cur = await one(db, `select id, text_de, text_ar, text_en, category, tier::text, question_type::text from public.questions where id = $1`, [q.id]);
await approve(q.id);
e = await upd(q.id, cur.text_de, cur.text_ar, cur.text_en, "lifestyle", "junior", cur.question_type);
st = await statusOf(db, q.id);
check(!e && st.s === "approved" && st.by === ADMIN && st.is_reviewed === true, "admin_update_question with identical content, new category/tier -> stays approved (is_reviewed true, separate meaning)");
await db.query(`update public.questions set is_active = false, is_new = true, source = 'admin' where id = $1`, [q.id]);
await db.query(`update public.questions set is_active = true where id = $1`, [q.id]);
check((await statusOf(db, q.id)).s === "approved", "metadata updates (is_active, is_new, source, updated_at) -> stays approved");
await as(db, "authenticated", ADMIN, `select public.admin_set_today_status($1, 'rejected', 'C')`, [s1old]);
const o = await one(db, `select text_de, text_ar, text_en, category, tier::text, question_type::text from public.questions where id = $1`, [s1old]);
await upd(s1old, o.text_de + " umformuliert", o.text_ar, o.text_en, o.category, o.tier, o.question_type);
st = await statusOf(db, s1old);
check(st.s === "unreviewed" && /was rejected/.test(st.note), "a rejected question whose content is rewritten -> unreviewed (re-review)");
await db.query(`update public.questions set text_de = text_de || ' x', today_status = 'approved' where id = $1`, [s1old]);
check((await statusOf(db, s1old)).s === "unreviewed", "one statement changing content AND setting approved -> unreviewed (content wins)");
await db.query(`update public.questions set today_status = 'approved', today_reviewed_at = now() where id = $1`, [s1old]);
check((await statusOf(db, s1old)).s === "approved", "owner/service path (SQL file) may set a status without content change");

console.log("Live Today selection unchanged by M1:");
await db.exec(`update public.questions set today_status = 'rejected' where text_de like 's%' and not is_daily;`);
const pick = await one(db, `select public._pick_daily_fallback_candidate(current_date, array['hot_take','judgment','dilemma','persuade','prediction']::public.question_type[]) id`);
check(pick.id !== null, "picker still selects rejected/unreviewed questions (no status filter before M3)");
await db.query(`select public.ensure_daily_questions()`);
const filled = (await db.query(`select daily_slot, today_status from public.questions where is_daily and daily_date = current_date order by daily_slot`)).rows;
check(filled.length === 3 && filled.every((r) => r.today_status === "rejected"), "ensure_daily_questions fills all 3 slots as before; publishing does not touch today_status");
check(JSON.stringify((await db.query(`select id, is_daily, daily_date, daily_slot from public.questions where is_daily and daily_slot is null order by id`)).rows)
  === JSON.stringify(staged.map(({ id, is_daily, daily_date, daily_slot }) => ({ id, is_daily, daily_date, daily_slot }))), "staged rows without slot still untouched after ensure");

console.log("Rollback:");
const keepVals = (await db.query(`select id, today_status from public.questions order by id`)).rows;
await db.exec(ROLLBACK);
await db.exec(ROLLBACK);
check(true, "rollback runs twice without error");
const rb = await one(db, `select to_regprocedure('public.admin_set_today_status(uuid, text, text)') rpc,
  to_regprocedure('public.questions_today_status_guard()') g, to_regclass('public.idx_questions_today_approved') i,
  (select count(*)::int from pg_constraint where conname = 'questions_today_status_check') c,
  (select count(*)::int from pg_trigger where tgname = 'questions_today_status_guard') t`);
check(rb.rpc === null && rb.g === null && rb.i === null && rb.c === 0 && rb.t === 0, "trigger, guard, RPC, index, constraint removed");
check(JSON.stringify((await db.query(`select id, today_status from public.questions order by id`)).rows) === JSON.stringify(keepVals), "today_* columns and editorial values kept");
check(JSON.stringify(await fingerprint(db)) === JSON.stringify(fpBefore), "picker / ensure still byte-identical after rollback");
check(main(await precheck(db), 0).status === "WARNING", "precheck after rollback: columns kept -> reported as partially present (expected)");
await db.close();

console.log("Precheck faults:");
const fault = async (label, sql, nr, status, re) => {
  const d = new PGlite(); await seed(d); await d.exec(sql);
  const r = main(await precheck(d), nr);
  check(r.status === status && (!re || re.test(r.detail)), `${label} -> check ${nr} ${status} (${r.status}: ${r.detail.slice(0, 100)})`);
  await d.close();
};
await fault("is_admin() missing", `drop function public.is_admin() cascade`, 1, "FAIL", /is_admin\(\)=MISSING/);
await fault("RLS disabled on questions", `alter table public.questions disable row level security`, 5, "FAIL");
await fault("client UPDATE policy on questions", `create policy p on public.questions for update to authenticated using (true)`, 5, "WARNING");
await fault("legacy RPC executable by anon", `grant execute on function public.admin_set_daily_question(uuid) to anon`, 6, "WARNING", /anon=true/);
await fault("legacy RPC absent", `drop function public.admin_set_daily_question(uuid)`, 6, "PASS", /not present live/);
await fault("old 6-arg admin_update_question still live", `create function public.admin_update_question(question_id uuid, p_text_de text, p_text_ar text, p_text_en text, p_category text, p_tier question_tier) returns void language sql as $f$ select null::void $f$`, 2, "WARNING", /overloads=2/);
await fault("picker not the 2A version", PICKER_OLD, 8, "WARNING", /not the expected 2A version/);
await fault("M1 half applied", `alter table public.questions add column today_status text`, 0, "WARNING", /PARTIALLY/);

if (failures) { console.error(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nALL TODAY APPROVAL M1 CHECKS PASSED");
