# EFRED — Analytics Verification Checklist (Developer)

Purpose: after the first tester round (see `TESTER_CHECKLIST.md`), confirm the 12 events below actually landed in `analytics_events` with the fields the code is supposed to send. **No new events, no code changes, no analytics changes** — this is a read-only verification pass against what's already implemented.

`analytics_events` is admin-only readable (RLS) — run these in the Supabase SQL Editor (or via `service_role`), same as the KPI queries used earlier in this project.

## 1. One-query coverage check

Paste this first — it tells you at a glance which of the 12 target events have fired at all in the last few days:

```sql
select e.event_name,
       exists (
         select 1 from public.analytics_events a
         where a.event_name = e.event_name
           and a.created_at >= now() - interval '3 days'
       ) as seen_recently,
       (
         select count(*) from public.analytics_events a
         where a.event_name = e.event_name
           and a.created_at >= now() - interval '3 days'
       ) as recent_count
from (values
  ('session_started'), ('onboarding_completed'), ('daily_question_opened'),
  ('daily_question_skipped'), ('daily_answer_blocked_signup'), ('feed_opened'),
  ('feed_item_viewed'), ('feed_item_skipped'), ('follow_created'),
  ('share_created'), ('daily_question_cta_viewed'), ('daily_question_cta_clicked')
) as e(event_name)
order by seen_recently, e.event_name;
```

`seen_recently = false` for anything a tester should have triggered per the checklist is the actual signal to chase — see the per-event table below for exactly which tester action should have produced it.

## 2. Per-event: trigger, expected fields, and drill-down query

For any event that shows `seen_recently = false` (or looks wrong), drill in with:

```sql
select created_at, user_id, session_id, properties
from public.analytics_events
where event_name = '<event_name>'
order by created_at desc
limit 20;
```

| Event | Tester action that should trigger it | Expected `properties` fields |
|---|---|---|
| `session_started` | Just opening the app (any screen) | `{}` — no fields, fires once per app launch |
| `onboarding_completed` | Finishing the onboarding language picker | `{ language }` |
| `daily_question_opened` | Landing on an **unanswered** Daily Question (Heute) | `{ question_id, question_type, language, daily_slot_index }` |
| `daily_question_skipped` | Tapping Skip, checklist item 4 | `{ question_id, question_type, language }` |
| `daily_answer_blocked_signup` | Guest taps "send" on a typed answer, checklist item 2 (timer expiry alone no longer triggers it — since Block 2B expiry never sends anything) | `{ question_id, question_type, language, block_reason }` — `block_reason` is always `"explicit_submit"`; `"timer_expiry"` only appears on rows from before Block 2B |
| `daily_answer_started` | First keystroke (or sentence-starter tap) on a Heute question | `{ question_id, question_type, language, daily_slot_index, is_guest }` — once per answering round |
| `daily_answer_timer_expired` | Letting the 90 s run out after starting to type | same base fields + `{ empty, is_guest }` — once per round; nothing is sent, the draft stays in the input |
| `daily_answer_submitted` | A signed-in user's answer actually saved (send button, before or after the 90 s) | same base fields + `{ answer_id, trigger, after_timer_expired, answer_length }` — `trigger` is always `"manual"` (rows from before Block 2B may say `"timer"`, the removed auto-submit); `after_timer_expired` is `true` when the send came after the timer ran out |
| `first_answer_reaction_seen` | The author's **first-ever** answer has ≥1 reaction and they actually see it: Heute's "Deine Antwort" card ≥50 % on screen for ≥500 ms, a visible reaction row in Notifications, or opening a reaction push | `{ answer_id, source }` — `source` is `"heute_own_answer_card"`, `"notifications_list"` or `"push_opened"` (`"heute_winner_card"` only on rows from before Block 2B); at most once per account per device |
| `feed_opened` | Opening the Feed tab, checklist item 5 | `{ source_tab }` — `"following"` or `"for_you"` depending which tab was active |
| `feed_item_viewed` | Scrolling so an answer card is on screen for ~1s+, checklist item 5 | `{ answer_id, dwell_ms, rank_position, source_tab }` |
| `feed_item_skipped` | An answer card scrolling past too fast to count as viewed | `{ answer_id, dwell_ms, rank_position, source_tab }` |
| `follow_created` | Following someone, checklist item 8 | `{ followed_user_id, source }` — `source` should reflect where the follow happened (e.g. `"daily_results"`, `"feed"`, a followers-list context, or `"party_scoreboard"`) |
| `share_created` | A successful share (image OR text fallback), checklist item 9 | `{ answer_id, source }` — only fires once the OS share sheet actually opened, never on a failed/cancelled share |
| `daily_question_cta_viewed` | Opening Feed while today's Daily Question is still unanswered | `{ source: "feed" }` — fires once per Feed visit where the banner is shown, not once per scroll/render |
| `daily_question_cta_clicked` | Tapping that "unanswered Daily Question" banner on Feed | `{ source: "feed" }` |

## 3. Known, expected gaps (not bugs, not in scope here)

- `reaction_added` and `comment_created` are defined as event names in `lib/analytics.ts` but **no code currently calls them** — reactions and comments will not appear in `analytics_events` at all. Real reaction/comment data is still fully captured in the `reactions`/`comments` tables themselves; just don't expect rows here. Not something to "verify" — it's a known pre-existing gap, out of scope for this round.
- A tester using Expo Go instead of a real build will not produce a successful `share_created` for the image-share path (only the text fallback, if they hit "Teilen" at all) — see the Troubleshooting section in `TESTER_CHECKLIST.md`.

## 4. Sanity check against the KPI snapshot

Once you've confirmed events are landing, you can re-run the existing KPI snapshot to see whether the new tester activity moved anything (still read-only, still the same function from earlier in this project — no definition changes):

```sql
select * from public.create_kpi_snapshot();
select * from public.get_kpi_trend();
```

This is the first time `get_kpi_trend()` should return non-null `previous_*` columns, since prior to this round there was only ever one snapshot in the table's history.
