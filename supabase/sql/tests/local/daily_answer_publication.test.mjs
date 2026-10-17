// Local test for supabase/sql/daily_answer_publication.sql on an in-memory
// Postgres (PGlite), same approach as daily_picker_exclusions.test.mjs.
//
//   node supabase/sql/tests/local/daily_answer_publication.test.mjs
//
// The migration, award_xp_event() and the daily_stats insert trigger are
// read from the repo at runtime (real SQL, not copies). Inserts that model
// the app run as a NON-superuser role, so RLS on daily_question_log is real
// (the trigger must read it through SECURITY DEFINER).
//
// NOT covered here: truly concurrent inserts. PGlite is a single
// connection; parallel sessions need a real Postgres — see
// supabase/sql/tests/daily_answer_publication_concurrency.sql.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const sqlDir = join(here, "..", "..");
const read = (f) => readFileSync(join(sqlDir, f), "utf8");
const extractFn = (src, signatureStart) => {
  const start = src.indexOf(signatureStart);
  if (start < 0) throw new Error(`${signatureStart} not found`);
  const end = src.indexOf("$$;", src.indexOf("as $$", start) + 5);
  return src.slice(start, end + 3);
};
const MIGRATION = read("daily_answer_publication.sql");
const ROLLBACK = read("daily_answer_publication_rollback.sql");
const AWARD_XP = extractFn(read("award_xp_event_consolidated.sql"), "create or replace function public.award_xp_event(");
const STATS_FN = extractFn(read("daily_stats_fix.sql"), "create or replace function public.on_answer_inserted_update_daily_stats()");

const U1 = "00000000-0000-0000-0000-0000000000a1";
const U2 = "00000000-0000-0000-0000-0000000000a2";
const ROOM = "00000000-0000-0000-0000-0000000000c1";
const q = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const QA = q(100); // re-published question (prod: aede6b73, 2026-08-08 + 2026-09-09)

const STUB = `
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable
  as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
create type public.answer_style as enum ('funny','honest','brave','empathy');
create table public.users (id uuid primary key, username text, xp int not null default 0, level int not null default 1,
  win_streak int not null default 0, updated_at timestamptz);
create table public.level_thresholds (level int primary key, xp_required int not null);
insert into public.level_thresholds values (1, 0), (2, 100);
create table public.xp_events (id bigserial primary key, user_id uuid, amount int);
create table public.questions (id uuid primary key, text_de text default 'de', text_ar text default 'ar', text_en text,
  submitted_by_user_id uuid, show_author boolean default false);
create table public.daily_question_log (question_id uuid not null references public.questions(id), daily_date date not null,
  primary key (question_id, daily_date));
alter table public.daily_question_log enable row level security; -- no policies, like production
create table public.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id),
  user_id uuid, room_id uuid,
  is_profile_question boolean not null default false,
  text text not null default 'x', style public.answer_style,
  vote_count int not null default 0, is_flagged boolean not null default false,
  created_at timestamptz not null default now());
create unique index idx_answers_one_per_user_per_profile_question
  on public.answers(question_id, user_id) where is_profile_question = true;
create table public.comments (id bigserial primary key, answer_id uuid references public.answers(id), is_flagged boolean default false);
create table public.daily_stats (style text primary key, n int not null default 0);
create or replace function public.update_daily_stats(p_style text) returns void language sql
  as $f$ insert into public.daily_stats values (coalesce(p_style, 'none'), 1)
         on conflict (style) do update set n = public.daily_stats.n + 1 $f$;
-- stand-ins for the production BEFORE INSERT triggers (ordering check)
create or replace function public.noop_trg() returns trigger language plpgsql as $f$ begin return new; end $f$;
create trigger enforce_answer_content_filter before insert on public.answers for each row execute procedure public.noop_trg();
create trigger enforce_not_suspended before insert on public.answers for each row execute procedure public.noop_trg();
insert into public.users (id, username) values ('${U1}', 'u1'), ('${U2}', 'u2');
-- Supabase API roles (the migration grants get_weekly_archive to them)
create role anon nologin;
create role authenticated nologin;
-- app role: no superuser, no RLS bypass
create role app_user nologin;
grant usage on schema public, auth to app_user;
grant select, insert on public.answers to app_user;
grant select on public.daily_question_log, public.questions, public.users, public.comments to app_user;
grant execute on all functions in schema auth to app_user;
`;

