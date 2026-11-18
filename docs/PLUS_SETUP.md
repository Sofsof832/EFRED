# EFRED Plus + Werbung – Setup

Der Code ist drin, aber **ausgeschaltet**. Solange die Schalter unten nicht gesetzt sind, läuft die App wie bisher:
kein Kauf-Angebot, keine Werbung, kein SDK-Aufruf. Keine Schlüssel in Dateien dieses Repos.

Empfohlene Reihenfolge: erst Plus einschalten, Werbung ein bis zwei Wochen später.

## 1. Datenbank

`supabase/sql/efred_plus.sql` im SQL-Editor ausführen. Danach:

```bash
npx supabase secrets set REVENUECAT_WEBHOOK_AUTH=<lange zufällige Zeichenkette, selbst erzeugen>
npx supabase functions deploy revenuecat-webhook --no-verify-jwt
```

Danach `room-actions` neu deployen (prüft, ob ein Gastgeber ein Plus-Deck öffnen darf):

```bash
npx supabase functions deploy room-actions
```

Die SQL-Datei enthält auch: Streak-Schutz (ersetzt `record_answer_stats()`: Mitglieder dürfen einmal im Monat einen Tag verpassen),
das erste Plus-Deck „Nachtgespräche" mit 14 Fragen (bitte vorher lesen; 60 Tage ab Ausführung nur für Plus, Datum in `plus_decks.exclusive_until`)
und das Raum-Design. Neues Deck später: eine Zeile in `plus_decks` plus Fragen mit dieser Kategorie und `tier = 'adult'`
(das hält sie aus „Gemischt" und Heute heraus).

**Admins haben Plus automatisch** (jedes Konto mit `admin_flags.is_admin`). Anderen Spielern schaltest du Plus im Admin-Bereich
über „👑 Plus verwalten" frei: suchen, dann 30 Tage, 1 Jahr oder dauerhaft; dort auch wieder entziehen.

Alternativ per SQL: Plus zum Testen ohne Kauf (Benutzername ersetzen), steht auch im Kopf der SQL-Datei:

```sql
insert into public.plus_entitlements (user_id, active, product_id, store, period_type, first_purchased_at)
select id, true, 'manual_test', 'MANUAL', 'PROMOTIONAL', now() from public.users where username = 'your_username'
on conflict (user_id) do update set active = true, expires_at = null;
```

## 2. Stores (Abo-Produkte)

- **App Store Connect:** Vertrag „Paid Apps" + Bank/Steuer, Abo-Gruppe „EFRED Plus", Produkte `efred_plus_monthly` (3,99 €) und
  `efred_plus_annual` (24,99 €), beim Jahresabo 7 Tage gratis als Einführungsangebot.
- **Google Play Console:** Zahlungsprofil, Abo `efred_plus` mit Basis-Tarifen monatlich und jährlich, 7 Tage Test beim Jahres-Tarif.

## 3. RevenueCat

1. Projekt anlegen, iOS-App (Bundle `app.efred.mobile`) und Android-App (Paket `app.efred.mobile`) verbinden.
2. Entitlement mit dem Namen **`plus`** anlegen, beide Produkte zuordnen.
3. Offering „default" mit den Paketen **Monthly** und **Annual**.
4. Integrations → Webhooks: URL `https://bvkdaoxjnojtwqfipgao.supabase.co/functions/v1/revenuecat-webhook`,
   Authorization-Header = derselbe Text wie `REVENUECAT_WEBHOOK_AUTH`.
5. Project settings → „Transfer behavior": **Keep with original App User ID** (ein Abo wandert nicht auf ein zweites EFRED-Konto).

## 4. AdMob

1. Konto, je eine App für iOS und Android, je drei Anzeigenblöcke: Interstitial, Rewarded, Banner.
2. „Datenschutz & Mitteilungen": DSGVO-Einwilligungsnachricht erstellen (wird in der EU automatisch gezeigt).
3. `app-ads.txt` von AdMob auf `https://efred.app/app-ads.txt` legen.
4. In AdMob die Inhaltsfilter passend zur App setzen (die App begrenzt Anzeigen zusätzlich auf Einstufung „T").

## 5. Pakete und app.json

```bash
npm install react-native-purchases@9.6.7 react-native-google-mobile-ads@15.8.3
```

(Diese Versionen passen zu React Native 0.76 / Expo SDK 52. Neuere Hauptversionen verlangen ein neueres React Native.)

In `app.json` unter `plugins` ergänzen (die App-IDs mit `~` aus AdMob, keine Geheimnisse):

```json
["react-native-google-mobile-ads", {
  "androidAppId": "ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX",
  "iosAppId": "ca-app-pub-XXXXXXXXXXXXXXXX~XXXXXXXXXX"
}]
```

Wichtig: Das Werbe-Paket darf **nur zusammen mit diesem Plugin-Eintrag** installiert werden – ohne App-ID stürzt die Android-App beim Start ab.
Wenn du zuerst nur Plus startest, installiere zunächst nur `react-native-purchases`.

## 6. Schalter (EAS-Umgebungsvariablen, öffentliche App-Schlüssel)

| Name | Wert |
|---|---|
| `EXPO_PUBLIC_PLUS_ENABLED` | `1` |
| `EXPO_PUBLIC_REVENUECAT_IOS_KEY` | öffentlicher SDK-Key `appl_…` |
| `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` | öffentlicher SDK-Key `goog_…` |
| `EXPO_PUBLIC_ADS_ENABLED` | `1` |
| `EXPO_PUBLIC_ADMOB_INTERSTITIAL_IOS` / `_ANDROID` | Anzeigenblock-ID `ca-app-pub-…/…` |
| `EXPO_PUBLIC_ADMOB_REWARDED_IOS` / `_ANDROID` | Anzeigenblock-ID |
| `EXPO_PUBLIC_ADMOB_BANNER_IOS` / `_ANDROID` | Anzeigenblock-ID |

Im Entwicklungs-Build zeigt die App immer Googles Test-Anzeigen.

## 7. Build und Store-Angaben

- Neuer Build für iOS und Android nötig (neue native Pakete, kein OTA).
- **Datenschutzerklärung und Nutzungsbedingungen ergänzen**: Abo (Preis, Laufzeit, Kündigung), RevenueCat als Zahlungsdienst,
  Google AdMob als Werbepartner. Ohne das lehnt Apple Abos ab.
- Play Console: „App enthält Werbung" = Ja, Datensicherheits-Formular aktualisieren.
- App Store Connect: Datenschutz-Angaben aktualisieren (Käufe; Werbedaten/Gerätekennung durch AdMob).

## 8. Testen

- Plus per SQL (Abschnitt 1): Profil zeigt goldene Mitgliedskarte und Krone, „Begleiter-Look" speichert und das Outfit sitzt am 3D-Begleiter, „Meine Statistiken" lädt, keine Anzeigen.
- Decks: Party → Kategorien zeigt „👑 Nachtgespräche" (ohne Plus mit 🔒, Tippen führt zur Kaufseite). Als Mitglied Raum damit öffnen, ein zweites Konto ohne Plus tritt bei und spielt mit.
- Raum-Design: Farbe und Begrüßung speichern, Raum öffnen → Banner in der Lobby, auch beim Gast.
- Streak-Schutz: in der Mitgliedskarte steht „bereit"; nach einem verpassten Tag bleibt die Serie beim nächsten Antworten erhalten und der Schutz ist für den Monat verbraucht.
- Kauf: iOS-Sandbox-Tester bzw. Play-Lizenztester, Jahresabo mit Testphase kaufen → Willkommens-Karte, nach wenigen Sekunden Zeile in `plus_entitlements`.
- Kündigung/Ablauf im Sandbox-Zeitraffer: `active` wird `false`, Look und Krone verschwinden, Anzeigen kommen zurück.
- Werbung: Party-Runde zu Ende spielen (frühestens 3 Minuten nach App-Start) → Vollbild-Anzeige; Rangliste → Banner; Begleiter-Look als Nicht-Mitglied → „24 Stunden gratis ausprobieren".

## Was wo steckt

| Thema | Dateien |
|---|---|
| Regeln, Katalog, Schalter | `lib/plus.ts` (+ Test) |
| Käufe | `lib/purchases.ts`, `app/plus.tsx`, `supabase/functions/revenuecat-webhook/` |
| Status in der App | `lib/usePlus.ts`, `components/PlusEntry.tsx`, `components/PlusBadge.tsx` |
| Outfits am 3D-Begleiter, Aura, Namensfarbe | `app/plus-look.tsx`, `lib/companion3d/outfits.ts`, `components/CompanionLookView.tsx` |
| Streak-Schutz | `lib/streakSave.ts`, `store/index.ts`, SQL `record_answer_stats()` |
| Plus-Decks | `lib/plusDecks.ts`, `lib/useArenas.ts`, `supabase/functions/room-actions/index.ts` |
| Raum-Design | `app/plus-room.tsx`, `components/RoomStyleBanner.tsx` |
| Statistiken | `app/plus-stats.tsx` |
| Werbung | `lib/ads.ts`, `lib/useGameEndAd.ts`, `components/AdBanner.tsx` |
