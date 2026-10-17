// Local test for supabase/sql/daily_picker_exclusions.sql (Block 2A) on an
// in-memory Postgres (PGlite), same approach as run.mjs in this folder.
//
//   npm i --no-save @electric-sql/pglite
//   node supabase/sql/tests/local/daily_picker_exclusions.test.mjs
//
// The CURRENT picker and ensure_daily_questions() are read from the repo
// files at runtime (new_questions_priority.sql / daily_slot_groups.sql), so
// the baseline is the real definition, not a copy. EXECUTE privileges are
// simulated with Supabase-like roles (anon/authenticated/service_role +
// default privileges) and a non-superuser function owner; RLS, pg_cron and
// other triggers of the live database are not here.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const sqlDir = join(here, "..", "..");
const read = (f) => readFileSync(join(sqlDir, f), "utf8");
const extractFn = (src, name) => {
  const start = src.indexOf(`create or replace function public.${name}`);
  if (start < 0) throw new Error(`${name} not found`);
  const end = src.indexOf("$$;", src.indexOf("as $$", start) + 5);
  return src.slice(start, end + 3);
};

const CURRENT_PICKER = extractFn(read("new_questions_priority.sql"), "_pick_daily_fallback_candidate");
const ENSURE = extractFn(read("daily_slot_groups.sql"), "ensure_daily_questions");
const MIGRATION = read("daily_picker_exclusions.sql");
const ROLLBACK = read("daily_picker_exclusions_rollback.sql");

const STUB = `
create type public.question_type as enum ('hypothetical','confession','memory','dilemma','hot_take',
  'prediction','persuade','superlative','judgment','perspective');
create type public.question_tier as enum ('junior','standard','adult');
create table public.questions (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  tier public.question_tier not null default 'standard',
  category text not null default 'general',
  is_active boolean not null default true,
  is_daily boolean not null default false,
  daily_date date,
  daily_slot smallint,
  source text,
  question_type public.question_type not null default 'hypothetical',
  is_new boolean not null default false,
  profile_owner_id uuid,
  submitted_by_user_id uuid
);
create table public.daily_question_log (question_id uuid not null, daily_date date not null);
`;

let failures = 0;
const check = (cond, msg) => { if (cond) console.log("  ok   " + msg); else { failures++; console.log("  FAIL " + msg); } };

async function fresh(picker) {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(picker);
  await db.exec(ENSURE);
  return db;
}
const add = (db, label, cols = {}) => {
  const keys = ["label", ...Object.keys(cols)];
  const vals = [label, ...Object.values(cols)];
  const ph = vals.map((_, i) => `$${i + 1}`).join(",");
  return db.query(`insert into public.questions (${keys.join(",")}) values (${ph}) returning id`, vals);
};
const pickLabels = async (db, types, n = 60) => {
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    const r = await db.query(
      // Evaluated ONCE per call (CTE) — the function is volatile (random()), so
      // putting it in a WHERE would re-run it per row.
      `with p as (select public._pick_daily_fallback_candidate(current_date, $1::public.question_type[]) as id)
       select q.label from p left join public.questions q on q.id = p.id`,
      [types]
    );
    seen.add(r.rows[0]?.label ?? null);
  }
  return seen;
};
const UID = "00000000-0000-0000-0000-000000000001";
const S2 = "{hypothetical,superlative,perspective}";
const S3 = "{confession,memory}";

async function seedIneligibleOnly(db) {
  await add(db, "profile", { category: "profile", profile_owner_id: UID });
  await add(db, "community", { category: "community", submitted_by_user_id: UID });
  await add(db, "debate", { category: "debate" });
  await add(db, "adult", { category: "general", tier: "adult" });
  await add(db, "couple", { category: "couple_deep" });
  await add(db, "impostor", { category: "impostor" });
}

