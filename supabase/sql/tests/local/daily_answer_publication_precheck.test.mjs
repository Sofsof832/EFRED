// Local test for supabase/sql/daily_answer_publication_precheck.sql (PGlite).
//
//   node supabase/sql/tests/local/daily_answer_publication_precheck.test.mjs
//
// Builds a production-like stub (the 8 known duplicate pairs incl. the
// aede6b73 re-publication, today's 3 published questions logged by the real
// trg_log_daily_question_use, the known answers triggers/policies/grants and
// the real get_weekly_archive) and checks that the precheck:
//   - is a single read-only statement (runs inside a READ ONLY transaction,
//     contains no write/DDL keyword outside comments and string literals),
//   - reports the expected status per check before the migration,
//   - recognises the migrated state afterwards,
//   - turns each relevant fault into WARNING/FAIL,
//   - never returns answer texts.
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
const PRECHECK = read("daily_answer_publication_precheck.sql");
const MIGRATION = read("daily_answer_publication.sql");
const ARCHIVE = extractFn(read("question_attribution_display.sql"), "create or replace function public.get_weekly_archive(p_days int default 7)");
const LOG_FN = extractFn(read("daily_fallback.sql"), "create or replace function public.log_daily_question_use()");

const SECRET = "SECRET_ANSWER_TEXT";
const AEDE = "aede6b73-0cc6-49d4-9731-2b08210e693e";
const U1 = "00000000-0000-0000-0000-0000000000a1";
const U2 = "00000000-0000-0000-0000-0000000000a2";
const q = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const STUB = `
set timezone = 'UTC';
create role anon nologin; create role authenticated nologin;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $f$ select null::uuid $f$;
create type public.answer_style as enum ('funny','honest','brave','empathy');
create table public.users (id uuid primary key, username text);
create table public.questions (id uuid primary key, text_de text default 'de', text_ar text default 'ar', text_en text,
  is_daily boolean not null default false, daily_date date, daily_slot smallint,
  submitted_by_user_id uuid, show_author boolean default false);
create table public.daily_question_log (question_id uuid not null references public.questions(id), daily_date date not null,
  primary key (question_id, daily_date));
alter table public.daily_question_log enable row level security;
create table public.answers (id uuid primary key default gen_random_uuid(), question_id uuid not null references public.questions(id),
  user_id uuid, room_id uuid, is_profile_question boolean not null default false, text text not null default '${SECRET}',
  style public.answer_style, vote_count int not null default 0, is_flagged boolean not null default false,
  moderated boolean not null default false, created_at timestamptz not null default now());
alter table public.answers enable row level security;
create policy answers_insert_own on public.answers for insert to authenticated with check (true);
create policy answers_read_all on public.answers for select using (true);
create table public.comments (id bigserial primary key, answer_id uuid references public.answers(id), is_flagged boolean default false);
grant select, insert on public.answers to anon, authenticated;
grant select on public.daily_question_log to anon, authenticated;
create or replace function public.noop() returns trigger language plpgsql as $f$ begin return new; end $f$;
create trigger enforce_answer_content_filter before insert or update of text on public.answers for each row execute procedure public.noop();
create trigger enforce_block_on_profile_question_answer before insert on public.answers for each row execute procedure public.noop();
create trigger enforce_not_suspended before insert on public.answers for each row execute procedure public.noop();
create trigger on_answer_inserted after insert on public.answers for each row execute procedure public.noop();
create trigger on_profile_question_answer_insert_notify after insert on public.answers for each row execute procedure public.noop();
insert into public.users values ('${U1}', 'u1'), ('${U2}', 'u2');
`;

