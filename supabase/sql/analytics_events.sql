-- EFRED Phase 2 — Minimal internal analytics event log.
--
-- The data foundation for a future recommendation system, per
-- EFRED_PHASE_1_SOCIAL_BLUEPRINT.md §10/§11 ("there is currently no
-- analytics/event infrastructure of any kind"). Deliberately one
-- generic table with a free-form `properties` jsonb bag, not one table
-- per event type — the ten event names this phase defines (see
-- lib/analytics.ts's AnalyticsEventName union) share no relational
-- structure with each other, so a single append-only log is the
-- simplest shape that covers all of them without a schema change every
-- time a new event is added later.
--
-- This is explicitly NOT a replacement for a real analytics product —
-- the phase brief for this work is "build the internal data foundation
-- first," before evaluating something like PostHog. Nothing here should
-- be read as the final shape of EFRED's analytics.
--
-- No SELECT policy is granted to authenticated/anon on purpose: this is
-- a write-only log from the client's point of view (fire-and-forget,
-- same non-throwing contract as lib/supabase.ts's
-- engagement.notifyFollow/notify). Only the service role (dashboard
-- queries, or a future reporting job) can read it back — RLS is still
-- enabled with an INSERT policy so the client can write its own events
-- directly, without a SECURITY DEFINER RPC in between.
--
-- Run this in the Supabase dashboard's SQL editor. Idempotent.

create table if not exists public.analytics_events (
  id         uuid primary key default uuid_generate_v4(),
  -- Null for a guest, or any pre-auth moment — analytics needs guest
  -- behavior visible too (e.g. a guest opening Feed and seeing nothing),
  -- same reasoning as answers.user_id being nullable for guest answers.
  user_id    uuid references public.users(id) on delete set null,
  -- Client-generated, stable for one app process lifetime (see
  -- lib/analytics.ts's getSessionId) — lets events from the same visit
  -- be grouped even when user_id is null, or changes mid-session
  -- (sign-in after browsing as a guest).
  session_id text not null,
  event_name text not null check (char_length(event_name) <= 64),
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_analytics_events_user_created on public.analytics_events(user_id, created_at);
create index if not exists idx_analytics_events_name_created on public.analytics_events(event_name, created_at);
create index if not exists idx_analytics_events_session       on public.analytics_events(session_id);

alter table public.analytics_events enable row level security;

-- A signed-in user may only write events as themselves; a guest (no
-- session) may only write events with user_id left null. Mirrors the
-- guest/authenticated split already used for answers_insert_own
-- (database/schema.sql).
drop policy if exists "analytics_events_insert" on public.analytics_events;
create policy "analytics_events_insert" on public.analytics_events
  for insert
  with check (
    (auth.uid() is not null and user_id = auth.uid())
    or (auth.uid() is null and user_id is null)
  );

-- Deliberately no SELECT/UPDATE/DELETE policy for authenticated/anon —
-- see header. The table owner / service role can still read everything
-- regardless of RLS.
