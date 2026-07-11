# EFRED — Production MVP

## Tech Stack
- **Frontend**: React Native (Expo) — iOS + Android from one codebase
- **Backend**: Supabase (PostgreSQL + Auth + Realtime + Storage + Edge Functions)
- **AI**: Claude API (question generation + content moderation)
- **State**: Zustand (minimal, fast)
- **Payments**: RevenueCat (IAP)
- **Monitoring**: Sentry + PostHog

---

## File Structure

```
efred/
├── app/                          # Expo Router file-based routing
│   ├── (auth)/
│   │   ├── sign-in.tsx
│   │   └── sign-up.tsx
│   ├── (tabs)/
│   │   ├── _layout.tsx           # Tab navigator
│   │   ├── index.tsx             # Home (daily question + streak)
│   │   ├── play/
│   │   │   ├── solo.tsx          # Solo daily mode ✅ BUILT
│   │   │   ├── party.tsx         # Multiplayer party mode ✅ BUILT
│   │   │   ├── duel.tsx          # 1v1 challenge
│   │   │   └── live.tsx          # TikTok live event mode
│   │   ├── leaderboard.tsx       # Global + friends ranking
│   │   └── profile.tsx           # User profile + achievements
│   ├── _layout.tsx               # Root layout + auth gate
│   └── +not-found.tsx
│
├── components/
│   ├── AnswerCard.tsx            # ✅ BUILT
│   ├── EmotionBar.tsx            # World emotion visualization
│   ├── PlayerAvatar.tsx          # Room participant avatar
│   ├── RoundProgress.tsx         # Round X/Y indicator
│   ├── XPToast.tsx               # XP earned animation
│   ├── ShareCard.tsx             # Viral share card generator
│   └── QuestionCard.tsx          # Question display card
│
├── constants/
│   └── design.ts                 # ✅ BUILT — colors, typography, spacing
│
├── lib/
│   ├── supabase.ts               # ✅ BUILT — all API calls
│   └── database.types.ts         # Auto-generated from Supabase
│
├── store/
│   └── index.ts                  # ✅ BUILT — Zustand stores
│
├── supabase/
│   ├── functions/
│   │   ├── generate-questions/   # ✅ BUILT — Claude AI question gen
│   │   │   └── index.ts
│   │   ├── moderate-answer/      # ✅ BUILT — Claude AI moderation
│   │   │   └── index.ts
│   │   └── room-actions/         # ✅ BUILT — Room CRUD + scoring
│   │       └── index.ts
│   └── migrations/
│       └── 001_initial.sql       # ✅ BUILT — complete schema
│
├── database/
│   └── schema.sql                # ✅ BUILT — full PostgreSQL schema
│
├── ARCHITECTURE.md               # ✅ BUILT — system design
├── package.json                  # ✅ BUILT
└── .env.example
```

---

## API Endpoints (via Supabase Edge Functions)

| Method | Endpoint                          | Auth   | Description                    |
|--------|-----------------------------------|--------|--------------------------------|
| POST   | /functions/v1/generate-questions  | CRON   | Generate daily AI questions    |
| POST   | /functions/v1/moderate-answer     | User   | Claude content moderation      |
| POST   | /functions/v1/room-actions        | User   | create_room / join_room / close_round |

### PostgREST API (auto-generated from schema)
| Method | Table                  | Auth   | Policy                        |
|--------|------------------------|--------|-------------------------------|
| GET    | /rest/v1/questions     | Public | Active questions only         |
| GET    | /rest/v1/answers       | Public | Non-flagged answers           |
| POST   | /rest/v1/answers       | User   | Own user_id only              |
| POST   | /rest/v1/votes         | User   | One vote per answer           |
| GET    | /rest/v1/daily_stats   | Public | Read only                     |
| GET/PATCH | /rest/v1/users      | User   | Own profile only              |

---

## Realtime Channels

| Channel         | Events              | Used For             |
|-----------------|---------------------|----------------------|
| room:{id}       | INSERT participants | Player joined        |
| room:{id}       | INSERT answers      | New answer appeared  |
| room:{id}       | UPDATE answers      | Vote count changed   |
| room:{id}       | UPDATE rooms        | Round changed        |

---

## Environment Variables

```bash
# .env.local
EXPO_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...

# Supabase Edge Function secrets (set via Supabase dashboard)
CLAUDE_API_KEY=sk-ant-...
SUPABASE_SERVICE_ROLE_KEY=eyJ...
CRON_SECRET=your-secret-for-cron-jobs
```

---

## Production Checklist

### Launch (Month 1)
- [ ] Supabase project created (Pro plan for production)
- [ ] RLS policies verified with `supabase db test`
- [ ] Edge Functions deployed
- [ ] Cron job for daily questions (00:00 GST)
- [ ] Apple Developer + Google Play accounts
- [ ] Expo EAS Build configured
- [ ] Sentry error tracking
- [ ] PostHog analytics

### Scaling (Month 6+)
- [ ] Supabase read replicas (for 50k+ DAU)
- [ ] Claude API prompt caching (reduce costs)
- [ ] CDN for static assets
- [ ] Rate limiting on answer submission (1/question/user)
- [ ] RevenueCat webhook for subscription events
- [ ] Age verification for +18 tier (Veriff API)

---

## Scaling Math

| Users (DAU) | Supabase Plan | Estimated DB Cost | Claude API Cost |
|-------------|---------------|-------------------|-----------------|
| 1,000       | Free          | $0                | ~$5/mo          |
| 10,000      | Pro ($25)     | $25               | ~$50/mo         |
| 100,000     | Pro + addons  | $200              | ~$400/mo        |
| 1,000,000   | Enterprise    | Custom            | ~$3,000/mo      |

Revenue at 100k DAU (3% premium): ~$8,000/mo
Costs at 100k DAU: ~$600/mo
**Margin: ~$7,400/mo**

---

## Start Building

```bash
# 1. Clone and install
cd efred && npm install

# 2. Set up Supabase
npx supabase init
npx supabase db push  # runs schema.sql

# 3. Deploy Edge Functions
npx supabase functions deploy generate-questions
npx supabase functions deploy moderate-answer
npx supabase functions deploy room-actions

# 4. Start development
npx expo start

# 5. Build for production
npx eas build --platform all --profile production
```
