# Rollout: 5 Tageskarten, KI-Vorschläge, Dein Charakter + KI-Zwilling

**Stand 2026-10-19. Nichts davon ist live.** Alles ist lokal getestet (Postgres 16 + PostgREST + Deno), aber noch nicht in Supabase ausgeführt, nicht deployt, nicht gebaut.

Grundregel: **Keine Schlüssel in Dateien oder in den Chat.** Secrets nur im Terminal (`npx supabase secrets set …`) oder im Supabase-Dashboard eintippen.

---

## Was neu ist

| Teil | Dateien |
|---|---|
| 5 Karten: 🌍 Welt heute · ⚽ Sport & Stars · 🤖 KI & Zukunft · 🔥 Deine Meinung · 📖 Deine Geschichte | `supabase/sql/daily_five.sql` (+ `_precheck`, `_rollback`), App: `app/(tabs)/index.tsx`, `lib/dailyFive.ts`, `components/TodayCardExtras.tsx` |
| Startbank: 146 Fragen DE/AR/EN | `supabase/sql/daily_five_seed.sql`, optional `daily_five_tag_ai.sql` (200 bestehende KI-Fragen → Karte 3) |
| KI-Vorschläge aus Schlagzeilen, nur mit Freigabe | `supabase/functions/world-drafts/`, `supabase/sql/daily_five_cron.sql`, Admin: `components/AdminWorldDrafts.tsx` |
| Dein Charakter (Zahlen, ohne KI) + KI-Zwilling (freiwillig, aus) | `supabase/sql/ai_character.sql` (+ `_precheck`, `_rollback`), `supabase/functions/twin/`, App: `app/character.tsx`, `components/CharacterCard.tsx`, `components/TwinGuess.tsx`, Admin: `components/AdminTwinPanel.tsx` |
| Datenschutz-Entwurf | `docs/legal/AI_CHARACTER_PRIVACY.md` |

---

## Reihenfolge

### A. 5 Karten (ohne KI)

1. **SQL Editor:** `supabase/sql/daily_five_precheck.sql` ausführen → Zeilen 1–8 müssen `OK` sein (Ergebnis bei Fragen schicken).
2. `supabase/sql/daily_five.sql` → Prüftabelle am Ende: alle 9 Zeilen `OK`. Danach läuft Heute **unverändert mit 3 Karten**.
3. `supabase/sql/daily_five_seed.sql` → letzte Zeile zeigt die Anzahl neuer Fragen.
4. **App-Update** ausrollen (`eas update --channel preview`, später `production`) und warten, bis alle Testgeräte es haben. Ältere Apps zeigen bei ≠ 3 Karten „Fragen kommen bald“.
5. Optional, direkt vor dem Umschalten: `supabase/sql/daily_five_tag_ai.sql` (ordnet bestehende KI-Fragen der Karte 3 zu).
6. **Admin → Alle Fragen → Tagesfragen → „5 Karten“.** Die drei heutigen Fragen bleiben (rücken auf 3–5), Karte 1 + 2 werden sofort gefüllt.

### B. KI-Vorschläge aus den Nachrichten

7. Terminal (Projektordner):
   - `npx supabase secrets list` — zeigt nur Namen. Prüfen, ob `CLAUDE_API_KEY` und `CRON_SECRET` existieren.
   - Falls nicht: `npx supabase secrets set CLAUDE_API_KEY=…` bzw. `CRON_SECRET=…` (mind. 16 Zeichen, zufällig) — Wert nur im Terminal.
8. `npx supabase functions deploy world-drafts --no-verify-jwt`
9. **Admin → Alle Fragen → KI-Vorschläge → „🪄 Vorschläge holen“** → nach ca. 1 Minute erscheinen Entwürfe. Freigeben / Bearbeiten / Ablehnen testen.
10. **Dashboard → Project Settings → Vault → Add new secret**, zweimal (Werte dort eintippen):
    - `efred_functions_url` = `https://<project-ref>.supabase.co/functions/v1`
    - `efred_cron_secret` = derselbe Wert wie `CRON_SECRET`
11. `supabase/sql/daily_five_cron.sql` → Job `world-drafts-evening` täglich 15:10 UTC (19:10 Dubai). Admins bekommen danach eine Push-Nachricht.

Nichts aus den Entwürfen erscheint ohne Freigabe. Ohne freigegebene aktuelle Frage füllt die Rotation Karte 1–3 mit zeitlosen Fragen aus der Startbank.

### C. Dein Charakter + KI-Zwilling

12. `supabase/sql/ai_character_precheck.sql` → Zeilen 1–8 `OK`.
13. `supabase/sql/ai_character.sql` → Prüftabelle: alle 8 Zeilen `OK`. „Dein Charakter“ (Zahlen) ist damit sofort im Ich-Tab sichtbar; der Zwilling ist **aus**.
14. `npx supabase functions deploy twin` (JWT-Prüfung bleibt an).
15. **Admin → Nutzer-Suche → 🤖 KI-Zwilling → „Nur Admins“** → mit dem eigenen Konto testen: Zustimmung, Porträt (ab 10 Antworten), Chat, Tipp auf einer Karte mit Antwortoptionen, „Ausschalten & alles löschen“.
16. **Erst nach** veröffentlichter Datenschutzerklärung (`docs/legal/AI_CHARACTER_PRIVACY.md`, Checkliste Abschnitt 4): „Alle“.

---

## Kontrolle nach dem Einspielen (nur lesen)

```sql
-- Heute: welche Karte, welches Thema, aktuell?
select daily_slot, topic, question_type, valid_until, left(text_de, 60)
from questions where is_daily and daily_date = current_date order by daily_slot;

-- KI-Vorschläge: offen / freigegeben
select status, count(*) from world_question_drafts group by status;

-- Abend-Job: letzte Läufe
select status, return_message, start_time from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'world-drafts-evening')
order by start_time desc limit 5;

-- KI-Zwilling: nur Zahlen
select public.twin_mode(),
       (select count(*) from ai_consents where revoked_at is null) as zustimmungen,
       (select count(*) from user_personas) as portraets;
```

## Zurück

- 5 → 3 Karten: Admin-Schalter „3 Karten“ (oder `select public.admin_set_daily_slot_count(3);`), danach bei Bedarf `daily_five_rollback.sql` — ist `ai_character.sql` eingespielt, vorher `ai_character_rollback.sql` (die Datei stoppt sonst ohne Änderung).
- Abend-Job aus: `select cron.unschedule(jobid) from cron.job where jobname = 'world-drafts-evening';`
- KI-Zwilling aus: Admin-Schalter „Aus“; ganz zurück: `ai_character_rollback.sql` (Daten bleiben; endgültiges Löschen steht auskommentiert am Ende der Datei).

## Kosten (Schätzung, Claude-API-Preise Okt. 2026)

- KI-Vorschläge: ~5 000 Eingabe- + ~3 500 Ausgabe-Token pro Lauf mit Sonnet 5.5 ($2 / $10 pro Mio.) ≈ 5 Cent pro Abend.
- Porträt: ~15 000 + ~1 500 Token (Sonnet 5.5) ≈ 5 Cent; höchstens 3 pro Person und Tag.
- Chat-Frage / Tipp: ~4 000–6 000 Token mit Haiku 5.5 (ab $0.10 / $0.50) ≈ unter 0,1 Cent; höchstens 30 Fragen + 12 Tipps pro Person und Tag.

Modelle per Secret änderbar: `WORLD_DRAFTS_MODEL`, `TWIN_BUILD_MODEL`, `TWIN_CHAT_MODEL`, `TWIN_PREDICT_MODEL`.