let failures = 0;
const check = (c, m) => { if (c) console.log("  ok   " + m); else { failures++; console.log("  FAIL " + m); } };
const one = async (db, sql, params = []) => (await db.query(sql, params)).rows[0];
async function asApp(db, sql, params = []) {
  await db.exec(`set role app_user; select set_config('test.uid', '${U1}', false);`);
  try { await db.query(sql, params); return null; } catch (e) { return e; } finally { await db.exec("reset role"); }
}
const insertSql = (cols) => `insert into public.answers (${Object.keys(cols).join(", ")}) values (${Object.keys(cols).map((_, i) => `$${i + 1}`).join(", ")})`;
const appInsert = (db, cols) => asApp(db, insertSql(cols), Object.values(cols));

// ── Historical fixture: rows as production has them before the migration ──
async function seedHistory(db) {
  const qs = [QA, ...Array.from({ length: 12 }, (_, i) => q(i + 1))];
  for (const id of qs) await db.query(`insert into public.questions (id) values ($1)`, [id]);
  // 7 real duplicate pairs: q1..q7, each published once, two answers same day
  for (let i = 1; i <= 7; i++) {
    const user = i % 2 ? U1 : U2;
    await db.query(`insert into public.daily_question_log values ($1, current_date - $2::int)`, [q(i), 40 + i]);
    await db.query(`insert into public.answers (id, question_id, user_id, text, created_at) values
      ($1, $2, $3, 'older', (current_date - $4::int) + time '09:00'),
      ($5, $2, $3, 'later', (current_date - $4::int) + time '09:05')`,
      [q(1000 + i), q(i), user, 40 + i, q(2000 + i)]);
  }
  // the 8th pair: QA published twice (>= 30 days apart), answered once per publication
  await db.query(`insert into public.daily_question_log values ($1, current_date - 62), ($1, current_date - 31)`, [QA]);
  await db.query(`insert into public.answers (id, question_id, user_id, text, created_at) values
    ($1, $3, $4, 'first publication',  (current_date - 62) + time '10:00'),
    ($2, $3, $4, 'second publication', (current_date - 31) + time '10:00')`, [q(3001), q(3002), QA, U1]);
  // a historical catch-up: published at -12, answered 3 days later
  await db.query(`insert into public.daily_question_log values ($1, current_date - 12)`, [q(8)]);
  await db.query(`insert into public.answers (id, question_id, user_id, created_at) values ($1, $2, $3, (current_date - 9) + time '08:00')`, [q(3003), q(8), U1]);
  // answer older than the log (no publication on/before its day) -> stays NULL
  await db.query(`insert into public.answers (id, question_id, user_id, created_at) values ($1, $2, $3, current_date - 100)`, [q(3004), q(9), U1]);
  // party (two repeats), profile, ownerless — must all stay NULL
  await db.query(`insert into public.answers (id, question_id, user_id, room_id, created_at) values
    ($1, $3, $4, $5, current_date - 41), ($2, $3, $4, $5, current_date - 41)`, [q(3005), q(3006), q(1), U1, ROOM]);
  await db.query(`insert into public.answers (id, question_id, user_id, is_profile_question) values ($1, $2, $3, true)`, [q(3007), q(1), U1]);
  await db.query(`insert into public.answers (id, question_id, user_id, created_at) values ($1, $2, null, current_date - 41)`, [q(3008), q(1)]);
  // dependent rows on the later duplicates (must survive)
  for (let i = 1; i <= 7; i++) await db.query(`insert into public.comments (answer_id) values ($1)`, [q(2000 + i)]);
}

