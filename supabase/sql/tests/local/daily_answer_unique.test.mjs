// daily_answer_unique.sql is OBSOLETE (superseded by
// daily_answer_publication.sql — tested in daily_answer_publication.test.mjs).
// This only proves the obsolete file is inert: running it aborts at its
// first statement and creates nothing.
//
//   node supabase/sql/tests/local/daily_answer_unique.test.mjs
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const OBSOLETE = readFileSync(join(here, "..", "..", "daily_answer_unique.sql"), "utf8");

let failures = 0;
const check = (c, m) => { if (c) console.log("  ok   " + m); else { failures++; console.log("  FAIL " + m); } };

const db = new PGlite();
await db.exec(`
  create table public.answers (id uuid primary key default gen_random_uuid(), question_id uuid not null,
    user_id uuid, room_id uuid, is_profile_question boolean not null default false);
  insert into public.answers (question_id, user_id) values (gen_random_uuid(), gen_random_uuid());`);
let err = null;
try { await db.exec(OBSOLETE); } catch (e) { err = e; }
check(err && /OBSOLETE/.test(err.message), "running the obsolete file aborts with the OBSOLETE message");
const idx = (await db.query(`select count(*)::int n from pg_indexes where indexname = 'idx_answers_one_daily_per_user_per_question'`)).rows[0].n;
check(idx === 0, "its (question, user) index is never created");
check((await db.query(`select count(*)::int n from public.answers`)).rows[0].n === 1, "no row touched");
await db.close();

if (failures) { console.error(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nOBSOLETE FILE IS INERT");