console.log("Baseline (current repo definition):");
{
  const db = await fresh(CURRENT_PICKER);
  await seedIneligibleOnly(db);
  const seen = await pickLabels(db, S2);
  check(["profile", "community", "debate", "adult"].some((l) => seen.has(l)),
    "current picker CAN auto-pick profile/community/debate/adult (the bug this fixes)");
  check(!seen.has("couple") && !seen.has("impostor"), "current picker already excludes couple/impostor");
}

console.log("With daily_picker_exclusions.sql:");
{
  const db = await fresh(CURRENT_PICKER);
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // idempotent
  await seedIneligibleOnly(db);
  const seen = await pickLabels(db, S2);
  check(seen.size === 1 && seen.has(null), "only ineligible rows -> picker returns null in every tier (incl. tier 3)");

  await add(db, "general-s2", { question_type: "perspective" });
  await add(db, "junior-s2", { tier: "junior", question_type: "superlative" });
  const seen2 = await pickLabels(db, S2, 120);
  check([...seen2].every((l) => l === "general-s2" || l === "junior-s2"), "eligible rows only (standard/junior general)");
  check(seen2.has("general-s2") && seen2.has("junior-s2"), "both eligible rows still reachable");
}
{
  const db = await fresh(CURRENT_PICKER);
  await db.exec(MIGRATION);
  await add(db, "new-s3", { question_type: "confession", is_new: true });
  await add(db, "old-s3", { question_type: "memory" });
  await add(db, "new-s1", { question_type: "dilemma", is_new: true });
  const s3 = await pickLabels(db, S3, 40);
  check(s3.size === 1 && s3.has("new-s3"), "Tier 0 (is_new) still wins, and only within the slot's type group");

  const old = (await db.query(`select id from public.questions where label = 'old-s3'`)).rows[0].id;
  const nw = (await db.query(`select id from public.questions where label = 'new-s3'`)).rows[0].id;
  await db.query(`update public.questions set is_new = false where id = $1`, [nw]);
  await db.query(`insert into public.daily_question_log values ($1, current_date - 5)`, [old]);
  const fresh30 = await pickLabels(db, S3, 40);
  check(fresh30.size === 1 && fresh30.has("new-s3"), "30-day repeat block kept (Tier 1 skips recently used)");
  await db.query(`insert into public.daily_question_log values ($1, current_date - 2)`, [nw]);
  const relaxed = await pickLabels(db, S3, 60);
  check(relaxed.has("old-s3") && relaxed.has("new-s3"), "Tier 2 still relaxes the repeat block when everything is recent");
}

console.log("ensure_daily_questions() integration:");
{
  const db = await fresh(CURRENT_PICKER);
  await db.exec(MIGRATION);
  // Admin staged a community question into slot 2 (daily_date null = staged, not confirmed).
  await add(db, "staged-community", { category: "community", submitted_by_user_id: UID, is_daily: true, daily_slot: 2 });
  await add(db, "auto-s1", { question_type: "hot_take" });
  await add(db, "auto-s3", { question_type: "memory" });
  await add(db, "debate-s1", { category: "debate", question_type: "hot_take" });
  await db.query(`select public.ensure_daily_questions()`);
  const rows = (await db.query(
    `select label, daily_slot, daily_date = current_date as today, source from public.questions where is_daily order by daily_slot`
  )).rows;
  const bySlot = Object.fromEntries(rows.map((r) => [r.daily_slot, r]));
  check(bySlot[2]?.label === "staged-community" && bySlot[2].today, "admin-staged community question is published, not replaced");
  check(bySlot[1]?.label === "auto-s1" && bySlot[1].source === "auto", "cron fill picks the eligible slot-1 row, never debate");
  check(bySlot[3]?.label === "auto-s3", "slot 3 filled");
  await db.query(`select public.ensure_daily_questions()`);
  const again = (await db.query(`select count(*)::int n from public.questions where is_daily and daily_date = current_date`)).rows[0].n;
  check(again === 3, "second run is a no-op (3 published)");
}