async function fresh() {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(AWARD_XP);
  await db.exec(STATS_FN);
  await db.exec(`create trigger on_answer_inserted after insert on public.answers
                 for each row execute procedure public.on_answer_inserted_update_daily_stats();`);
  await seedHistory(db);
  return db;
}
const snapshotBase = async (db) => (await db.query(`select id, question_id, user_id, text, created_at
  from public.answers order by id`)).rows;
const snapshot = async (db) => (await db.query(`select id, question_id, user_id, text, created_at, daily_date::text d
  from public.answers order by id`)).rows;
const dateOf = async (db, id) => (await one(db, `select daily_date::text d from public.answers where id = $1`, [id])).d;
const daysAgo = async (db, n) => (await one(db, `select (current_date - $1::int)::text d`, [n])).d;

console.log("Backfill of existing rows:");
const db = await fresh();
const before = await snapshotBase(db);
await db.exec(MIGRATION);
const after = await snapshot(db);
check(after.length === before.length && after.every((r, i) => r.id === before[i].id && r.text === before[i].text),
  `all ${before.length} answer ids and texts unchanged`);
check((await one(db, `select count(*)::int n from public.comments`)).n === 7, "dependent rows (comments on later duplicates) intact");
for (let i = 1; i <= 7; i++) {
  const pub = await daysAgo(db, 40 + i);
  const older = await dateOf(db, q(1000 + i));
  const later = await dateOf(db, q(2000 + i));
  check(older === pub && later === null, `duplicate pair ${i}: older -> ${pub}, later -> NULL (got ${older} / ${later})`);
}
const [p1, p2] = [await dateOf(db, q(3001)), await dateOf(db, q(3002))];
check(p1 === await daysAgo(db, 62) && p2 === await daysAgo(db, 31), `re-published pair keeps both days (${p1} / ${p2})`);
check(await dateOf(db, q(3003)) === await daysAgo(db, 12), "historical catch-up dated to its publication, not its created_at day");
check(await dateOf(db, q(3004)) === null, "answer older than the log stays NULL (nothing invented)");
check([await dateOf(db, q(3005)), await dateOf(db, q(3006)), await dateOf(db, q(3007)), await dateOf(db, q(3008))].every((d) => d === null),
  "party, profile and ownerless rows stay NULL");

console.log("Idempotent re-run:");
await db.exec(MIGRATION);
const rerun = await snapshot(db);
check(JSON.stringify(rerun) === JSON.stringify(after), "second run changes nothing (no kept duplicate gets dated)");

console.log("Trigger, security, order:");
const trg = (await db.query(`select tgname from pg_trigger where tgrelid = 'public.answers'::regclass and not tgisinternal and tgtype & 2 = 2 order by tgname`)).rows.map((r) => r.tgname);
check(trg.indexOf("set_answer_daily_date") > trg.indexOf("enforce_not_suspended"), `BEFORE triggers in order: ${trg.join(", ")}`);
const fn = await one(db, `select prosecdef, proconfig from pg_proc where proname = 'set_answer_daily_date'`);
check(fn.prosecdef === true && String(fn.proconfig).includes("search_path=public, pg_temp"), "trigger function is SECURITY DEFINER with fixed search_path");
const rlsErr = await asApp(db, `select 1/(count(*) = 0)::int from public.daily_question_log`);
check(rlsErr === null, "app role sees no daily_question_log rows directly (RLS active) — the trigger still reads them");

console.log("Today (new and old clients):");
await db.query(`insert into public.questions (id) values ($1), ($2), ($3), ($4), ($5)`, [q(20), q(21), q(22), q(23), q(24)]);
await db.query(`insert into public.daily_question_log values ($1, current_date)`, [q(20)]);
check((await appInsert(db, { question_id: q(20), user_id: U1 })) === null, "old client (no daily_date) accepted");
check(await one(db, `select daily_date = current_date as ok from public.answers where question_id = $1 and user_id = $2`, [q(20), U1]).then((r) => r.ok),
  "  -> derived daily_date = today");
