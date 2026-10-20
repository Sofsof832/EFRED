# Datenschutz — „Dein Charakter“ + KI-Zwilling (Entwurf 2026-10-19)

**Status: Entwurf, nicht veröffentlicht. Keine Rechtsberatung — vor dem Einschalten für alle juristisch prüfen lassen.**

Gehört zu: `supabase/sql/ai_character.sql`, `supabase/functions/twin/`, `app/character.tsx`, `components/TwinGuess.tsx`.
Version der Einwilligung: `TWIN_CONSENT_VERSION = "2026-10-19-entwurf"` in `lib/twin.ts` — wird bei jeder Zustimmung mitgespeichert (`ai_consents.policy_version`). Wenn der Text unten veröffentlicht wird, beides auf dasselbe Datum setzen.

> Achtung: `docs/legal/PRIVACY_POLICY_UPDATE.md` sagt „Do not add Anthropic“. Das stimmt nur, solange der KI-Zwilling **aus** ist. Sobald er für echte Nutzer an ist („Alle“), muss Anthropic in die Datenschutzerklärung (Block 3 unten).

---

## 1. Was die Funktion tatsächlich macht (gegen den Code geprüft)

**„In Zahlen“ (immer, ohne KI):** Anzahl Antworten, Tage, Geschichten, Ø Länge, erhaltene Reaktionen, Serie, Anteil der Entscheidungen mit der Mehrheit, Themen. Wird in der Datenbank aus den **eigenen** Antworten berechnet (`get_my_character_stats`). Nichts verlässt Supabase. Nur die angemeldete Person selbst sieht ihre Zahlen.

**KI-Zwilling (freiwillig, standardmäßig aus):**

| | |
|---|---|
| Schalter | `app_settings.twin_enabled` = `off` (Start) / `admins` / `all`, im Admin-Bereich. Solange `off`: niemand kann zustimmen, es geht nichts an die KI. |
| Zustimmung | In der App (Sheet mit 5 Punkten + Häkchen für heikle Themen). Gespeichert: Zeitpunkt, Textversion, Häkchen ja/nein. |
| An Anthropic geht | Text der **eigenen** Antworten außerhalb von Party (Porträt: bis 300 neueste; Chat: 60; Tipp: 80), die Fragetexte, die gewählte Antwortoption, Datum, Fragetyp, Thema. Beim Chat zusätzlich die Nachricht und die letzten 12 Chat-Nachrichten sowie die Zwillings-Beschreibung. |
| Geht **nicht** an Anthropic | Benutzername, Anzeigename, E-Mail, Nutzer-ID, Profilbild, Antworten anderer, Party-Antworten, gemeldete Antworten. Antworten zu **Politik, Krieg & Frieden, Gesundheit** nur mit extra Häkchen. Fürs Porträt keine Antworten von heute (damit der Tipp auf heutige Karten fair bleibt); beim Tipp nie die Antwort auf genau diese Karte. |
| Gespeichert bei EFRED (Supabase) | `ai_consents` (Zustimmung/Widerruf), `user_personas` (Porträt + Beschreibung, wie der Zwilling denkt, Anzahl genutzter Antworten, Modell), `twin_messages` (Chat, höchstens die letzten 100), `twin_predictions` (Tipp pro Karte + echte Wahl). |
| Wer sieht es | Nur die Person selbst (Row Level Security „nur eigene Zeilen“). Schreiben nur der Server. Admins sehen nur Zahlen (Anzahl Zustimmungen, Porträts, Fragen, Trefferquote) — keine Inhalte. |
| Ausschalten | Ein Knopf in der App: löscht Porträt, Chat und Tipps **sofort** (in derselben Datenbank-Transaktion). Der Zustimmungs-Eintrag behält nur den Widerrufszeitpunkt. |
| Konto löschen | Löscht alle vier Tabellen-Einträge (ON DELETE CASCADE). |
| Grenzen | pro Person und Tag: 3 Porträts, 30 Chat-Fragen, 12 Tipps. |
| Fehlerberichte | Die Server-Funktion `twin` meldet Fehler an Sentry **ohne** Nutzer-ID und ohne Texte. |

