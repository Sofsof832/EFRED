# DB_STATUS — Supabase Tables, Columns & Expected RLS Policies

> Derived entirely from `lib/supabase.ts` and the TypeScript interfaces in `store/index.ts`.
> Does **not** reflect the actual database state — use this as a checklist against the Supabase dashboard.

---

## Tables

### 1. `users`

Touched by: `auth.signUp`, `auth.getUser`, join in `answers.getForQuestion`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK; matches `auth.users.id` |
| `username` | `text` | unique, not null |
| `display_name` | `text` | nullable |
| `avatar_url` | `text` | nullable |
| `language` | `text` | `'de' \| 'ar' \| 'en'` |
| `tier` | `text` | `'junior' \| 'standard' \| 'adult'` |
| `subscription` | `text` | `'free' \| 'premium'` |
| `xp` | `integer` | default 0 |
| `level` | `integer` | default 1 |
| `streak_days` | `integer` | default 0 |
| `total_answers` | `integer` | default 0 |
| `total_wins` | `integer` | default 0 |

**Expected RLS policies:**
```
-- Anyone can read any user row (needed for answer-feed join)
CREATE POLICY "users_select_public" ON users
  FOR SELECT USING (true);

-- A user can only insert their own row
CREATE POLICY "users_insert_own" ON users
  FOR INSERT WITH CHECK (auth.uid() = id);

-- A user can only update their own row
CREATE POLICY "users_update_own" ON users
  FOR UPDATE USING (auth.uid() = id);
```

---

### 2. `questions`

Touched by: `questions.getDaily`, `questions.getByTier`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK |
| `text_de` | `text` | German question text |
| `text_ar` | `text` | Arabic question text |
| `tier` | `text` | e.g. `'junior' \| 'standard' \| 'adult'` |
| `category` | `text` | |
| `is_daily` | `boolean` | flags the daily question |
| `daily_date` | `date` | ISO date string, e.g. `'2026-07-03'` |
| `is_active` | `boolean` | filters inactive questions out |
| `play_count` | `integer` | used for `order by play_count asc` |

**Expected RLS policies:**
```
-- Questions are read-only and public
CREATE POLICY "questions_select_public" ON questions
  FOR SELECT USING (true);
```

---

### 3. `answers`

Touched by: `answers.submit`, `answers.getForQuestion`, `answers.vote` (via join), realtime subscription

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK |
| `question_id` | `uuid` | FK → `questions.id` |
| `user_id` | `uuid` | FK → `users.id`, nullable (guest answers) |
| `text` | `text` | the answer body |
| `style` | `text` | `'funny' \| 'honest' \| 'brave' \| 'empathy'`, nullable |
| `language` | `text` | `'de' \| 'ar' \| 'en'` |
| `room_id` | `uuid` | FK → `rooms.id`, nullable |
| `moderated` | `boolean` | set false on insert, updated by Edge Function |
| `is_flagged` | `boolean` | filtered out in `getForQuestion` |
| `vote_count` | `integer` | incremented by `increment_votes` RPC |
| `is_winner` | `boolean` | set by game logic / Edge Function |

**Expected RLS policies:**
```
-- Anyone can read non-flagged answers (SELECT filter is in app code too)
CREATE POLICY "answers_select_public" ON answers
  FOR SELECT USING (true);

-- Authenticated users can insert their own answers
CREATE POLICY "answers_insert_own" ON answers
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Only service role / Edge Functions may update (moderation, vote_count, is_winner)
-- No UPDATE policy for anon/authed users
```

---

### 4. `votes`

Touched by: `answers.vote`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK (implicit) |
| `answer_id` | `uuid` | FK → `answers.id` |
| `voter_id` | `uuid` | FK → `users.id` (the voting user) |
| `room_id` | `uuid` | nullable; FK → `rooms.id` |

**Constraints expected:**
```sql
UNIQUE (answer_id, voter_id)  -- prevents duplicate votes
```

**Expected RLS policies:**
```
-- Authenticated users can cast a vote
CREATE POLICY "votes_insert_own" ON votes
  FOR INSERT WITH CHECK (auth.uid() = voter_id);

-- Users can read their own votes (optional; not queried directly in code)
CREATE POLICY "votes_select_own" ON votes
  FOR SELECT USING (auth.uid() = voter_id);
```