const statsBefore = (await one(db, `select coalesce(sum(n), 0)::int n from public.daily_stats`)).n;
const dup = await appInsert(db, { question_id: q(20), user_id: U1, daily_date: await daysAgo(db, 0) });
check(dup?.code === "23505" && /idx_answers_one_per_user_per_daily_publication/.test(dup.message), "second answer to the same publication rejected (23505)");
const dupOld = await appInsert(db, { question_id: q(20), user_id: U1 });
check(dupOld?.code === "23505", "  ... also from an old client without daily_date");
check((await one(db, `select count(*)::int n from public.answers where question_id = $1 and user_id = $2`, [q(20), U1])).n === 1, "  -> exactly one row");
check((await one(db, `select coalesce(sum(n), 0)::int n from public.daily_stats`)).n === statsBefore, "  -> daily_stats not incremented by the rejected inserts");

console.log("XP: no second payout:");
await db.exec(`select set_config('test.uid', '${U1}', false)`);
const realId = (await one(db, `select id from public.answers where question_id = $1 and user_id = $2`, [q(20), U1])).id;
await db.query(`select public.award_xp_event('answer', $1)`, [realId]);
let ghost = null;
try { await db.query(`select public.award_xp_event('answer', gen_random_uuid())`); } catch (e) { ghost = e; }
check(ghost && /No matching persisted answer/.test(ghost.message), "a rejected duplicate has no row -> award_xp_event refuses");
check((await one(db, `select xp from public.users where id = $1`, [U1])).xp === 10, "exactly +10 XP");

console.log("Re-published question is answerable again:");
await db.query(`insert into public.daily_question_log values ($1, current_date)`, [QA]);
check((await appInsert(db, { question_id: QA, user_id: U1, daily_date: await daysAgo(db, 0) })) === null,
  "same user, same question, new publication: accepted");
check((await one(db, `select count(*)::int n from public.answers where question_id = $1 and user_id = $2`, [QA, U1])).n === 3, "  -> 3 rows (two historical + today)");
check((await appInsert(db, { question_id: QA, user_id: U1 }))?.code === "23505", "  -> but only once for today's publication");

console.log("Invalid daily_date is rejected:");
const bad = async (cols, label) => {
  const e = await appInsert(db, cols);
  check(e?.code === "22023" && /Invalid daily_date/.test(e.message), label);
};
await bad({ question_id: q(21), user_id: U1, daily_date: await daysAgo(db, 0) }, "a day this question was not published");
await db.query(`insert into public.daily_question_log values ($1, current_date + 1)`, [q(21)]);
await bad({ question_id: q(21), user_id: U1, daily_date: await daysAgo(db, -1) }, "a future publication");
await db.query(`insert into public.daily_question_log values ($1, current_date - 8)`, [q(22)]);
await bad({ question_id: q(22), user_id: U1, daily_date: await daysAgo(db, 8) }, "a publication older than the 7-day archive window");
check((await appInsert(db, { question_id: q(22), user_id: U2 })) === null && await dateOf(db, (await one(db,
  `select id from public.answers where question_id = $1 and user_id = $2`, [q(22), U2])).id) === null,
  "old client, no publication inside the window -> accepted with daily_date NULL (outside the rule, nothing invented)");

console.log("Weekly Archive catch-ups:");
await db.query(`insert into public.daily_question_log values ($1, current_date - 3), ($2, current_date - 7)`, [q(23), q(24)]);
check((await appInsert(db, { question_id: q(23), user_id: U1, daily_date: await daysAgo(db, 3) })) === null, "catch-up with the archived day accepted");
check(await dateOf(db, (await one(db, `select id from public.answers where question_id = $1 and user_id = $2`, [q(23), U1])).id) === await daysAgo(db, 3),
  "  -> stored with that publication day");
