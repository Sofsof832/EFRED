// Runs the App Store readiness migrations + supabase/sql/tests/
// app_store_readiness_tests.sql against an in-memory Postgres (PGlite) with
// a stub of the live schema (stub_schema.sql: the touched tables with the
// live FK delete rules, CHECK constraints, auth.uid(), is_admin(),
// check_comment_text() and a verbatim copy of admin_review_report).
//
//   npm i --no-save @electric-sql/pglite
//   node supabase/sql/tests/local/run.mjs            # all fixes -> must pass
//   node supabase/sql/tests/local/run.mjs mutants    # each fix left out -> must fail
//   node supabase/sql/tests/local/run.mjs twice      # every migration applied twice
//
// This proves the SQL logic. It does NOT replace running the test file on
// the real database after the migrations (roles/RLS/other triggers differ).
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const sqlDir = join(here, "..", "..");
const files = [
  "account_deletion_profile_question_fix.sql",
  "answer_content_filter.sql",
  "block_enforcement.sql",
  "user_suspension.sql",
  "notification_block_visibility.sql",
  "user_suspension_extend.sql",
];
const read = (p) => readFileSync(p, "utf8");
const stub = read(join(here, "stub_schema.sql"));
const tests = read(join(sqlDir, "tests", "app_store_readiness_tests.sql"));

async function run(skip, times = 1) {
  const db = new PGlite();
  await db.exec(stub);
  for (let i = 0; i < times; i++) for (const f of files) if (f !== skip) await db.exec(read(join(sqlDir, f)));
  await db.exec(tests);
  const left = await db.query("select count(*)::int as n from public.users");
  return left.rows[0].n;
}

if (process.argv[2] === "twice") {
  // idempotency: every migration applied twice, then the full test file
  try { await run(null, 2); console.log("IDEMPOTENT: all migrations applied twice, tests pass"); }
  catch (e) { console.error("FAILED (twice):", e.message); process.exit(1); }
} else if (process.argv[2] === "mutants") {
  let ok = true;
  for (const skip of files) {
    try { await run(skip); console.log(`without ${skip}: tests PASSED — fix not covered!`); ok = false; }
    catch (e) { console.log(`without ${skip}: tests fail as expected (${e.message.split("\n")[0]})`); }
  }
  process.exit(ok ? 0 : 1);
} else {
  try {
    const left = await run(null);
    console.log(`ALL READINESS TESTS PASSED (rows left after rollback: ${left})`);
  } catch (e) {
    console.error("FAILED:", e.message);
    process.exit(1);
  }
}