---

### 5. `rooms`

Touched by: `rooms.subscribeToRoom` (realtime UPDATE), created/joined via Edge Function `room-actions`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK |
| `code` | `text` | 6-char join code, unique |
| `host_id` | `uuid` | FK → `users.id` |
| `question_id` | `uuid` | FK → `questions.id`, nullable |
| `mode` | `text` | e.g. `'party' \| 'fanstage'` |
| `tier` | `text` | |
| `round_number` | `integer` | current round |
| `total_rounds` | `integer` | |
| `is_active` | `boolean` | |
| `is_live_event` | `boolean` | FanStage mode flag |
| `creator_handle` | `text` | nullable; influencer handle for FanStage |

**Expected RLS policies:**
```
-- Anyone in the room can read it (needed for realtime subscription)
CREATE POLICY "rooms_select_participant" ON rooms
  FOR SELECT USING (true);

-- Only service role (Edge Function) inserts/updates rooms
-- No INSERT or UPDATE policy for anon/authed users
```

---

### 6. `room_participants`

Touched by: `rooms.subscribeToRoom` (realtime INSERT), joined/created via Edge Function `room-actions`

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid` | PK |
| `room_id` | `uuid` | FK → `rooms.id` |
| `user_id` | `uuid` | nullable; FK → `users.id` |
| `guest_name` | `text` | nullable; used when no account |
| `score` | `integer` | default 0 |
| `is_ready` | `boolean` | default false |

**Expected RLS policies:**
```
-- Participants of a room can read all other participants in that room
CREATE POLICY "participants_select_in_room" ON room_participants
  FOR SELECT USING (true);

-- Only service role (Edge Function) inserts participants
-- No INSERT policy for anon/authed users directly
```

---

### 7. `daily_stats`

Touched by: `stats.getToday`

| Column | Type | Notes |
|---|---|---|
| `date` | `date` | PK or unique; ISO date string |
| *(other columns)* | — | queried with `select("*")`; exact columns not defined in app code |

**Expected RLS policies:**
```
-- Public read-only
CREATE POLICY "daily_stats_select_public" ON daily_stats
  FOR SELECT USING (true);
```

---

## RPC Functions

### `increment_votes(answer_id uuid)`

Called in `answers.vote` after inserting into `votes`.

```sql
-- Expected implementation (server-side, bypasses RLS)
CREATE OR REPLACE FUNCTION increment_votes(answer_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
AS $$
  UPDATE answers
  SET vote_count = vote_count + 1
  WHERE id = answer_id;
$$;
```

> `SECURITY DEFINER` is required so that authenticated users can trigger the increment without needing direct UPDATE permission on `answers`.

---

## Edge Functions Called

| Function | Endpoint | Triggered by |
|---|---|---|
| `room-actions` | `/functions/v1/room-actions` | `rooms.create`, `rooms.join`, `rooms.closeRound` |
| `moderate-answer` | `/functions/v1/moderate-answer` | `answers.submit` (non-blocking fetch) |

Both are called with the user's JWT (`Authorization: Bearer <access_token>`), so they run with authenticated context server-side and can bypass RLS via the service-role key internally.

---

## Realtime Subscriptions

All wired in `rooms.subscribeToRoom`:

| Table | Event | Filter |
|---|---|---|
| `room_participants` | `INSERT` | `room_id = eq.<room_id>` |
| `answers` | `INSERT` | `room_id = eq.<room_id>` |
| `answers` | `UPDATE` | `room_id = eq.<room_id>` |
| `rooms` | `UPDATE` | `id = eq.<room_id>` |

> Realtime requires `SELECT` RLS to be enabled on each of these tables. Rows that the policy would block are silently dropped from the realtime stream.

---

## Summary Checklist

| Table | Exists? | RLS enabled? | Policies set? |
|---|---|---|---|
| `users` | — | — | — |
| `questions` | — | — | — |
| `answers` | — | — | — |
| `votes` | — | — | — |
| `rooms` | — | — | — |
| `room_participants` | — | — | — |
| `daily_stats` | — | — | — |

Fill in the "Exists / RLS enabled / Policies set" columns from the Supabase dashboard → **Table Editor** and **Authentication → Policies**.