check((await appInsert(db, { question_id: q(23), user_id: U1 }))?.code === "23505", "  -> old client repeat (derived same day) rejected");
check((await appInsert(db, { question_id: q(24), user_id: U1, daily_date: await daysAgo(db, 7) })) === null, "window boundary (today - 7) accepted");

console.log("get_weekly_archive matches the archived publication:");
await db.query(`insert into public.daily_question_log values ($1, current_date - 2), ($1, current_date - 5)`, [q(11)]);
await db.query(`insert into public.answers (question_id, user_id, daily_date, created_at) values ($1, $2, current_date - 2, now())`, [q(11), U1]);
await db.exec(`select set_config('test.uid', '${U1}', false)`);
const arch = (await db.query(`select daily_date::text d, my_answer_id from public.get_weekly_archive(7) where question_id = $1 order by daily_date`, [q(11)])).rows;
check(arch.length === 2 && arch[0].my_answer_id === null && arch[1].my_answer_id !== null,
  `answered on -2 only: day -5 open, day -2 answered (${arch.map((r) => `${r.d}:${r.my_answer_id ? "mine" : "open"}`).join(", ")})`);

console.log("Party and Profile answers unaffected:");
check((await appInsert(db, { question_id: q(20), user_id: U1, room_id: ROOM, daily_date: await daysAgo(db, 0) })) === null
   && (await appInsert(db, { question_id: q(20), user_id: U1, room_id: ROOM })) === null, "repeated party answers accepted");
check((await one(db, `select count(*)::int n from public.answers where room_id is not null and daily_date is not null`)).n === 0, "  -> party rows never get a daily_date");
await db.query(`delete from public.answers where id = $1`, [q(3007)]); // test-only: free the profile slot
check((await appInsert(db, { question_id: q(20), user_id: U1, is_profile_question: true, daily_date: await daysAgo(db, 0) })) === null,
  "profile answer next to a daily answer accepted (daily_date forced NULL)");
const p2nd = await appInsert(db, { question_id: q(20), user_id: U1, is_profile_question: true });
check(p2nd?.code === "23505" && /idx_answers_one_per_user_per_profile_question/.test(p2nd.message), "second profile answer still blocked by the EXISTING profile index");

console.log("Rollback:");
await db.exec(ROLLBACK);
const rb = await one(db, `select
  (select count(*) from pg_indexes where indexname = 'idx_answers_one_per_user_per_daily_publication')::int as idx,
  (select count(*) from pg_trigger where tgname = 'set_answer_daily_date')::int as trg,
  (select count(*) from public.answers)::int as rows`);
check(rb.idx === 0 && rb.trg === 0, "index and trigger removed");
check(rb.rows === (await one(db, `select count(*)::int n from public.answers`)).n && rb.rows > before.length, "no answer deleted by the rollback");
await db.exec(ROLLBACK);
check(true, "rollback re-run is a no-op");
await db.close();

console.log("Guard: refuses when dated duplicates exist:");
{
  const g = new PGlite();
  await g.exec(STUB);
  await g.query(`insert into public.questions (id) values ($1)`, [q(1)]);
  await g.query(`insert into public.daily_question_log values ($1, current_date - 3)`, [q(1)]);
  await g.exec(`alter table public.answers add column daily_date date;`);
  await g.query(`insert into public.answers (question_id, user_id, daily_date) values ($1, $2, current_date - 3), ($1, $2, current_date - 3)`, [q(1), U1]);
  let err = null;
  try { await g.exec(MIGRATION); } catch (e) { err = e; }
  check(err && /still have more than one answer/.test(err.message), "migration aborts with a clear message");
  check((await one(g, `select count(*)::int n from pg_indexes where indexname = 'idx_answers_one_per_user_per_daily_publication'`)).n === 0, "no index created");
  check((await one(g, `select count(*)::int n from public.answers`)).n === 2, "no row deleted");
  await g.close();
}

if (failures) { console.error(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nALL DAILY ANSWER PUBLICATION CHECKS PASSED");