**KI-Vorschläge für Tagesfragen (`world-drafts`):** schickt nur öffentliche Schlagzeilen und Feed-Zusammenfassungen von Nachrichtenseiten an Anthropic — **keine personenbezogenen Daten von Nutzern**. Kein Eintrag in der Datenschutzerklärung nötig (bitte trotzdem in der Prüfung erwähnen).

**Anthropic (geprüft am 2026-10-19):**
- Anthropic ist **Auftragsverarbeiter**; der Data Processing Addendum ist per Verweis Teil der Commercial Terms ([DPA](https://www.anthropic.com/legal/data-processing-addendum)).
- Vertragspartner laut [Commercial Terms](https://www.anthropic.com/legal/commercial-terms): **Anthropic Ireland, Limited**, wenn der Kunde (der Inhaber des API-Kontos) im EWR, in der Schweiz oder im Vereinigten Königreich sitzt — sonst **Anthropic, PBC** (USA). In Block 3c unten den passenden Namen einsetzen.
- Drittlandtransfer USA: EU-Standardvertragsklauseln (Modul 2/3) im DPA. Das EU-US Data Privacy Framework wird dort nicht genannt.
- Speicherung bei Anthropic: Ein- und Ausgaben der API werden **innerhalb von 30 Tagen** gelöscht — außer bei Verstoß gegen die Nutzungsrichtlinien (bis zu 2 Jahre) oder gesetzlicher Pflicht ([Anthropic Privacy Center](https://privacy.claude.com/en/articles/7996866-how-long-does-anthropic-store-my-organizations-data)).
- Kein Training: „Anthropic may not train models on Customer Content from Services“ ([Commercial Terms](https://www.anthropic.com/legal/commercial-terms)).

## 2. Rechtsgrundlagen (Vorschlag, prüfen lassen)

- **Einwilligung**, Art. 6 Abs. 1 lit. a DSGVO — der Zwilling ist freiwillig und für das Spiel nicht nötig.
- **Ausdrückliche Einwilligung**, Art. 9 Abs. 2 lit. a DSGVO, soweit Antworten politische Meinungen, religiöse Überzeugungen oder Gesundheit erkennen lassen. Deshalb sind diese Themen standardmäßig ausgeschlossen und brauchen ein eigenes Häkchen. Das Porträt darf solche Merkmale nie benennen (steht im Prompt; die Person sieht das Ergebnis selbst und kann jederzeit löschen).
- **Widerruf** (Art. 7 Abs. 3): so einfach wie die Zustimmung — ein Knopf, Löschung sofort.
- **Profiling:** Ja, im Sinne von Art. 4 Nr. 4. **Keine** automatisierte Entscheidung mit rechtlicher oder ähnlich erheblicher Wirkung (Art. 22) — das Ergebnis sieht nur die Person selbst, es wird nichts danach entschieden.
- **Alter:** Mindestalter laut Nutzungsbedingungen 17 → Einwilligung durch die Person selbst (Art. 8 DSGVO, 16 Jahre in DE).
- **DSFA (Art. 35):** Profiling + mögliche besondere Kategorien (nur mit Häkchen) + neue Technologie → kurze Datenschutz-Folgenabschätzung empfohlen (Punkte: Zweck, Datenfluss aus Abschnitt 1, Risiken: Fehleinschätzung, Rückschlüsse auf heikle Merkmale, Drittlandtransfer; Maßnahmen: Opt-in, Ausschluss heikler Themen, nur eigene Sicht, Sofort-Löschung, 30-Tage-Löschung bei Anthropic, keine Nutzer-ID an die KI).

---

## 3. Texte zum Einfügen in die Datenschutzerklärung

Gleiche Abschnittsnummern wie in `docs/legal/PRIVACY_POLICY_UPDATE.md`.

### 3a. Abschnitt „2. Welche Daten wir erheben“ / „2. Data We Collect“ — neu

**DE**

> **Dein Charakter und KI-Zwilling (freiwillig):** In „Dein Charakter“ zeigen wir dir Zahlen zu deinen eigenen Antworten (z. B. wie viele Antworten, wie oft du mit der Mehrheit stimmst). Diese werden in unserer Datenbank berechnet und sind nur für dich sichtbar.
> Wenn du den KI-Zwilling aktivierst, erstellen wir aus deinen eigenen Antworten außerhalb von Party ein Porträt, wie du denkst, und einen KI-Zwilling, der Fragen in deinem Stil beantwortet und auf Karten mit Antwortoptionen tippt, was du wählst. Dafür verarbeiten wir: den Text deiner Antworten, die zugehörigen Fragen, deine gewählten Antwortoptionen, Datum, Fragetyp und Thema, deine Nachrichten an den Zwilling und seine Antworten. Antworten zu Politik, Krieg & Frieden und Gesundheit verwenden wir nur, wenn du das gesondert erlaubst. Benutzername, E-Mail-Adresse und Nutzer-ID werden dabei nicht an den KI-Anbieter übermittelt. Wir speichern deine Einwilligung (Zeitpunkt und Textversion), dein Porträt, die Beschreibung deines Zwillings, die letzten 100 Chat-Nachrichten und die Tipps deines Zwillings. Nur du kannst diese Daten sehen.

**EN**

> **Your character and AI twin (optional):** In "Your character" we show you numbers about your own answers (e.g. how many answers, how often you side with the majority). They are calculated in our database and visible only to you.
> If you activate the AI twin, we use your own answers outside Party to create a portrait of how you think and an AI twin that answers questions in your style and guesses what you will pick on cards with answer options. For this we process: the text of your answers, the related questions, the answer options you picked, date, question type and topic, your messages to the twin and its replies. We use answers about politics, war & peace and health only if you allow it separately. Your username, email address and user ID are not sent to the AI provider. We store your consent (time and text version), your portrait, your twin's description, the last 100 chat messages and your twin's guesses. Only you can see this data.

### 3b. Abschnitt „3. Warum wir diese Daten erheben“ / „3. Why We Collect This Data“ — neu

**DE**

> - **KI-Zwilling:** Porträt, Zwilling-Antworten und Tipps nur mit deiner Einwilligung (Art. 6 Abs. 1 lit. a DSGVO); soweit deine Antworten politische Meinungen, religiöse Überzeugungen oder Gesundheit erkennen lassen, nur mit deiner ausdrücklichen Einwilligung (Art. 9 Abs. 2 lit. a DSGVO). Du kannst die Einwilligung jederzeit in der App widerrufen („KI-Zwilling ausschalten & alles löschen“); die Rechtmäßigkeit der bis dahin erfolgten Verarbeitung bleibt unberührt. Es findet keine automatisierte Entscheidung statt, die dir gegenüber rechtliche Wirkung entfaltet oder dich ähnlich erheblich beeinträchtigt.
> - **Dein Charakter (Zahlen):** Anzeige deiner eigenen Spielstatistik (Art. 6 Abs. 1 lit. b DSGVO).

**EN**

> - **AI twin:** portrait, twin replies and guesses only with your consent (Art. 6(1)(a) GDPR); insofar as your answers reveal political opinions, religious beliefs or health, only with your explicit consent (Art. 9(2)(a) GDPR). You can withdraw your consent at any time in the app ("Turn off AI twin & delete everything"); this does not affect the lawfulness of processing before the withdrawal. There is no automated decision that has legal effects on you or similarly significantly affects you.
> - **Your character (numbers):** showing your own game statistics (Art. 6(1)(b) GDPR).

### 3c. Abschnitt „4. Drittanbieter“ / „4. Third-Party Services“ — neu

**DE**

> **Anthropic (KI-Zwilling)**
> Anbieter ist [Anthropic Ireland, Limited, Irland | Anthropic, PBC, USA — passend zum Vertragspartner wählen]. Nur wenn du den KI-Zwilling aktiviert hast, übermitteln wir die in Abschnitt 2 genannten Daten (ohne Benutzername, E-Mail-Adresse und Nutzer-ID) an die Claude-API von Anthropic, um dein Porträt, die Antworten deines Zwillings und seine Tipps zu erstellen. Anthropic verarbeitet die Daten als Auftragsverarbeiter auf Grundlage eines Auftragsverarbeitungsvertrags und verwendet sie nicht zum Training seiner Modelle. Anthropic löscht die übermittelten Daten und die Ergebnisse nach eigenen Angaben innerhalb von 30 Tagen; länger nur, wenn dies zur Durchsetzung der Nutzungsrichtlinien von Anthropic oder gesetzlich erforderlich ist. Soweit die Daten dabei in den USA verarbeitet werden, erfolgt die Übermittlung auf Grundlage der EU-Standardvertragsklauseln (Durchführungsbeschluss (EU) 2021/914). Datenschutzinformationen von Anthropic: https://www.anthropic.com/legal/privacy

**EN**

> **Anthropic (AI twin)**
> The provider is [Anthropic Ireland, Limited, Ireland | Anthropic, PBC, USA — pick the one you contracted with]. Only if you have activated the AI twin do we send the data listed in section 2 (without username, email address and user ID) to Anthropic's Claude API to create your portrait, your twin's replies and its guesses. Anthropic processes the data as a processor under a data processing agreement and does not use it to train its models. According to Anthropic, the data sent and the results are deleted within 30 days; longer only where required to enforce Anthropic's usage policy or by law. Insofar as the data is processed in the USA, the transfer is based on the EU Standard Contractual Clauses (Commission Implementing Decision (EU) 2021/914). Anthropic's privacy information: https://www.anthropic.com/legal/privacy

### 3d. Abschnitt „5. Datenspeicherung & Löschung“ / „5. Data Storage & Deletion“ — ergänzen

**DE** (in die Liste „Vollständig gelöscht werden“ aufnehmen, plus neuer Absatz)

> … dein Porträt, die Beschreibung deines KI-Zwillings, dein Chat mit ihm, seine Tipps und deine Einwilligung dazu …
>
> **KI-Zwilling ausschalten:** Schaltest du den KI-Zwilling in der App aus, löschen wir Porträt, Chat und Tipps sofort; von deiner Einwilligung speichern wir nur, wann du sie widerrufen hast. Chat-Nachrichten speichern wir höchstens bis zu den letzten 100.

**EN**

> … your portrait, your AI twin's description, your chat with it, its guesses and your consent to it …
>
> **Turning off the AI twin:** If you turn off the AI twin in the app, we delete the portrait, chat and guesses right away; of your consent we keep only the time you withdrew it. We keep at most the last 100 chat messages.

---

## 4. Bevor „Alle“ eingeschaltet wird — Checkliste

1. Datenschutzerklärung mit 3a–3d veröffentlicht (DE + EN; AR-Fassung, falls die Seite eine hat). `TWIN_CONSENT_VERSION` auf das Veröffentlichungsdatum setzen, App-Update ausrollen.
2. Im Anthropic-Konto (Console) prüfen: Commercial Terms + DPA gelten für die Organisation, deren Schlüssel `CLAUDE_API_KEY` ist.
3. Juristische Prüfung der Rechtsgrundlagen (Abschnitt 2) und kurze DSFA.
4. App Store Connect → App-Datenschutz und Google Play → Datensicherheit prüfen: Nutzerinhalte werden bereits erhoben; prüfen, ob die Weitergabe an einen Auftragsverarbeiter (Anthropic) eine Änderung der Angaben erfordert.
5. Erst „Nur Admins“ (eigene Daten), dann „Alle“.
6. `docs/legal/PRIVACY_POLICY_UPDATE.md`: den Hinweis „Do not add Anthropic“ durch einen Verweis auf dieses Dokument ersetzen.
