-- notify_on_engagement: per-user opt-out for the push notification
-- supabase/functions/notify-engagement/index.ts sends when someone
-- comments on or reacts to their answer (default ON, per spec — see
-- app/(tabs)/profile.tsx's new settings toggle).
--
-- `not null default true` backfills every EXISTING row to true as part of
-- this ALTER (standard Postgres behavior for adding a NOT NULL column with
-- a DEFAULT) — so "default ON" takes effect for the whole existing user
-- base immediately, not just new signups from this point forward.
--
-- No RLS change needed: public.users already has "users_update_own"
-- (database/schema.sql) allowing a user to update any column on their own
-- row, which is exactly how app/(tabs)/profile.tsx's avatar upload already
-- updates users.avatar_url directly (see lib/supabase.ts's
-- auth.setNotifyOnEngagement, same pattern). The edge function itself
-- reads this column with the service-role client, which bypasses RLS
-- entirely regardless.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

alter table public.users
  add column if not exists notify_on_engagement boolean not null default true;