async function seed(db) {
  await db.exec(STUB);
  await db.exec(LOG_FN);
  await db.exec(`create trigger trg_log_daily_question_use after update of daily_date on public.questions
                 for each row execute function public.log_daily_question_use();`);
  await db.exec(ARCHIVE);
  // 7 same-publication duplicate pairs
  for (let i = 1; i <= 7; i++) {
    await db.query(`insert into public.questions (id) values ($1)`, [q(i)]);
    await db.query(`insert into public.daily_question_log values ($1, date '2026-08-20' + $2::int)`, [q(i), i]);
    await db.query(`insert into public.answers (question_id, user_id, created_at) values
      ($1, $2, (date '2026-08-20' + $3::int) + time '09:00'), ($1, $2, (date '2026-08-20' + $3::int) + time '09:07')`,
      [q(i), i % 2 ? U1 : U2, i]);
  }
  // the re-published question, answered once per publication
  await db.query(`insert into public.questions (id) values ($1)`, [AEDE]);
  await db.query(`insert into public.daily_question_log values ($1, '2026-08-08'), ($1, '2026-09-09')`, [AEDE]);
  await db.query(`insert into public.answers (question_id, user_id, created_at) values
    ($1, $2, '2026-08-08 12:00+00'), ($1, $2, '2026-09-09 12:00+00')`, [AEDE, U1]);
  // today's 3 published questions — logged by the real trigger
  for (let s = 1; s <= 3; s++) {
    await db.query(`insert into public.questions (id, is_daily, daily_slot) values ($1, true, $2)`, [q(50 + s), s]);
    await db.query(`update public.questions set daily_date = current_date where id = $1`, [q(50 + s)]);
  }
  await db.query(`insert into public.answers (question_id, user_id) values ($1, $2)`, [q(51), U1]);
  // an answer older than the log + party/profile noise (not in scope)
  await db.query(`insert into public.questions (id) values ($1)`, [q(90)]);
  await db.query(`insert into public.answers (question_id, user_id, created_at) values ($1, $2, '2026-07-01 10:00+00')`, [q(90), U2]);
  await db.query(`insert into public.answers (question_id, user_id, room_id) values ($1, $2, gen_random_uuid()), ($1, $2, gen_random_uuid())`, [q(1), U1]);
  await db.query(`insert into public.answers (question_id, user_id, is_profile_question) values ($1, $2, true)`, [q(1), U2]);
}

let failures = 0;
const check = (c, m) => { if (c) console.log("  ok   " + m); else { failures++; console.log("  FAIL " + m); } };
async function run(db) {
  const res = await db.query(PRECHECK);
  return res.rows;
}
const main = (rows, nr) => rows.find((r) => r.nr === nr && r.sub === 0);
const show = (rows) => rows.filter((r) => r.sub === 0).forEach((r) => console.log(`       ${r.nr} ${r.check_name.padEnd(26)} ${r.status.padEnd(7)} ${r.detail.slice(0, 150)}`));

console.log("Static: one read-only statement");
{
  const body = PRECHECK.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''");
  const statements = body.split(";").map((s) => s.trim()).filter(Boolean);
  check(statements.length === 1, `exactly one statement (${statements.length})`);
  const bad = body.match(/\b(insert|update|delete|alter|create|drop|grant|revoke|truncate|copy|vacuum|reindex|cluster|comment|lock|set|reset|do|call|refresh|notify)\b/gi);
  check(!bad, `no write/DDL/session keyword outside comments and literals (${bad ? [...new Set(bad)].join(",") : "none"})`);
}

console.log("Before the migration (expected production state):");
{
  const db = new PGlite();
  await seed(db);
  await db.exec("begin transaction read only");
  let rows;
  try { rows = await run(db); } finally { await db.exec("rollback"); }
  check(true, "runs inside a READ ONLY transaction");
  show(rows);
  const exp = { 0: "PASS", 1: "PASS", 2: "PASS", 3: "PASS", 4: "WARNING", 5: "PASS", 6: "PASS", 7: "PASS", 8: "PASS" };
  for (const [nr, st] of Object.entries(exp)) check(main(rows, +nr)?.status === st, `check ${nr} ${main(rows, +nr)?.check_name} = ${st}`);
  const pairRows = rows.filter((r) => r.nr === 2 && r.sub > 0);
  check(pairRows.length === 16, `16 detail rows for the 8 pairs (${pairRows.length})`);
  check(pairRows.filter((r) => /-> left_null$/.test(r.detail)).length === 7, "7 rows -> left_null");
  const aede = pairRows.filter((r) => r.detail.includes(AEDE));
  check(aede.length === 2 && aede.every((r) => /-> dated$/.test(r.detail)) && aede.some((r) => r.detail.includes("pub=2026-08-08")) && aede.some((r) => r.detail.includes("pub=2026-09-09")),
    "aede6b73 pair: both dated, 2026-08-08 and 2026-09-09");
  check(/unmapped=1,/.test(main(rows, 4).detail), "check 4 counts the one pre-log answer");
  check(rows.filter((r) => r.nr === 5 && r.sub > 0).length === 5, "check 5 lists all 5 triggers with function/security/config");
  check(!rows.some((r) => r.detail.includes(SECRET)), "no answer text in any row");
  await db.close();
}

