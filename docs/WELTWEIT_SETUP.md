# EFRED weltweit – Setup (Links, Sprachvergleich, Creator-Bühne, Ramadan/Regional)

Keine Schlüssel in Dateien. Secrets nur im Terminal setzen.

## 1. SQL (Supabase SQL-Editor, in dieser Reihenfolge)

1. `supabase/sql/creator_stage.sql` – Creator-Bühne
2. `supabase/sql/regional_cards.sql` – erst die 44 Fragen lesen (Arabisch am besten von Muttersprachler prüfen lassen)

Creator freischalten (Benutzername ersetzen):

```sql
insert into public.stage_creators (user_id)
select id from public.users where username = 'their_username'
on conflict do nothing;
```

Admins sehen die Bühne automatisch.

## 2. Edge Functions

```bash
npx supabase secrets set STAGE_IP_SALT=<lange zufällige Zeichenkette, selbst erzeugen>
npx supabase functions deploy stage-answer --no-verify-jwt
```

„Übersetzen" wurde wieder entfernt. Falls schon deployt/ausgeführt:
`npx supabase functions delete translate-answer` und `supabase/sql/answer_translations_rollback.sql`.

## 3. Web (efred.app)

```bash
npx expo export --platform web
```

`dist/` auf efred.app hosten (z. B. EAS Hosting oder ein Static Host mit SPA-Fallback auf `index.html`).
`/.well-known/apple-app-site-association` muss als `application/json` ausgeliefert werden, ohne Weiterleitung.

`public/.well-known/assetlinks.json`: `REPLACE_WITH_SHA256_FROM_EAS_CREDENTIALS` durch den SHA-256-Fingerprint aus
`npx eas-cli credentials` (Android → Keystore) ersetzen. Der Fingerprint ist kein Geheimnis.

Optional in `.env`/EAS: `EXPO_PUBLIC_APP_STORE_URL` sobald es die App-Store-Seite gibt (sonst zeigt das Web-Banner nur Google Play),
`EXPO_PUBLIC_WEB_ORIGIN` nur falls nicht `https://efred.app`.

## 4. Builds

`app.json` hat jetzt `associatedDomains` (iOS) und App-Links (Android). Der nächste iOS-Build einmal interaktiv
(`eas build -p ios`), damit EAS die Associated-Domains-Capability einschaltet. Das braucht einen neuen Build, kein OTA.

## 5. Testen

- `npx expo start --web` → `/join/CODE` (Raum offen), `/stage/CODE` (Bühne offen), `/question/<id>` (Sprach-Chips)
- Profil als Creator → „🎤 Creator-Bühne" → Frage → Link im Browser öffnen → Antwort schicken → im Host „Zeigen" → erscheint im Browser
- Party → Modus wählen → Kategorien: Regional-Decks; 🌙 Ramadan erscheint ab 1. Feb 2027 (oder Fenster in `seasonal_windows` zum Testen verschieben und `select public.sync_seasonal_questions();`)
