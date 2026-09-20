# EFRED — Phase 1 Social Architecture & Product Blueprint

**Date:** 2026-09-15
**Scope:** Read-only analysis. No application code, SQL, schema, or dependencies were modified to produce this document.
**Method:** Direct source reads of `app/(tabs)/feed.tsx`, `lib/supabase.ts`'s `social`/`users`/`reactions`/`comments`/`notifications` namespaces, and every feed/social-graph-relevant SQL file (`feed_optimization.sql`, `feed_fix.sql`, `follows_table.sql`, `comments.sql`, `reactions.sql`, `notifications.sql`, `leaderboard.sql`, `admin_stats.sql`, `record_answer_stats_rpc.sql`, `notify_engagement.sql`, `database/schema.sql`), cross-checked against `TECHNICAL_HANDOFF.md` and `EFRED_FILE_MAP.md`. Every claim below is sourced from current code, not inferred or carried from stale docs (`README.md`/`ARCHITECTURE.md` are known-stale per the handoff and were not used as evidence here).

---

## 1. Executive Summary

EFRED already has the full *skeleton* of a social network — follows, reactions, comments, notifications, profiles, sharing, moderation, a leaderboard — wired to a real Postgres backend with RLS. What it does **not** have yet is anything resembling a feed *algorithm*. The current Feed tab is a single, unpaginated, purely reverse-chronological query over one join level (people you follow → their non-room answers), with zero ranking, zero personalization, zero "seen" tracking, and zero content-type diversity. It is a "Following" tab wearing a Feed tab's clothes — there is no "For You" concept anywhere in the product today.

The good news for a Feed 2.0 effort: the *raw signal* a recommender would need mostly already exists as first-class rows (reactions, comments, follows, XP events, companion style, language, question type) — it's just never been read back out for ranking, only written forward for display counts. The bad news: there is no event/analytics layer at all (confirmed by direct search — no view/impression/session tracking exists anywhere in the codebase), no pagination on the one query that would need it most, and the content model is single-type (`answers` only) with no notion of a generic "feed item."

