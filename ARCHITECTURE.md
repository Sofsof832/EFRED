# EFRED — System Architecture

## Overview
Mobile-first social gaming app. Scalable to 10M+ users.
Stack: React Native (Expo) + Supabase + Claude AI + RevenueCat

---

## 1. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        CLIENTS                              │
│   iOS App (Expo)    Android App (Expo)    Web (Expo Web)    │
└────────────────────────┬────────────────────────────────────┘
                         │ HTTPS / WSS
┌────────────────────────▼────────────────────────────────────┐
│                    SUPABASE EDGE                             │
│  Auth (JWT)  │  PostgREST API  │  Realtime WS  │  Storage   │
└──────┬───────┴────────┬────────┴───────┬────────┴───────────┘
       │                │                │
┌──────▼──────┐  ┌──────▼──────┐  ┌─────▼──────────┐
│ PostgreSQL  │  │ Edge Funcs  │  │ Realtime Engine│
│  (Primary)  │  │ (Deno/TS)   │  │ (Party Mode)   │
└──────┬──────┘  └──────┬──────┘  └────────────────┘
       │                │
       │         ┌──────▼──────┐
       │         │  Claude API  │
       │         │ (Questions,  │
       │         │  Moderation) │
       │         └─────────────┘
┌──────▼──────────────────────────────────────────────────────┐
│                    EXTERNAL SERVICES                         │
│  RevenueCat (IAP)  │  Expo Push  │  Sentry  │  PostHog      │
└─────────────────────────────────────────────────────────────┘
```

## 2. Scalability Strategy

| Layer          | 0-10k users      | 10k-1M users        | 1M+ users          |
|----------------|------------------|---------------------|--------------------|
| Database       | Supabase Free    | Supabase Pro        | Read replicas      |
| Realtime       | Supabase channels| Supabase channels   | Dedicated WS nodes |
| AI             | Claude API       | Claude API + cache  | Prompt cache + CDN |
| Storage        | Supabase Storage | Supabase Storage    | CDN + R2           |
| Edge Functions | On-demand        | Always warm         | Regional deploy    |

## 3. Security Model
- Row Level Security (RLS) on ALL tables
- JWT tokens via Supabase Auth
- Rate limiting on Edge Functions
- Content moderation via Claude API before publish
- Age verification gate for +18 content

## 4. Data Flow — Core Game Loop
```
User Opens App
    → Auth check (JWT)
    → Fetch today's question (Edge Fn → Claude cache)
    → User submits answer
    → Edge Fn: Claude moderation check
    → Store in DB (RLS enforced)
    → Realtime broadcast to room participants
    → Community votes (30s window)
    → Scoring calculation
    → XP update + achievement check
    → Push notification if winner
```