console.log("EXECUTE privileges (Supabase-like roles):");
// Supabase grants EXECUTE on new functions in public to anon/authenticated/
// service_role via default privileges — that is how production ended up
// with anon/authenticated on the picker. Functions are owned by a
// NON-superuser (app_owner) so privilege checks are real (PGlite's own
// user is a superuser and would pass every check).
const PICKER_SIG = "public._pick_daily_fallback_candidate(date, public.question_type[])";
const ENSURE_GRANTS = `
revoke all on function public.ensure_daily_questions() from public;
grant execute on function public.ensure_daily_questions() to anon, authenticated;`;
async function supabaseLike({ ensure = ENSURE, pickerOwner = "app_owner" } = {}) {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create role app_owner nologin; create role other_owner nologin; create role cron_user nologin;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  await db.exec(STUB);
  await db.exec(`grant all on all tables in schema public to app_owner, other_owner;`);
  await db.exec(CURRENT_PICKER + `\nrevoke all on function ${PICKER_SIG} from public;`);
  await db.exec(ensure + ENSURE_GRANTS);
  await db.exec(`alter function ${PICKER_SIG} owner to ${pickerOwner};
                 alter function public.ensure_daily_questions() owner to app_owner;
                 grant execute on function public.ensure_daily_questions() to cron_user;`);
  return db;
}
const asRole = async (db, role, sql) => {
  await db.exec(`set role ${role}`);
  try { return { ok: true, res: await db.query(sql) }; }
  catch (e) { return { ok: false, err: e.message }; }
  finally { await db.exec("reset role"); }
};
const CALL_PICKER = `select public._pick_daily_fallback_candidate(current_date, '{hot_take}'::public.question_type[]) as id`;
const seedThreeSlots = async (db) => {
  await add(db, "s1", { question_type: "hot_take" });
  await add(db, "s2", { question_type: "perspective" });
  await add(db, "s3", { question_type: "memory" });
  await add(db, "debate-s1", { category: "debate", question_type: "hot_take" });
};
const publishedToday = async (db) => (await db.query(
  `select label from public.questions where is_daily and daily_date = current_date order by daily_slot`)).rows.map((x) => x.label);
const resetDaily = (db) => db.exec(`update public.questions set is_daily = false, daily_slot = null, daily_date = null, source = null;
                                     delete from public.daily_question_log;`);