The core structural gap blocking a For You feed is not the social graph (it's fine) — it's three things: (1) **no pagination**, so no second page even for Following ever loads, (2) **no interaction logging** beyond the final-state tables (reactions/comments/follows themselves), so there's no way to reconstruct "did this user see this item and skip it," and (3) **no ranking surface** — `get_feed()` is a flat SQL `SELECT ... ORDER BY created_at DESC LIMIT`, not a scored/ranked function, so introducing ranking means replacing the function's core, not tuning a parameter.

---

## 2. Current Feed Architecture

### 2.1 What it is, precisely

`app/(tabs)/feed.tsx` calls `social.getFeed(user.id)` (`lib/supabase.ts:1701`), which calls the Postgres RPC `get_feed(p_user_id, p_limit default 20)`. The **live** definition of `get_feed` is the one at the bottom of `supabase/sql/comments.sql` (lines 372–417) — it supersedes an earlier, narrower version in `feed_optimization.sql`, which is kept in the repo only because `comments.sql`'s `CREATE OR REPLACE` depends on the function already existing on a fresh database.

Current `get_feed` logic, verbatim in effect:

```sql
select a.id, a.text, a.style, a.vote_count, a.is_winner, a.created_at, a.user_id,
       q.text_de, q.text_ar, u.username, u.avatar_url, u.level
from public.answers a
join public.questions q on q.id = a.question_id
join public.users u on u.id = a.user_id
where a.user_id in (select following_id from public.follows where follower_id = p_user_id)
  and a.is_flagged = false
  and a.room_id is null
  and not exists (select 1 from public.blocked_users b
                  where b.blocker_user_id = p_user_id and b.blocked_user_id = a.user_id)
order by a.created_at desc
limit p_limit;
```

### 2.2 Selection

Feed-eligible = an `answers` row where: the author is someone `p_user_id` follows, `is_flagged = false` (not auto-hidden by moderation/reports), `room_id is null` (excludes every Party/Couple/Whosaidit/Impostor/Guessme room answer — only "solo" context answers, in practice almost entirely the daily-question flow, are eligible), and the author is not blocked by the viewer.

### 2.3 Ordering

Pure `created_at desc`. No secondary sort, no weighting by reactions/comments/recency-decay, no randomization, no diversity constraint. It is a strict "who I follow, newest first" feed — closer to a raw SQL `SELECT` than a "Following" feed on any mainstream social app (most of which at least de-duplicate bursts or float high-engagement items).

### 2.4 Filters applied

Three, all server-side inside the RPC: not flagged, not room-scoped, not from a blocked author. A fourth filter exists but is **client-side only**: `app/(tabs)/feed.tsx:169/175` additionally filters `hiddenIds` (answers the current viewer just reported, removed from view instantly without waiting for the moderation queue) and re-filters `blockedUserIds` (a just-now block action from within `CommentSection`, applied to the already-fetched array so the UI doesn't wait for a refetch). The server-side `blocked_users` NOT EXISTS clause is the actual, durable filter for blocking — the client-side set only smooths the current session's UX for a block/report action taken seconds ago.

### 2.5 Pagination

**None.** `get_feed`'s only page-control knob is `p_limit`, called with the default `20` and never varied. There is no `offset`, no cursor (`created_at < last_seen_created_at`), no "load more" affordance in `feed.tsx`, and the `ScrollView` has no `onScroll`/`onEndReached` handler at all — it's a plain `ScrollView`, not a `FlatList`, so infinite scroll isn't even structurally possible without a rewrite. **A user who follows enough people to produce more than 20 recent answers will never see anything older than the 20th-most-recent, ever, through the Feed tab.** Pull-to-refresh (`RefreshControl`) re-runs the identical unpaginated query — it can bring newer items to the top but cannot reach further back.

### 2.6 Volume loaded

Exactly one call, fixed at 20 rows, per screen mount / focus-refetch / pull-to-refresh. No prefetching, no windowing.

### 2.7 Blocked-user filtering: server-side or client-side?

**Both, redundantly, by design** — server-side is the actual data guarantee (`get_feed`'s `NOT EXISTS` clause against `blocked_users`), client-side is a same-session smoothing layer for an action just taken (see 2.4). This is documented candidly in `feed.tsx`'s own comments (lines 42–52) as intentional, not an oversight.

### 2.8 Can already-seen content reappear?

**Yes, unconditionally, every time.** There is no seen/viewed state stored anywhere — no `feed_impressions` table, no per-user "last seen answer id" cursor, no client-side persisted "already shown" set beyond the current in-memory session's `hiddenIds` (which only tracks *reported* items, not merely-viewed ones). Every fetch re-runs the same `ORDER BY created_at DESC LIMIT 20` query; if nothing new has been posted by people you follow since your last visit, you see the exact same 20 items again, in the exact same order, indefinitely.

### 2.9 Is the current feed personalized?

**No**, beyond the coarse personalization implicit in "who you follow." There is no signal about which of your follows you engage with more, what content types you react to, your language, your companion style, or your answer history feeding into selection or ordering. Two users who follow the identical set of people see the identical feed, item-for-item, order-for-order (modulo their own block/report state).

### 2.10 Ranking signals that exist *in the query* today

None beyond the implicit "follow" edge itself. `vote_count` and `is_winner` are *selected* by the query (present in the returned row shape and in `lib/supabase.ts`'s reshaping) but are **not used in `ORDER BY` or `WHERE`** — they're dead weight in this RPC's output, likely vestigial from `answers`' Party-mode-era columns, since `feed.tsx`'s `FeedEntry` interface (lines 18–27) doesn't even destructure `vote_count`/`is_winner` from the mapped rows. Reaction counts and comment counts — the two engagement signals someone would actually want to rank by — are **not joined into `get_feed` at all**; they're fetched per-answer, on-demand, by the separately-mounted `<ReactionBar>` and `<CommentSection>` child components once a row is already on screen. This means the ranking-relevant numbers exist in the database (`reactions`, `comments` tables) but are structurally invisible to the query that decides *what to show and in what order* — they only become visible after an item has already been selected and rendered.

### 2.11 What information is already available for future ranking

Substantial — see §3 for the full signal inventory. The short version: reactions (table + counts), comments (table + counts + a "comment of the day" RPC that already does per-answer engagement scoring elsewhere in the codebase), follows (graph), XP events (append-only interaction log, though not per-content), companion style (derived, not stored), language, question type/category, and answer recency are all real, queryable data today. None of it currently touches `get_feed`.

---

## 3. Existing Social Graph

```
User ──follows──▶ User            (public.follows: follower_id, following_id)
User ──answers──▶ Question         (public.answers: user_id, question_id)
User ──reacts (emoji)──▶ Answer    (public.reactions: user_id, answer_id, emoji)
User ──comments──▶ Answer          (public.comments: user_id, answer_id, text)
User ──blocks──▶ User              (public.blocked_users: blocker_user_id, blocked_user_id)
User ──reports──▶ Answer/Comment   (public.reports, public.comment_reports)
Actor-event ──▶ Notification ──▶ Recipient   (public.notifications: type follow|comment|reaction)
User ──has──▶ Profile              (public.users: bio, avatar_url, level, xp, streak_days, win_streak, language)
User ──shares──▶ (ephemeral, off-app; no DB row — see §3.6)
```

### 3.1 Tables

| Table | Key columns | Purpose |
|---|---|---|
| `follows` | `follower_id`, `following_id`, unique pair, self-follow blocked | Directed follow graph. Backs Feed and `get_friends_leaderboard`. |
| `answers` | `user_id`, `question_id`, `room_id` (null = feed-eligible), `style`, `language`, `vote_count`, `is_winner`, `is_flagged`, `created_at` | The only content type the feed currently surfaces. |
| `reactions` | `answer_id`, `user_id`, one row per (user, answer), `emoji` restricted to the 4 companion-mapped emoji | Engagement signal + companion-progression driver. |
| `comments` | `answer_id`, `user_id`, `text`, `is_flagged`, `report_count` | Discussion layer under any answer. |
| `blocked_users` | `blocker_user_id`, `blocked_user_id` | Negative signal / hard exclusion. |
| `reports` / `comment_reports` | `reporter_id`/`user_id`, target id, `reason`, auto-hide at 3 | Moderation queue, also a (currently unused) negative-quality signal. |
| `notifications` | `recipient_user_id`, `actor_user_id`, `type` (follow/comment/reaction), `answer_id`, `comment_id`, `is_read` | Return-visit driver; also a raw interaction log by side effect. |
| `xp_events` | `user_id`, `amount`, `created_at` | Append-only reward log — not tied to *which* content, only that an action of some type happened. |
| `users` | `xp`, `level`, `streak_days`, `win_streak`, `language`, `bio` | Profile + activity-derived fields. |

### 3.2 RPCs (social-graph-relevant)

`get_feed`, `get_style_counts`, `toggle_reaction`, `post_comment`/`get_comments_for_answer`, `get_friends_leaderboard`, `get_global_leaderboard`, `get_my_global_rank`, `get_answer_of_the_day`, `get_featured_comment_today`.

### 3.3 Triggers

Notification rows for `follow`/`comment`/`reaction` are created entirely by DB triggers per `notifications.sql` — never a client-side insert (confirmed in handoff §6.10, consistent with `notify_engagement.sql`'s framing of the Edge Function push as a downstream *consumer* of an already-created row, not the creator). Reaction toggling has its own trigger-adjacent logic (`toggle_reaction`) that also awards the answer author +2 XP. `check_comment_text` runs pre-insert as a banned-word gate; an auto-hide trigger fires at `report_count >= 3` on both `reports` and `comment_reports`.

### 3.4 Edge Functions

`notify-engagement` (fires after a comment/reaction/follow succeeds — a fire-and-forget push, JWT-verified actor, never blocks the underlying action on failure); `moderate-answer` (AI moderation on new answers, upstream of whether an answer is even eligible to appear in any feed).

### 3.5 Client methods (`lib/supabase.ts`'s `social` namespace)

`followUser`/`unfollowUser`/`isFollowing`, `getFollowers`/`getFollowing` (counts), `getFollowersList`/`getFollowingList` (paginated to `limit=100`, one round trip, no cursor beyond that), `getFollowingAmong` (batch pre-check for search results), `searchUsers` (`ilike` substring match, `limit=20`, no ranking beyond DB row order), `getFeed`, `getFriendsLeaderboard`, `getGlobalLeaderboard`, `getMyGlobalRank`.

### 3.6 Sharing

Not a graph edge at all today — `lib/share.ts`'s `captureAndShare()` renders an off-screen `<ShareCard>` to an image and hands it to the OS share sheet (`expo-sharing`). There is no `shares` table, no record of who shared what or to where, no share-count signal anywhere in the database. A share is invisible to the backend the moment it leaves the device.

---

## 4. Available Ranking Signals

| Signal | Status | Detail |
|---|---|---|
| Follow graph | **AVAILABLE NOW** | `follows` table, indexed both directions. |
| Reaction counts (per answer, per emoji) | **AVAILABLE NOW** | `reactions` table; `toggle_reaction`/`get_answer_reactions`-style queries already exist for display. Not joined into `get_feed`. |
| Reaction *type* (emoji → style mapping) | **AVAILABLE NOW** | Fixed 4-emoji set mapped to `funny/brave/honest/empathy`; could weight ranking by which styles a *viewer* tends to react to. |
| Comment counts | **AVAILABLE NOW** | `comments` table; count is a trivial aggregate, not currently precomputed anywhere. |
| Comment recency/"comment of the day" | **AVAILABLE NOW** | `highlight_comment.sql`'s `get_featured_comment_today` already implements a per-day engagement pick — proves the query pattern exists, just scoped to one card on Heute, not the feed. |
| Shares | **NOT AVAILABLE** | No `shares` table; `captureAndShare()` is fire-and-forget to the OS, no DB row. |
| Profile views | **NOT AVAILABLE** | No view/impression tracking of any kind exists in the codebase (confirmed by repo-wide search — zero hits for view/impression/seen/session tracking outside two unrelated matches). |
| Answer age / recency | **AVAILABLE NOW** | `answers.created_at`, already the sole sort key. |
| Question type/category | **AVAILABLE NOW** | `questions.question_type` (10-value enum), `questions.category` — not joined into `get_feed` at all today (not even selected). |
| User's own answer history | **AVAILABLE NOW** | `answers.user_id`, `answers.style`; `getOwnHistory`/`getOwnForQuestion` already exist as read paths. |
| User's interaction history (what they've reacted to/commented on) | **AVAILABLE NOW, but not aggregated** | Raw rows exist in `reactions`/`comments` keyed by `user_id`; no rollup/materialized view computes "this user tends to react to `hot_take` questions" today. |
| User's language | **AVAILABLE NOW** | `users.language`, `answers.language`. Not used to filter/weight Feed today (Feed shows whatever language the answer text happens to be in; the UI only shows `question.text_de`/`text_ar`, so an English-preferring viewer already sees German/Arabic question text in Feed — a real, unaddressed gap independent of any future ranking work). |
| Companion style (dominant) | **AVAILABLE, but derived, not stored** | Computed live per profile view via `get_style_counts` (counts *received* reactions, not a stored column) — usable as a ranking input but would need either caching or a live subquery per candidate, not a simple `WHERE`. |
| XP / level | **AVAILABLE NOW** | `users.xp`/`.level` — a coarse "how active/invested is this author" proxy. |
| Popularity (aggregate) | **PARTIALLY AVAILABLE** | Derivable from `reactions`/`comments` counts per answer; no precomputed "trending" or `hot_score` column exists. |
| Recency-decay / freshness scoring | **NOT AVAILABLE** | No decay function or scored ranking exists anywhere in SQL — every ranked list in the app (`get_feed`, `get_global_leaderboard`, `get_friends_leaderboard`) is a flat `ORDER BY` on a single column. |
| Social affinity (how often viewer engages with a specific followed author) | **NOT AVAILABLE** | Would require aggregating `reactions`/`comments` by `(viewer, author)` pair — the raw rows support it, nothing computes it today. |
| Negative feedback (skip, "not interested," extra scroll-past) | **NOT AVAILABLE** | No such signal is captured; reports/blocks are the only negative signals that exist, and both are terminal/hard (hide forever), not gradient inputs to a ranker. |
| Seen-content tracking | **NOT AVAILABLE** | Confirmed in §2.8 — no impressions table or cursor of any kind. |
| Session/analytics events | **NOT AVAILABLE AT ALL** | Zero instrumentation anywhere in the app — no PostHog/Sentry/analytics SDK integrated (confirmed in `TECHNICAL_HANDOFF.md` §2 and independently re-confirmed here by repo-wide search), no custom event table. This is the single largest gap for building any real ranking system. |
| Blocked/reported status | **AVAILABLE NOW** | `blocked_users`, `reports`/`comment_reports`, already enforced as hard filters. |
| Guest vs. logged-in identity | **AVAILABLE NOW (as an absence)** | `answers.user_id is null` = guest; guests are already structurally invisible to Feed (can't be followed, no identity to follow). |

---

## 5. Feed Content Model

### 5.1 What a feed item is today

Exactly one type: **a daily-question `answers` row with `room_id is null`.** Nothing else is eligible — no questions-without-answers, no profile/follow events, no game results, no community-submitted-question announcements, no companion-evolution milestones, no comments-as-first-class-items.

### 5.2 What other content types exist in the product but are NOT feed-eligible today

- **Party/room-mode answers** (Party, Couple, Whosaidit, Impostor, Guessme) — explicitly excluded by `room_id is not null` (this exclusion was itself a 2026-08 bug fix, per `comments.sql`'s own header — these answers used to leak into Feed before the `room_id is null` filter was added).
- **"Antwort des Tages" / "Kommentar des Tages"** — these already exist as ranked, engagement-scored picks (`get_answer_of_the_day`, `get_featured_comment_today`), but only ever render as a fixed single card on the Heute screen, never as Feed items.
- **Weekly Archive entries** — a horizontal strip on Heute, own route (`app/question/[id].tsx`), not part of Feed.
- **Companion evolution / stage-up moments** — a one-shot local signal (`pendingEvolution` in `useProgressStore`), never persisted as a shareable/feed-able event.
- **New follower / follow-back suggestions** — exist only as a notification, never as a feed card.
- **Community-submitted question credit** ("💡 von @username") — shown inline on the question card itself, not as an independent feed item.
- **Journey/Badge completions, Time Capsule reveals** — entirely local-screen features, no social surface at all.
- **Party-mode results/wins** — shareable via `ShareCard` (goes to the OS share sheet, leaves the app, no DB record) but never appear as an in-app feed item for followers to see.

### 5.3 Product recommendation: which content types should become feed content

This is a product recommendation, not a scoped implementation:

1. **Daily answers (current)** — keep as the backbone content type; this is the highest-density, highest-quality content in the app (moderated, always has a question+text+author).
2. **"Answer of the Day" / "Comment of the Day" picks, un-siloed from Heute** — these already have engagement-based selection logic; surfacing them as ranked Feed items (not just a fixed Heute card) is close to free.
3. **Party-mode highlight moments** (a room's winning answer, a notably funny Impostor reveal) — high production-value content that currently evaporates the moment a room ends. Would need an explicit "publish to feed" step (author or system-triggered) since room answers are currently *never* feed-eligible by design, for good reason (they're often anonymous/in-context — see §5.2).
4. **Milestone/social-proof events** (companion evolution, badge earned, streak milestone, "your answer was Answer of the Day") — low-cost, high-identity-value content type; common in social apps as a light "activity" feed item distinct from primary content, and a natural hook for "discover this person" (§6).
5. **New-follower announcements / mutual-follow prompts** — supports the DISCOVER→FOLLOW loop directly (§6).
6. Do **not** recommend making comments themselves independently feed-able as top-level items — they're already surfaced attached to their parent answer, and detaching them risks losing context (a comment alone, without its answer, is often meaningless).

---

## 6. Current User Journey

```
Open app → onboarding (guest, no login) → (tabs) lands on Party (default tab)
   → player navigates to Heute → answers daily question → sees reactions on own + others' answers
   → (optional) taps a username → player/[id] profile → Follow
   → (optional) opens Feed tab → sees ≤20 most-recent answers from follows, reverse-chron
   → reacts / comments on a Feed item → possible notification to that author
   → returns later (or not)
```

### 6.1 Where the loop currently stops

- **Feed is a dead end past 20 items.** There is no mechanism to go deeper — no "load more," no pagination, nothing. A highly-engaged user who follows many people exhausts Feed in seconds and has no next action *within Feed itself*.
- **Feed has no "who to follow next" prompt.** Search exists (`app/search.tsx`) but nothing surfaces suggested accounts inline in Feed the way most social apps interleave discovery.
- **Reacting/commenting on Feed doesn't lead anywhere.** Once you've reacted to all 20 visible items, the screen offers no further action except pull-to-refresh (which mostly returns the same items).
- **Heute's loop is well closed**, by contrast (per the handoff's §6.2 walkthrough): 3 daily questions → results → community section → Weekly Archive → companion progress → question-submission prompt. This is the one place in the app with a genuinely designed retention loop.
- **Sharing exits the app entirely** and never returns a signal — no deep link back, no "someone viewed your share" loop, since there's no DB row for a share at all (§3.6).

### 6.2 Where users leave the flow

Feed's empty/exhausted state (`t.feed.empty`, a static "no content" card) is the most likely exit point for anyone who follows fewer than ~20 active people or has already caught up — it offers zero next action, not even a "find people to follow" CTA.

### 6.3 What currently encourages another interaction

Notifications (follow/comment/reaction) are the only cross-session pull mechanism tied to social actions — they're real, DB-trigger-driven, and drive a bell badge + push. The daily 19:00 local reminder (`lib/notifications.ts`) is a pure daily-question pull, unrelated to social activity. Nothing pulls a user back specifically because of *Feed* activity (e.g., no "3 people you follow posted today" push).

---

## 7. Social Loop Analysis

| Step | Status | Why |
|---|---|---|
| **DISCOVER** | PARTIAL | `app/search.tsx` (username search) and public profiles (`player/[id].tsx`) work, but there's no algorithmic discovery surface — no "suggested accounts," no "people who answer like you," nothing analogous to a For You feed. Discovery today is 100% search-by-username (you have to already know who you're looking for) or incidental (seeing a username on a scoreboard/comment/Feed item). |
| **READ** | WORKS | Question + answer text render cleanly in both Heute and Feed; RTL/i18n handled. |
| **REACT** | WORKS | `ReactionBar` is mounted everywhere content appears (Heute, Feed, Profile, player profiles, party scoreboards); the 4-emoji set is fast and low-friction. |
| **COMMENT** | WORKS | `CommentSection` is real, moderated, rate-limited, and mounted alongside `ReactionBar` in the same places. |
| **DISCOVER PERSON** | PARTIAL | Tapping a username/avatar anywhere (Feed, comments, scoreboards, leaderboard) routes to `player/[id]` — the *mechanism* is solid and consistent app-wide, but it only fires from content you already happened to be looking at, never from a proactive "you might like this person" surface. |
| **FOLLOW** | WORKS | `lib/follow.ts`'s shared toggle is wired into every profile surface (search results, player profile, followers list, scoreboards); RLS-correct, gates on auth with a guest signup nudge. |
| **RETURN** | PARTIAL | Notifications and the daily reminder both work and are real, but neither is *Feed-driven* — nothing says "come back, your feed has new content" the way, e.g., a push-on-new-follower-post would. Feed's own exhaustion (§6.1/6.2) actively works against return visits once a user has caught up. |

**Overall verdict:** the loop is fully wired mechanically (every arrow in the diagram has working code behind it) but structurally weakest exactly where a "social network" needs to be strongest: DISCOVER and the RETURN-via-Feed link. The product today is much closer to "Following-only, no-algorithm, no-discovery social layer bolted onto a daily-question game" than a self-sustaining social network — which matches the product goal's own framing of where EFRED currently sits versus where it wants to go.

---

## 8. For You Feed Requirements

Not an implementation — a requirements definition for what a future ranked/personalized tab would need to cover, grounded in what's confirmed present or absent above.

- **Ranking.** Needs a scored function, not a flat `ORDER BY`. Inputs available today without new instrumentation: reaction count/recency, comment count/recency, answer recency, author XP/level, question type/category match to viewer's own answer history. Inputs that need new instrumentation: impressions/skips, share signal, social-affinity-by-pair.
- **Personalization.** Two independent axes are available today and unused: viewer's own `answers.style`/reaction history (what they engage with) and `users.language` (what they can read). Both are immediately actionable without new schema.
- **Freshness.** No decay function exists anywhere in the codebase today (§4) — would need to be built from scratch, even for a simple exponential/linear recency weight.
- **Diversity.** Today's single-content-type, single-author-relationship feed has no diversity problem to solve yet, but a real For You feed pulling from *all* users (not just follows) needs an explicit cap (e.g., "no more than N items from one author per page") since nothing like it exists in any current ranked list (`get_global_leaderboard` included).
- **Quality.** `is_flagged`/moderation status is the only quality signal that exists and is already enforced as a hard filter — there is no soft quality score (e.g., weighting by report *count* short of the auto-hide threshold of 3).
- **Exploration.** Nothing today ever shows a For You-style viewer content from someone they don't follow. A future implementation needs an explicit non-follow candidate pool and an explicit mixing ratio against the Following pool — there is no existing precedent for this ratio in the codebase to build on.
- **Social affinity.** Raw data exists (`reactions`/`comments`/`follows` by pair) but no aggregation exists. Needs either a materialized rollup or an on-the-fly weighted join — given the no-migration-tool constraint (§10), a materialized approach needs a manual refresh strategy, not a trigger-maintained one, unless the write volume is proven low enough for a trigger to be safe.
- **Negative feedback.** No "not interested" gesture exists in the UI at all today, and no DB shape for storing it. Blocks/reports are the closest analogs but are both hard/terminal — a soft "less of this" signal would be new UI and new schema.
- **Seen-content handling.** The single largest concrete gap (§2.8): needs either a per-user cursor (simplest: "last feed item id/timestamp seen," works for simple chronological-with-catch-up feeds) or a full impressions log (needed for any real ranked feed, since ranking reorders items and a simple cursor can't express "I've seen this specific item, regardless of where it now ranks").
- **Pagination.** Needs to exist before ranking does — see §2.5's finding that even *today's* simple Following feed can't page past 20 items. This is the most concrete, most immediately-actionable gap in this whole document.
- **Cold-start users.** A user who follows zero people (every fresh signup) sees a permanently empty Feed today, with a static empty-state card and no onramp. A For You tab is the natural answer to cold-start, but nothing today falls back to "show popular/recent content anyway" when the Following-based feed is empty.
- **Guests.** Structurally excluded from Feed entirely today (guests can't follow, aren't followable, and `getFeed` requires a real `user.id` — `feed.tsx:55` returns an empty list immediately if `!user`). A For You feed *not* gated on follows could plausibly be shown to guests, which would be a meaningful product-scope decision (open decision, see §14).
- **Blocked users.** Already correctly enforced server-side (§2.4/2.7) — any future ranking function needs to preserve the same `NOT EXISTS`-against-`blocked_users` filter, ideally at the same layer (inside the RPC, not bolted on client-side only).
- **Deleted users.** `delete-account`'s FK strategy (handoff §5.8) anonymizes `answers`/`votes`/`rooms` (survives, `user_id` set null) but hard-deletes `follows`. A deleted user's old answers would need explicit handling in a For You ranker (an orphaned `user_id is null` answer is already excluded from `get_feed` today since it can't match any `follows.following_id`, but a *new*, non-follow-based ranking source needs to decide explicitly whether orphaned/anonymized answers are eligible at all).
- **Moderation.** `is_flagged`/report-count/blocked-author checks all need to carry forward into any new ranking path — there's real risk in a rewrite that a new scoring query forgets one of these three existing hard filters, since they currently live entirely inside one `WHERE` clause that a rewrite would likely restructure substantially.
- **Performance.** See §11 — the current query is already doing 3 joins over `answers`/`questions`/`users` with a `NOT EXISTS` subquery per candidate row against `blocked_users`, with no ranking overhead. A real scoring function adds meaningfully more per-row work; needs to be scoped from day one (indexes, candidate-set pre-filtering) rather than retrofitted after it's slow.

---

## 9. Retention Opportunities

Structural opportunities based only on the existing, verified product — not invented analytics.

### Quick win
- **Add pagination to Feed** (§2.5) — the single highest-leverage, lowest-risk change identified in this whole analysis. Converts a hard dead-end into a normal scrolling feed with zero ranking work required.
- **Cold-start fallback**: when a user follows nobody (or their Following feed is empty), show *something* (e.g., recent Answers of the Day, or a "suggested people to follow" list) instead of a static empty card.
- **Surface "Answer/Comment of the Day" as Feed items**, not just a fixed Heute card — content and scoring logic already exist (§5.2/5.3).
- **A "people you might know" row in Feed's empty/near-empty state**, using `searchUsers`/`getGlobalLeaderboard`-adjacent queries that already exist — no new schema needed.

### Medium
- **Social-affinity-weighted ordering within Following** (still not a full For You feed — just re-sorting the existing follow-scoped candidate set by reaction/comment history with that specific author, instead of pure `created_at desc`). Uses only data that already exists (§4).
- **A lightweight "seen" cursor** (simplest form of §8's seen-content requirement) so pull-to-refresh brings genuinely new content to the top rather than re-showing the same 20 items when nothing new has posted.
- **Push notification tied to Feed activity specifically** ("3 people you follow answered today") — the notification/push infrastructure (`notify-engagement`, `expo-notifications`) already exists and is proven; this would be a new trigger condition on top of existing plumbing, not new infrastructure.
- **Share loop closure**: even a minimal `shares` table (who shared what, when) would convert §3.6's currently-invisible action into a real signal and enable a future "X people shared this" social-proof element.

### Large system
- **A real For You tab** — full ranking function, candidate generation beyond the follow graph, exploration/exploitation mixing, all of §8.
- **An impressions/interaction event log** — the actual analytics layer (§10), prerequisite for any serious ranking iteration or A/B testing later.
- **Discovery surface (algorithmic "who to follow")** — closes the DISCOVER gap identified as PARTIAL in §7; needs either content-based similarity (shared question-type engagement, shared companion style) or graph-based (friends-of-friends via `follows`), both of which need new aggregation, not new raw data.
- **Party-mode-to-Feed publishing pipeline** — turning ephemeral room highlights (§5.3 item 3) into durable, shareable feed content; touches room-actions, moderation, and Feed content-model decisions simultaneously.

---

## 10. Analytics Requirements

There is currently **no analytics/event infrastructure of any kind** in EFRED — confirmed independently in this pass (repo-wide search for view/impression/session/analytics-SDK patterns returned zero relevant matches) and consistent with the handoff's finding that RevenueCat/PostHog/Sentry were planned but never integrated. Everything below is a from-scratch requirement, not an extension of an existing system.

| Event | Why needed | Key properties |
|---|---|---|
| `SESSION_STARTED` / `SESSION_ENDED` | Baseline engagement/retention measurement; nothing today can answer "how long do people stay" | `user_id` (nullable, guest), `session_id`, timestamp, entry tab |
| `FEED_OPENED` | Denominator for every other Feed metric; distinguishes tab-open frequency from content engagement | `user_id`, `tab` (Following/For You once it exists), `follow_count` at open time |
| `FEED_ITEM_VIEWED` | Prerequisite for any real ranking — without this, "seen" (§8) can never be built and CTR can never be computed | `user_id`, `answer_id`, `author_id`, `rank_position`, `source_tab` |
| `FEED_ITEM_SKIPPED` | Negative signal, currently entirely absent (§4) — the only way to learn what a ranker should show *less* of | `user_id`, `answer_id`, `dwell_ms` if measurable |
| `ANSWER_OPENED` | Distinguishes a Feed scroll-past from an actual open of `answer/[id]` | `user_id`, `answer_id`, `source` (feed/notification/profile/search) |
| `REACTION_ADDED` | Currently only reconstructable after the fact from the `reactions` table itself (no *event* record, no context of where the reaction happened) | `user_id`, `answer_id`, `emoji`, `source_tab` |
| `COMMENT_CREATED` | Same gap as reactions — the `comments` row exists but not the "where/why" context | `user_id`, `answer_id`, `source_tab`, `length` |
| `PROFILE_OPENED` | Needed to measure whether DISCOVER→PROFILE (§7) is actually happening, and from where | `user_id`, `viewed_user_id`, `source` (feed/comment/leaderboard/search/scoreboard) |
| `FOLLOW_CREATED` | Same gap as reactions/comments — `follows` row exists, provenance doesn't | `user_id`, `followed_user_id`, `source` |
| `SHARE_CREATED` | **Currently the only way to know a share happened at all** — §3.6 confirmed zero DB trace today | `user_id`, `content_type` (answer/winner/couple-result), `content_id` |
| `SEARCH_PERFORMED` | Measures whether search is actually EFRED's real discovery mechanism (§7 suggests it might be the *only* one today) | `user_id`, `query_length`, `result_count`, `resulted_in_follow` (bool, joined after the fact or tracked as a follow-up event) |
| `NOTIFICATION_OPENED` | Measures whether notifications are actually driving return visits, vs. just being generated | `user_id`, `notification_type`, `time_since_created` |

Recommend all events share a common envelope (`user_id` nullable for guests, `session_id`, `client_timestamp`, `platform`) and land in one append-only table (or an external analytics service) rather than being scattered — the codebase's existing `xp_events` table is a useful *precedent* for the append-only-log pattern (SECURITY DEFINER-only writes, user can read their own rows) but is not itself suited to carry this volume/shape without becoming overloaded with unrelated concerns.

---

## 11. Database / Architecture Requirements

Requirements only — nothing here should be implemented as part of this phase.

- **New tables likely needed:**
  - `feed_impressions` (or equivalent) — `user_id`, `answer_id`, `rank_position`, `seen_at`, `source_tab` — the concrete backing for §8's seen-content requirement.
  - `feed_events` / an analytics event table — backs §10 in full.
  - `shares` — `user_id`, `content_type`, `content_id`, `created_at` — closes §3.6's gap; minimal shape, high value.
  - `user_affinity` (or a materialized view) — `(viewer_id, author_id, score)` — backs social-affinity ranking (§8/§9-medium) without a live aggregate join on every feed request.
  - `not_interested` / soft-negative-feedback table, if that UX gesture is added (§8) — currently no equivalent exists (blocks/reports are the closest, both hard).
- **Columns likely needed:** none on `answers`/`questions`/`follows` themselves appear necessary yet — the existing shape covers most ranking inputs (§4). A `hot_score`/`engagement_score` *denormalized* column on `answers`, refreshed periodically, would avoid recomputing reaction/comment aggregates per feed request at scale — worth flagging as a likely need once volume grows, per §12's performance analysis.
- **Indexes:** `get_feed`'s current query already benefits from `idx_follows_follower`/`idx_follows_following` and `idx_answers_user`/`idx_answers_created` (all present). A ranked query joining `reactions`/`comments` aggregates per candidate would need count-friendly indexes on `reactions(answer_id)`/`comments(answer_id)` (both already exist) — the aggregation itself, not missing indexes, would be the cost driver (see §12).
- **Materialized data:** the two most likely candidates are a per-answer engagement-score materialized view (refreshed on a schedule, similar in spirit to how `get_answer_of_the_day` already computes a daily winner) and a per-(viewer, author) affinity materialized view. Both trade staleness for query-time cost — reasonable given EFRED's current single-digit-to-low-hundreds user scale (per `PERFORMANCE_AUDIT.md`'s own framing, cited in the handoff), revisit if/when near-real-time ranking becomes a requirement.
- **Interaction logs:** `feed_impressions`/`feed_events` above are the interaction-log requirement in full; nothing today logs *exposure*, only final state (a reaction row, a comment row).
- **Ranking RPCs:** a `get_for_you_feed(p_user_id, p_cursor, p_limit)` (or equivalent) would sit alongside, not replace, `get_feed` — Following and For You are different enough queries (candidate pool, scoring, diversity constraints) that forcing them into one function is likely to produce exactly the kind of hard-to-read `WHERE`-clause sprawl that made the RLS gap in `rls_answer_visibility.sql` (per the handoff) worth calling out as a cautionary precedent for "who reviews a security/filter-bearing SQL change."
- **Caching:** none exists today for any read path in the app (every screen hits Supabase directly per mount/focus). A For You feed with real ranking cost would be the first read path in the codebase to plausibly justify a cache layer (even a simple short-TTL server-side cache per user) — currently out of scope for Following, which is cheap enough not to need it.
- **Denormalized counters:** `answers.vote_count` already exists as exactly this pattern (a denormalized counter, maintained by `increment_votes`) but is Party-mode-specific and unrelated to reactions/comments. A parallel `answers.reaction_count`/`answers.comment_count` denormalized pair, maintained by the existing `toggle_reaction`/`post_comment` RPCs (which already run server-side and could cheaply increment a counter alongside their current work), would materially cheapen any future ranked query versus a live `COUNT(*)` join per candidate row.
- **No migration runner, reiterated:** every item above inherits the same operational constraint the rest of the codebase lives under (§5.1 of the handoff) — 90+ hand-run SQL files, no numbered migrations, run-order dependencies that have already caused at least one silent no-op incident (the `_pick_daily_fallback_candidate` overload risk, per the handoff §7.2). A Feed 2.0 effort touching this many new tables/functions is exactly the kind of work that would benefit most from finally adopting a migration tool — flagged here as a prerequisite risk, not a Phase 1 action item.

---

## 12. Performance Risks

- **`get_feed` itself, today, at current (low, per `PERFORMANCE_AUDIT.md`'s framing) scale: low risk.** Three joins (`answers`/`questions`/`users`) plus one `NOT EXISTS` subquery against `blocked_users`, bounded by `LIMIT 20`, all on indexed columns (`follows.follower_id`, `answers.user_id`, `answers.created_at`). Nothing here is a near-term concern.
- **What breaks first as follow-graph size grows:** the `WHERE a.user_id IN (SELECT following_id FROM follows WHERE follower_id = p_user_id)` pattern degrades as the number of people a user follows grows into the hundreds — Postgres can usually still use the index efficiently, but the *candidate set* before `ORDER BY ... LIMIT 20` grows unbounded with follow-count, meaning the query does more sort work even though it returns the same 20 rows. This is a real, if not yet urgent, ceiling.
- **What breaks second: any addition of reaction/comment counts to the query without denormalization.** Joining live aggregates (`COUNT(*)` over `reactions`/`comments` per candidate answer) inside `get_feed` (needed the moment `vote_count`-style ranking is wanted) multiplies the per-row cost of every candidate *before* the `LIMIT` is applied — this is the single most likely near-term performance risk of implementing even the simplest "sort Following by engagement" improvement from §9's "medium" tier, and is exactly why §11 recommends denormalized counters as a near-term architecture requirement, not a nice-to-have.
- **Client-side filtering compounds server load, not replaces it.** `feed.tsx`'s client-side `hiddenIds`/`blockedUserIds` re-filter (§2.4) happens *after* the full 20-row payload (including avatar URLs, question text in two languages, etc.) has already been fetched — this is fine at 20 rows but would not scale as a pattern if `p_limit` were naively raised to page further, since the client would be fetching, then discarding, an increasing fraction of each page.
- **No pagination compounds into no scalability story at all for Following**, ironically because the current implementation is *too* simple to have a growth-scaling failure mode — it will simply continue silently truncating at 20 regardless of how large the underlying candidate set grows, rather than getting slower. The "break" here is a product/UX failure (users can't see older content), not a performance failure — worth keeping conceptually distinct from the genuine performance risks above.
- **Repeated queries:** `feed.tsx` calls `fetchUnread` on every focus (`useFocusEffect`) in addition to mount — reasonable at current notification volume (capped at 30 most recent per the handoff) but is a poll, not a push/realtime subscription, so its cost scales linearly with how often users switch to the Feed tab, not with actual notification volume.
- **Scalability of any future ranking function specifically:** a real scored ranker (§8) that considers social affinity, freshness decay, and exploration mixing is structurally a different cost class than today's flat filter+sort — it would need either (a) a bounded, pre-filtered candidate set (e.g., top-N recent items from top-N-by-affinity authors, computed via materialized data per §11) before scoring, or (b) it will not scale past the same low-hundreds-of-users range the rest of the app is currently sized for, per `PERFORMANCE_AUDIT.md`'s explicit framing (cited in the handoff) that current-scale findings are about "what breaks at N users," not "what's broken now."

---

## 13. EFRED Social Feed 2.0 — Product Recommendation

### Feed tabs
Two tabs: **For You** (default landing for the Feed screen — algorithmic, not follow-gated, the primary discovery surface) and **Following** (kept as today's reverse-chronological view, but paginated — see §14 for whether "Following" stays reverse-chronological or adopts light affinity-sorting, an open decision). Do not collapse them into one tab with a toggle buried in a menu — the two have different jobs (discovery vs. staying current with people you've chosen) and mainstream precedent (and this analysis's own §7 finding that DISCOVER is the weakest loop step) both favor making For You a first-class, equally-visible tab rather than a secondary mode.

### Feed item
Primarily still an answer card (question context + text + author + style badge), matching today's visual language — but extended to optionally carry a **reason tag** ("🔥 Answer of the Day", "💬 popular in your circle," "✨ new voice you might like") so a For You item never feels unexplained. Milestone/social-proof items (§5.3) should visually differ enough (a lighter-weight card, not a full answer card) that they don't get confused with primary content.

### Interaction
Keep the existing reaction/comment/follow/report affordances exactly as they are today (they work, per §7) — the recommendation here is *not* to redesign interaction, only to feed better content into the same, already-solid interaction surface. Share should gain a DB-backed record (§11) so "shared by N people" can eventually become a visible, ranking-relevant social-proof signal — currently impossible since shares are invisible to the backend (§3.6).

### Discovery
For You *is* the discovery mechanism — every item is an implicit "discover a person" opportunity, with the follow button already one tap away via `player/[id]` (mechanism already proven per §7). Additionally recommend a lightweight "suggested for you" row (people, not content) seeded from whatever affinity/graph signal is cheapest to compute first (naively: authors of items you've reacted to who you don't yet follow) — this directly targets the PARTIAL "DISCOVER PERSON" step from §7.

### Personalization
Start with the two axes that need zero new instrumentation (§8): language match and style/question-type affinity from the viewer's own answer and reaction history. Layer in true engagement-prediction ranking only once the impressions/events log (§10/§11) has accumulated enough data to train or even hand-tune against — do not attempt to build a "smart" ranker on day one with no ground truth to check it against.

### Retention
Three concrete hooks, all grounded in gaps identified above, not invented: (1) Feed pagination alone (§9 quick-win) removes the current hard dead-end; (2) a cold-start fallback removes the current "new user opens Feed, sees nothing, has no next action" failure mode; (3) a Feed-activity-aware notification (new, real content from people you follow, or a For You highlight) gives Feed its own pull mechanism distinct from the daily-question reminder that already exists — today, nothing pulls someone back to the app *because of the social graph specifically*.

---

## 14. Recommended Implementation Order

Sequenced by dependency, not by product priority — several "quick win" items from §9 are prerequisites for everything downstream, not just easy wins in isolation.

1. **Feed pagination** (Following tab). No new schema; unblocks everything else UX-wise and is the most isolated, lowest-risk change in this entire document.
2. **Denormalized `reaction_count`/`comment_count` on `answers`** (§11), maintained by the existing `toggle_reaction`/`post_comment` RPCs. Prerequisite for any ranking work that doesn't want to eat the live-aggregate join cost flagged in §12.
3. **Basic events/impressions logging** (`FEED_ITEM_VIEWED` at minimum, then the rest of §10's list). Without this, nothing past this point can be measured or iterated on — building ranking before instrumentation means flying blind on whether any of it helps.
4. **"Sort Following by light affinity/engagement" instead of pure reverse-chronological** (§9 medium tier) — a contained, low-risk first use of ranking logic, still scoped to the existing follow graph, that validates the query patterns before extending to a full non-follow-gated For You candidate pool.
5. **Cold-start fallback + suggested-people row** — unblocks new-user Feed experience without needing the full ranker; can reuse whatever content the affinity-sort work in step 4 already surfaces.
6. **`shares` table + share event tracking** — independent of the ranking track, can land any time after step 3's event-logging pattern exists to model it on.
7. **Full For You candidate generation + scoring** (§8 in full) — the largest single piece of work, and the one most dependent on having real data from steps 3–4 to tune against rather than guessing at weights.
8. **Feed-activity-driven notifications** — layer on top of the existing, proven `notify-engagement` infrastructure once there's meaningfully rankable/summarizable content to notify about.
9. **Materialized affinity/engagement views, caching layer** (§11) — revisit once real usage data (from step 3 onward) shows this is actually needed, rather than pre-building for a scale the product isn't at yet (consistent with `PERFORMANCE_AUDIT.md`'s own explicitly scale-aware framing, per the handoff).

A migration tool (§11's closing note) is not sequenced into this list because it's orthogonal to Feed 2.0 specifically — but given how many new tables/functions this roadmap implies, it is worth raising as a parallel-track decision before step 2 begins in earnest, not after.

---

## 15. Open Product Decisions

Genuine decisions this analysis surfaced but cannot make on the product's behalf:

1. **Does "Following" stay strictly reverse-chronological, or adopt the same light affinity-sorting recommended for its eventual coexistence with For You?** Users may have a strong mental model of "Following = chronological, For You = algorithmic" that a hybrid approach would violate — needs an explicit call, not a default.
2. **Are guests ever shown a For You feed?** Today Feed is 100% gated on a real account (§2.9/§8). A non-follow-based For You tab is technically servable to guests (no `follows` dependency) — this is a meaningful product-scope and moderation-exposure decision (guest-visible content moderation bar may need to be higher), not a technical one.
3. **What counts as a "feed-worthy" Party-mode moment (§5.3 item 3), and who decides — the system automatically, or does a player choose to publish it?** This has real UX and moderation-surface implications (room content today has different visibility/RLS assumptions than solo daily answers — see the handoff's §5.6 RLS discussion) and needs product input on the desired tone (opt-in sharing vs. automatic highlight-reel).
4. **Is a "not interested" / soft-negative-feedback gesture in scope for v1 of ranking, or is block/report considered sufficient?** Affects both UI scope and the schema decision in §11.
5. **What's the target mixing ratio between Following-graph and non-follow discovery content in For You**, and should it adapt per-user (e.g., higher discovery ratio for accounts with few follows)? No existing precedent in the codebase to anchor a default — needs an explicit product call, likely informed by early data from the events log (§10) rather than decided upfront.
6. **Should Answer/Comment of the Day (§5.3 item 2) remain a fixed Heute-screen card in addition to appearing in Feed, or move exclusively into Feed?** A duplication/cannibalization question between two already-successful surfaces.
7. **Is a materialized/cached ranking approach (§11/§12) acceptable given EFRED's current low-hundreds-of-users scale**, or does the team want to build for a specific future scale target now? Directly affects how much of §11's architecture work is sequenced early (step 9) versus deferred.

---

## ANALYSIS COMPLETE

**Files created:**
- `EFRED_PHASE_1_SOCIAL_BLUEPRINT.md`

**Files changed:** NONE

**Code changed:** NONE

**Database changed:** NONE
