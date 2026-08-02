-- Bio field for user profiles: a short free-text blurb shown on the
-- public profile (app/player/[id].tsx) below the username, editable only
-- from the owner's own profile (app/(tabs)/profile.tsx).
--
-- database/schema.sql's original table definition already lists a
-- `bio text` column, but (same drift as notify_on_engagement — see
-- supabase/sql/notify_engagement.sql) it was never actually run against
-- the live DB, and nothing in the client reads/writes it yet.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

alter table public.users add column if not exists bio text;

alter table public.users drop constraint if exists users_bio_length;
alter table public.users add constraint users_bio_length check (bio is null or char_length(bio) <= 150);

-- ============================================================
-- update_profile: updates the caller's own row only (auth.uid() server-
-- side, never a client-supplied user id — same discipline as
-- award_xp_event in supabase/sql/security_fix_xp_votes.sql).
--
-- Every parameter defaults to null, meaning "leave unchanged" (coalesced
-- against the current value) — a caller can update just the bio without
-- resending username/avatar_url. To explicitly clear the bio, pass an
-- empty string, not null (null means "no change", not "clear").
--
-- users_update_own (database/schema.sql) already lets a user update any
-- column on their own row directly — avatar_url (auth.uploadAvatar) and
-- notify_on_engagement (auth.setNotifyOnEngagement) both go straight
-- through a plain table update, no RPC. This RPC exists anyway (per
-- spec) as a single validated entry point for profile edits, with a
-- friendlier error message than the raw CHECK-constraint violation the
-- direct-update path would surface. The 150-char cap is enforced by
-- users_bio_length above regardless of which path is used.
-- ============================================================
create or replace function public.update_profile(
  p_bio text default null,
  p_username text default null,
  p_avatar_url text default null
)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  p_user_id uuid := auth.uid();
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;
  if p_bio is not null and char_length(p_bio) > 150 then
    raise exception 'Bio must be 150 characters or fewer';
  end if;
  if p_username is not null and length(trim(p_username)) = 0 then
    raise exception 'Username cannot be empty';
  end if;

  update public.users set
    bio        = coalesce(p_bio, bio),
    username   = coalesce(p_username, username),
    avatar_url = coalesce(p_avatar_url, avatar_url),
    updated_at = now()
  where id = p_user_id;
end;
$$;

revoke all on function public.update_profile(text, text, text) from public;
grant execute on function public.update_profile(text, text, text) to authenticated;