const pickerDef = async (db) => (await db.query(`select pg_get_functiondef('${PICKER_SIG}'::regprocedure) d`)).rows[0].d;
{
  const db = await supabaseLike();
  await seedThreeSlots(db);
  for (const role of ["anon", "authenticated"]) {
    const pre = await asRole(db, role, CALL_PICKER);
    check(pre.ok, `before: ${role} CAN call the picker directly (reproduces production check 5)`);
  }

  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // idempotent incl. guards and revoke
  check((await pickerDef(db)).includes("profile_owner_id"), "migration applied (Block 2A body live), re-run OK");

  for (const role of ["anon", "authenticated"]) {
    const r = await asRole(db, role, CALL_PICKER);
    check(!r.ok && /permission denied/.test(r.err), `after: ${role} direct picker call -> permission denied`);
  }
  const sr = await asRole(db, "service_role", CALL_PICKER);
  check(sr.ok, "service_role unchanged (still can execute)");
  const own = await asRole(db, "app_owner", CALL_PICKER);
  check(own.ok && own.res.rows[0].id, "owner (internal caller) can still execute and gets a candidate");

  for (const role of ["anon", "authenticated", "cron_user"]) {
    await resetDaily(db);
    const r = await asRole(db, role, "select public.ensure_daily_questions()");
    const labels = await publishedToday(db);
    check(r.ok && JSON.stringify(labels) === '["s1","s2","s3"]',
      `${role} -> ensure_daily_questions() still fills all 3 slots via the picker (${r.ok ? labels.join(",") : r.err})`);
  }

  const acl = (await db.query(`select proacl::text a from pg_proc where oid = '${PICKER_SIG}'::regprocedure`)).rows[0].a;
  check(!/(^|[{,])(anon|authenticated)=/.test(acl) && !/(^|[{,])=X/.test(acl), `ACL has no PUBLIC/anon/authenticated entry: ${acl}`);

  // The read-only precheck block 2 now reports row 5 OK.
  const b2 = (await db.query(read("daily_picker_exclusions_precheck_block2.sql"))).rows;
  check(b2.find((x) => x.nr === 5).status === "OK", `precheck block2 row 5 OK: ${b2.find((x) => x.nr === 5).detail}`);
  check(b2.find((x) => x.nr === 3).detail.startsWith("ALREADY MIGRATED"), "precheck block2 row 3 = ALREADY MIGRATED");
  await db.close();
}
{
  // Guard (1): ensure_daily_questions() not SECURITY DEFINER -> abort before any change.
  const invoker = ENSURE.replace(/security definer/i, "security invoker");
  const db = await supabaseLike({ ensure: invoker });
  let err = null;
  try { await db.exec(MIGRATION); } catch (e) { err = e.message; }
  check(err && /not SECURITY DEFINER/.test(err), "guard 1: SECURITY INVOKER ensure -> migration raises");
  check(!(await pickerDef(db)).includes("profile_owner_id"), "guard 1: picker body unchanged");
  check((await asRole(db, "anon", CALL_PICKER)).ok, "guard 1: grants unchanged");
  await db.close();
}
{
  // Guard (1): ensure_daily_questions() missing.
  const db = new PGlite();
  await db.exec(STUB); await db.exec(CURRENT_PICKER);
  let err = null;
  try { await db.exec(MIGRATION); } catch (e) { err = e.message; }
  check(err && /ensure_daily_questions\(\) not found/.test(err), "guard 1: missing ensure_daily_questions -> migration raises");
  await db.close();
}
{
  // Guard (2): picker owned by another role and ensure's owner has EXECUTE
  // only via the anon/authenticated path -> after the revoke the internal
  // call would fail, so the migration must raise and roll back.
  const db = await supabaseLike({ pickerOwner: "other_owner" });
  await db.exec(`grant anon to app_owner`); // owner's only route to EXECUTE
  let err = null;
  try { await db.exec(MIGRATION); } catch (e) { err = e.message; }
  check(err && /cannot execute the picker|can still execute/.test(err), `guard 2 raises: ${err}`);
  check(!(await pickerDef(db)).includes("profile_owner_id"), "guard 2: whole run rolled back (picker body unchanged)");
  check((await asRole(db, "anon", CALL_PICKER)).ok, "guard 2: anon grant rolled back too");
  // Same setup with an explicit grant to the owner -> passes.
  await db.exec(`grant execute on function ${PICKER_SIG} to app_owner`);
  await db.exec(MIGRATION);
  await seedThreeSlots(db);
  const r = await asRole(db, "authenticated", "select public.ensure_daily_questions()");
  check(r.ok && (await publishedToday(db)).length === 3, "with explicit owner grant: migration passes, ensure fills 3 slots");
  await db.close();
}

console.log("Rollback:");
{
  const db = await fresh(CURRENT_PICKER);
  await db.exec(MIGRATION);
  await db.exec(ROLLBACK);
  const def = (await db.query(
    `select pg_get_functiondef('public._pick_daily_fallback_candidate(date, public.question_type[])'::regprocedure) d`
  )).rows[0].d;
  check(!def.includes("profile_owner_id"), "rollback restores the pre-2A definition");
  const n = (await db.query(
    `select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = '_pick_daily_fallback_candidate'`
  )).rows[0].n;
  check(n === 1, "still exactly one overload (no signature collision)");
}

if (failures) { console.error(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nALL DAILY PICKER CHECKS PASSED");