console.log("After the migration:");
{
  const db = new PGlite();
  await seed(db);
  await db.exec(MIGRATION);
  const rows = await run(db);
  show(rows);
  check(main(rows, 0).status === "WARNING", "check 0 reports the migration as present");
  check(main(rows, 2).status === "PASS" && /already dated/.test(rows.find((r) => r.nr === 2 && r.sub > 0).detail), "check 2 reads the stored daily_date (live state, not a re-projection only)");
  check(main(rows, 3).status === "PASS", "check 3 still no conflicts");
  check(main(rows, 5).status === "WARNING", "check 5 sees set_answer_daily_date");
  check(main(rows, 8).status === "WARNING" && /ALREADY MIGRATED/.test(main(rows, 8).detail), "check 8 recognises the migrated get_weekly_archive");
  check(/exists, authenticated insert=true select=true/.test(main(rows, 6).detail), "check 6 verifies the new column's privileges");
  await db.close();
}

console.log("Faults are surfaced:");
const fault = async (label, sql, nr, status, re) => {
  const db = new PGlite();
  await seed(db);
  await db.exec(sql);
  const rows = await run(db);
  const r = main(rows, nr);
  check(r.status === status && (!re || re.test(r.detail)), `${label} -> check ${nr} ${status} (${r.status}: ${r.detail.slice(0, 90)})`);
  await db.close();
};
await fault("today's publication missing from the log", `delete from public.daily_question_log where question_id = '${q(52)}'`, 1, "FAIL", /missing log row=1/);
await fault("log trigger disabled", `alter table public.questions disable trigger trg_log_daily_question_use`, 1, "FAIL");
await fault("log trigger name only on ANOTHER table (answers), none on questions",
  `drop trigger trg_log_daily_question_use on public.questions;
   create trigger trg_log_daily_question_use after insert on public.answers for each row execute function public.log_daily_question_use();`,
  1, "FAIL", /valid \(on public\.questions.*\)=false \[found: answers fn=public\.log_daily_question_use\(\) enabled=O valid=false\]/);
await fault("log trigger on questions but calling another function",
  `drop trigger trg_log_daily_question_use on public.questions;
   create trigger trg_log_daily_question_use after update of daily_date on public.questions for each row execute function public.noop();`,
  1, "FAIL", /fn=public\.noop\(\) enabled=O valid=false/);
await fault("extra same-named trigger elsewhere does not hide the valid one",
  `create trigger trg_log_daily_question_use after insert on public.answers for each row execute function public.log_daily_question_use();`,
  1, "PASS", /=true \[found: answers .*valid=false; questions .*valid=true\]/);
await fault("obsolete (question, user) unique index exists",
  `create unique index idx_answers_one_daily_per_user_per_question on public.answers (question_id, user_id) where false;`,
  0, "FAIL", /^OBSOLETE index idx_answers_one_daily_per_user_per_question EXISTS .*Clarify BEFORE the migration/);
await fault("an extra unexpected duplicate pair", `insert into public.answers (question_id, user_id) values ('${q(51)}', '${U1}')`, 2, "WARNING", /pairs=9/);
await fault("aede6b73 second publication missing from the log", `delete from public.daily_question_log where question_id = '${AEDE}' and daily_date = '2026-09-09'`, 2, "FAIL");
await fault("recent answer without any publication", `insert into public.questions (id) values ('${q(91)}'); insert into public.answers (question_id, user_id) values ('${q(91)}', '${U2}')`, 4, "FAIL");
await fault("a BEFORE INSERT trigger sorting after set_answer_daily_date", `create trigger zz_late before insert on public.answers for each row execute procedure public.noop()`, 5, "WARNING", /before it: zz_late/);
await fault("client UPDATE policy on answers", `create policy answers_update_own on public.answers for update to authenticated using (true)`, 6, "WARNING");
await fault("FORCE RLS on daily_question_log", `alter table public.daily_question_log force row level security`, 6, "FAIL");
await fault("only column-level grants on answers", `revoke insert, select on public.answers from authenticated; grant insert (question_id, user_id, text), select (id) on public.answers to authenticated`, 6, "FAIL");
await fault("non-UTC role time zone", `alter role authenticated set timezone = 'Europe/Berlin'`, 7, "WARNING", /authenticated@/);
await fault("a different live get_weekly_archive", ARCHIVE.replace("order by l.daily_date desc, daily_slot asc", "order by l.daily_date asc, daily_slot asc"), 8, "FAIL", /UNKNOWN body/);

if (failures) { console.error(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nALL PRECHECK SCRIPT CHECKS PASSED");
