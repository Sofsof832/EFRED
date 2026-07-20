# EFRED — Database Schema Export

Generated 2026-07-19 via `npx supabase db query --linked` against the live project (`bvkdaoxjnojtwqfipgao`, schema `public`).

## Contents
- [Tables & Columns](#tables--columns)
- [Foreign Keys](#foreign-keys)
- [Functions / RPCs](#functions--rpcs)
- [Storage Buckets](#storage-buckets)
- [Edge Functions](#edge-functions)

## Tables & Columns

14 tables in `public`: `achievements`, `answers`, `couple_loves`, `daily_stats`, `follows`, `level_thresholds`, `questions`, `reports`, `request_counts`, `room_participants`, `rooms`, `user_achievements`, `users`, `votes`

### `achievements`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | text | no | — |
| name_de | text | no | — |
| name_ar | text | no | — |
| description_de | text | no | — |
| icon | text | no | — |
| xp_reward | integer | no | 50 |

### `answers`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| question_id | uuid | no | — |
| user_id | uuid | yes | — |
| room_id | uuid | yes | — |
| text | text | no | — |
| style | USER-DEFINED | yes | — |
| language | USER-DEFINED | no | 'de'::language_code |
| vote_count | integer | no | 0 |
| is_winner | boolean | no | false |
| xp_earned | integer | no | 0 |
| moderated | boolean | no | false |
| is_flagged | boolean | no | false |
| created_at | timestamp with time zone | no | now() |
| guest_name | text | yes | — |

### `couple_loves`

| Column | Type | Nullable | Default |
|---|---|---|---|
| room_id | uuid | no | — |
| question_id | uuid | no | — |
| loved_user_ids | ARRAY | no | '{}'::uuid[] |
| xp_awarded | boolean | no | false |
| created_at | timestamp with time zone | no | now() |

### `daily_stats`

| Column | Type | Nullable | Default |
|---|---|---|---|
| date | date | no | — |
| question_id | uuid | yes | — |
| total_answers | integer | no | 0 |
| funny_count | integer | no | 0 |
| honest_count | integer | no | 0 |
| brave_count | integer | no | 0 |
| empathy_count | integer | no | 0 |
| top_answer_id | uuid | yes | — |

### `follows`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| follower_id | uuid | no | — |
| following_id | uuid | no | — |
| created_at | timestamp with time zone | no | now() |

### `level_thresholds`

| Column | Type | Nullable | Default |
|---|---|---|---|
| level | integer | no | — |
| xp_required | integer | no | — |
| title_de | text | no | — |
| title_ar | text | no | — |

### `questions`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| text_de | text | no | — |
| text_ar | text | no | — |
| tier | USER-DEFINED | no | 'standard'::question_tier |
| category | text | no | 'general'::text |
| ai_generated | boolean | no | true |
| is_active | boolean | no | true |
| is_daily | boolean | no | false |
| daily_date | date | yes | — |
| play_count | integer | no | 0 |
| created_at | timestamp with time zone | no | now() |
| text_en | text | yes | — |

### `reports`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| reporter_id | uuid | no | — |
| answer_id | uuid | no | — |
| reason | USER-DEFINED | no | — |
| reviewed | boolean | no | false |
| created_at | timestamp with time zone | no | now() |

### `request_counts`

| Column | Type | Nullable | Default |
|---|---|---|---|
| user_id | uuid | no | — |
| action | text | no | — |
| window_start | timestamp with time zone | no | now() |
| count | integer | no | 0 |

### `room_participants`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| room_id | uuid | no | — |
| user_id | uuid | yes | — |
| guest_name | text | yes | — |
| is_ready | boolean | no | false |
| score | integer | no | 0 |
| joined_at | timestamp with time zone | no | now() |

### `rooms`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| code | text | no | — |
| host_id | uuid | no | — |
| question_id | uuid | yes | — |
| mode | USER-DEFINED | no | 'party'::game_mode |
| tier | USER-DEFINED | no | 'standard'::question_tier |
| max_players | integer | no | 8 |
| round_number | integer | no | 1 |
| total_rounds | integer | no | 5 |
| voting_seconds | integer | no | 30 |
| is_active | boolean | no | true |
| is_live_event | boolean | no | false |
| creator_handle | text | yes | — |
| expires_at | timestamp with time zone | no | (now() + '02:00:00'::interval) |
| created_at | timestamp with time zone | no | now() |
| phase | text | no | 'lobby'::text |
| used_question_ids | ARRAY | no | '{}'::uuid[] |
| sudden_death_deadline | timestamp with time zone | yes | — |
| sudden_death_eligible_user_ids | ARRAY | yes | — |
| category | text | yes | — |

### `user_achievements`

| Column | Type | Nullable | Default |
|---|---|---|---|
| user_id | uuid | no | — |
| achievement_id | text | no | — |
| earned_at | timestamp with time zone | no | now() |

### `users`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | — |
| username | text | no | — |
| display_name | text | no | — |
| avatar_url | text | yes | — |
| bio | text | yes | — |
| language | USER-DEFINED | no | 'de'::language_code |
| tier | USER-DEFINED | no | 'standard'::question_tier |
| subscription | USER-DEFINED | no | 'free'::subscription_tier |
| xp | integer | no | 0 |
| level | integer | no | 1 |
| streak_days | integer | no | 0 |
| streak_last | date | yes | — |
| total_answers | integer | no | 0 |
| total_wins | integer | no | 0 |
| age_verified | boolean | no | false |
| expo_push_token | text | yes | — |
| created_at | timestamp with time zone | no | now() |
| updated_at | timestamp with time zone | no | now() |
| win_streak | integer | no | 0 |

### `votes`

| Column | Type | Nullable | Default |
|---|---|---|---|
| id | uuid | no | uuid_generate_v4() |
| answer_id | uuid | no | — |
| voter_id | uuid | yes | — |
| room_id | uuid | yes | — |
| created_at | timestamp with time zone | no | now() |

## Foreign Keys

| Table | Column | References |
|---|---|---|
| `answers` | question_id | `questions`.id |
| `answers` | room_id | `rooms`.id |
| `answers` | user_id | `users`.id |
| `couple_loves` | question_id | `questions`.id |
| `couple_loves` | room_id | `rooms`.id |
| `daily_stats` | question_id | `questions`.id |
| `daily_stats` | top_answer_id | `answers`.id |
| `follows` | follower_id | `users`.id |
| `follows` | following_id | `users`.id |
| `reports` | answer_id | `answers`.id |
| `reports` | reporter_id | `users`.id |
| `room_participants` | room_id | `rooms`.id |
| `room_participants` | user_id | `users`.id |
| `rooms` | host_id | `users`.id |
| `rooms` | question_id | `questions`.id |
| `user_achievements` | achievement_id | `achievements`.id |
| `user_achievements` | user_id | `users`.id |
| `votes` | answer_id | `answers`.id |
| `votes` | room_id | `rooms`.id |
| `votes` | voter_id | `users`.id |

## Functions / RPCs

_information_schema.routines returns every routine in `public`, including ones triggers use internally — not exclusively the RPCs called from the app._

47 functions:

- `award_xp_event`
- `check_and_increment_rate_limit`
- `couple_love_answer`
- `generate_room_code`
- `get_feed`
- `get_random_question`
- `get_style_counts`
- `gin_extract_query_trgm`
- `gin_extract_value_trgm`
- `gin_trgm_consistent`
- `gin_trgm_triconsistent`
- `gtrgm_compress`
- `gtrgm_consistent`
- `gtrgm_decompress`
- `gtrgm_distance`
- `gtrgm_in`
- `gtrgm_options`
- `gtrgm_out`
- `gtrgm_penalty`
- `gtrgm_picksplit`
- `gtrgm_same`
- `gtrgm_union`
- `handle_updated_at`
- `handle_vote_delete`
- `handle_vote_insert`
- `on_answer_inserted_update_daily_stats`
- `record_answer_stats`
- `record_answer_with_style`
- `reset_win_streak`
- `set_limit`
- `show_limit`
- `show_trgm`
- `similarity`
- `similarity_dist`
- `similarity_op`
- `strict_word_similarity`
- `strict_word_similarity_commutator_op`
- `strict_word_similarity_dist_commutator_op`
- `strict_word_similarity_dist_op`
- `strict_word_similarity_op`
- `update_daily_stats`
- `update_user_streak`
- `word_similarity`
- `word_similarity_commutator_op`
- `word_similarity_dist_commutator_op`
- `word_similarity_dist_op`
- `word_similarity_op`

## Storage Buckets

| Bucket | Public | File Size Limit | Allowed MIME Types | Created |
|---|---|---|---|---|
| `avatars` | yes | — | — | 2026-07-12 11:38:06.089663+00 |

## Edge Functions

### Local (`supabase/functions/`)

- `delete-account`
- `generate-questions`
- `moderate-answer`
- `room-actions`

### Deployed (live project)

| Function | Status | Version | Updated |
|---|---|---|---|
| `room-actions` | ACTIVE | 19 | 2026-07-19T06:10:28.134Z |
| `delete-account` | ACTIVE | 2 | 2026-07-15T04:58:28.753Z |

⚠️ Present locally but **not currently deployed**: `generate-questions`, `moderate-answer`
