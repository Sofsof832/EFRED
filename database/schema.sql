-- ============================================================
-- EFRED — Production Database Schema
-- Supabase PostgreSQL
-- ============================================================

-- Enable required extensions
create extension if not exists "uuid-ossp";
create extension if not exists "pg_trgm"; -- for full-text search

-- ============================================================
-- ENUMS
-- ============================================================
create type question_tier as enum ('junior', 'standard', 'adult');
create type answer_style as enum ('funny', 'honest', 'brave', 'empathy');
create type game_mode as enum ('solo', 'party', 'duel', 'live_event');
create type subscription_tier as enum ('free', 'premium');
create type language_code as enum ('de', 'ar', 'en');
create type report_reason as enum ('spam', 'hate', 'nsfw', 'harassment', 'other');

-- ============================================================
-- USERS (extends Supabase auth.users)
-- ============================================================
create table public.users (
  id            uuid primary key references auth.users(id) on delete cascade,
  username      text unique not null,
  display_name  text not null,
  avatar_url    text,
  bio           text,
  language      language_code not null default 'de',
  tier          question_tier not null default 'standard',
  subscription  subscription_tier not null default 'free',
  xp            integer not null default 0,
  level         integer not null default 1,
  streak_days   integer not null default 0,
  streak_last   date,
  total_answers integer not null default 0,
  total_wins    integer not null default 0,
  age_verified  boolean not null default false,
  expo_push_token text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- XP thresholds per level (1-100)
create table public.level_thresholds (
  level integer primary key,
  xp_required integer not null,
  title_de text not null,
  title_ar text not null
);

insert into public.level_thresholds values
  (1, 0, 'Neuling', 'مبتدئ'),
  (2, 100, 'Denker', 'مفكر'),
  (3, 300, 'Träumer', 'حالم'),
  (5, 800, 'Philosoph', 'فيلسوف'),
  (10, 2500, 'Weiser', 'حكيم'),
  (20, 8000, 'Visionär', 'رؤيوي'),
  (50, 50000, 'Legende', 'أسطورة');

-- ============================================================
-- QUESTIONS
-- ============================================================
create table public.questions (
  id            uuid primary key default uuid_generate_v4(),
  text_de       text not null,
  text_ar       text not null,
  tier          question_tier not null default 'standard',
  category      text not null default 'general', -- sport, history, tech, etc.
  ai_generated  boolean not null default true,
  is_active     boolean not null default true,
  is_daily      boolean not null default false,
  daily_date    date,
  play_count    integer not null default 0,
  created_at    timestamptz not null default now()
);

create index idx_questions_tier on public.questions(tier);
create index idx_questions_daily on public.questions(daily_date) where is_daily = true;
create index idx_questions_category on public.questions(category);

-- ============================================================
-- GAME ROOMS (Party Mode + Live Events)
-- ============================================================
create table public.rooms (
  id            uuid primary key default uuid_generate_v4(),
  code          text unique not null, -- 6-char alphanumeric code (e.g. ST6U17) — see generate_room_code() in supabase/sql/party_rooms.sql for the current (dash-free) definition
  host_id       uuid not null references public.users(id),
  question_id   uuid references public.questions(id),
  mode          game_mode not null default 'party',
  tier          question_tier not null default 'standard',
  max_players   integer not null default 8,
  round_number  integer not null default 1,
  total_rounds  integer not null default 5,
  voting_seconds integer not null default 30,
  is_active     boolean not null default true,
  is_live_event boolean not null default false,
  creator_handle text, -- for influencer live events
  expires_at    timestamptz not null default (now() + interval '2 hours'),
  created_at    timestamptz not null default now()
);

create index idx_rooms_code on public.rooms(code) where is_active = true;
create index idx_rooms_host on public.rooms(host_id);

-- ============================================================
-- ROOM PARTICIPANTS
-- ============================================================
create table public.room_participants (
  id        uuid primary key default uuid_generate_v4(),
  room_id   uuid not null references public.rooms(id) on delete cascade,
  user_id   uuid references public.users(id), -- null = guest
  guest_name text, -- for anonymous party guests
  is_ready  boolean not null default false,
  score     integer not null default 0,
  joined_at timestamptz not null default now(),
  unique(room_id, user_id)
);

create index idx_participants_room on public.room_participants(room_id);

-- ============================================================
-- ANSWERS
-- ============================================================
create table public.answers (
  id            uuid primary key default uuid_generate_v4(),
  question_id   uuid not null references public.questions(id),
  user_id       uuid references public.users(id),
  room_id       uuid references public.rooms(id),
  text          text not null,
  style         answer_style,
  language      language_code not null default 'de',
  vote_count    integer not null default 0,
  is_winner     boolean not null default false,
  xp_earned     integer not null default 0,
  moderated     boolean not null default false, -- Claude checked
  is_flagged    boolean not null default false,
  created_at    timestamptz not null default now()
);

create index idx_answers_question on public.answers(question_id);
create index idx_answers_room on public.answers(room_id);
create index idx_answers_user on public.answers(user_id);
create index idx_answers_created on public.answers(created_at desc);

-- ============================================================
-- VOTES
-- ============================================================
create table public.votes (
  id         uuid primary key default uuid_generate_v4(),
  answer_id  uuid not null references public.answers(id) on delete cascade,
  voter_id   uuid references public.users(id),
  room_id    uuid references public.rooms(id),
  created_at timestamptz not null default now(),
  unique(answer_id, voter_id) -- one vote per answer per user
);

create index idx_votes_answer on public.votes(answer_id);

-- ============================================================
-- DAILY STATS (for world emotion feed)
-- ============================================================
create table public.daily_stats (
  date          date primary key,
  question_id   uuid references public.questions(id),
  total_answers integer not null default 0,
  funny_count   integer not null default 0,
  honest_count  integer not null default 0,
  brave_count   integer not null default 0,
  empathy_count integer not null default 0,
  top_answer_id uuid references public.answers(id)
);

-- ============================================================
-- ACHIEVEMENTS
-- ============================================================
create table public.achievements (
  id          text primary key, -- e.g. 'first_win', 'streak_7'
  name_de     text not null,
  name_ar     text not null,
  description_de text not null,
  icon        text not null,
  xp_reward   integer not null default 50
);

create table public.user_achievements (
  user_id        uuid not null references public.users(id),
  achievement_id text not null references public.achievements(id),
  earned_at      timestamptz not null default now(),
  primary key(user_id, achievement_id)
);

-- ============================================================
-- REPORTS (content moderation)
-- ============================================================
create table public.reports (
  id          uuid primary key default uuid_generate_v4(),
  reporter_id uuid not null references public.users(id),
  answer_id   uuid not null references public.answers(id),
  reason      report_reason not null,
  reviewed    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- ============================================================
-- ROW LEVEL SECURITY
-- ============================================================
alter table public.users enable row level security;
alter table public.questions enable row level security;
alter table public.rooms enable row level security;
alter table public.room_participants enable row level security;
alter table public.answers enable row level security;
alter table public.votes enable row level security;
alter table public.daily_stats enable row level security;
alter table public.user_achievements enable row level security;
alter table public.reports enable row level security;

-- Users: read own full profile, read others' public profile
create policy "users_read_own" on public.users
  for select using (auth.uid() = id);

create policy "users_read_public" on public.users
  for select using (true); -- public fields only via view

-- A user can create their own profile row (signUp() inserts this right
-- after auth.signUp() succeeds). Without this policy the insert is
-- silently rejected by RLS, the row never exists, and the very next
-- `.select().single()` against it returns 406 Not Acceptable.
create policy "users_insert_own" on public.users
  for insert with check (auth.uid() = id);

create policy "users_update_own" on public.users
  for update using (auth.uid() = id);

-- Questions: anyone can read active questions
create policy "questions_read_active" on public.questions
  for select using (is_active = true);

-- Rooms: read active rooms
create policy "rooms_read_active" on public.rooms
  for select using (is_active = true);

create policy "rooms_insert_auth" on public.rooms
  for insert with check (auth.uid() = host_id);

-- Answers: read all in same room/question, insert own (or anonymous —
-- user_id is nullable so guests can play without an account)
create policy "answers_read_all" on public.answers
  for select using (true);

create policy "answers_insert_own" on public.answers
  for insert with check (
    (user_id is null or auth.uid() = user_id)
    and moderated = false -- edge function sets this
  );

-- Votes: read all, insert own or anonymous (one per answer enforced by unique)
create policy "votes_read_all" on public.votes
  for select using (true);

create policy "votes_insert_own" on public.votes
  for insert with check (voter_id is null or auth.uid() = voter_id);

-- Daily stats: public read-only (world-mood feed)
create policy "daily_stats_select_public" on public.daily_stats
  for select using (true);

-- ============================================================
-- FUNCTIONS & TRIGGERS
-- ============================================================

-- Auto-update streak on new answer
create or replace function update_user_streak()
returns trigger language plpgsql security definer as $$
begin
  update public.users set
    streak_days = case
      when streak_last = current_date - 1 then streak_days + 1
      when streak_last = current_date then streak_days
      else 1
    end,
    streak_last = current_date,
    total_answers = total_answers + 1,
    updated_at = now()
  where id = new.user_id;
  return new;
end;
$$;

create trigger on_answer_created
  after insert on public.answers
  for each row execute procedure update_user_streak();

-- XP + level up on win
create or replace function award_xp(p_user_id uuid, p_xp integer)
returns void language plpgsql security definer as $$
declare
  current_xp integer;
  new_xp integer;
  new_level integer;
begin
  select xp into current_xp from public.users where id = p_user_id;
  new_xp := current_xp + p_xp;

  select level into new_level
  from public.level_thresholds
  where xp_required <= new_xp
  order by xp_required desc
  limit 1;

  update public.users set
    xp = new_xp,
    level = coalesce(new_level, 1),
    updated_at = now()
  where id = p_user_id;
end;
$$;

-- Bump an answer's vote_count. SECURITY DEFINER so authenticated (or
-- anonymous) voters can trigger the increment without direct UPDATE
-- rights on answers.
create or replace function increment_votes(answer_id uuid)
returns void language sql security definer as $$
  update public.answers set vote_count = vote_count + 1 where id = answer_id;
$$;

-- Generate room code
create or replace function generate_room_code()
returns text language plpgsql as $$
declare
  chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text := '';
  i integer;
begin
  for i in 1..3 loop
    code := code || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
  end loop;
  code := code || '-';
  for i in 1..3 loop
    code := code || substr(chars, floor(random() * length(chars) + 1)::integer, 1);
  end loop;
  return code;
end;
$$;

-- updated_at trigger
create or replace function handle_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger users_updated_at
  before update on public.users
  for each row execute procedure handle_updated_at();
