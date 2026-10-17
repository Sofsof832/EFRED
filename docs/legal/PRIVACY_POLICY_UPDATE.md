# Privacy Policy — changes to publish (version 2026-10-04)

The live page `https://sofsof832.github.io/EFRED/privacy-policy.html` is **not in this repository**. It has German and English sections — apply each block below in both, in the section named in its heading. Each block is plain text that can be pasted into the existing HTML (paragraphs / bullet lists); headings follow the page's existing numbering.

Version: **2026-10-04** — the same value as `TERMS_VERSION` in `lib/legal.ts`, which new accounts accept at signup. If the published wording changes materially after this date, update both together.

Status: **prepared, not published.**

Every statement below was checked against the code and the live database schema on 2026-10-04. The Sentry statements were checked against the Sentry project settings (EU region, "Prevent Storing of IP Addresses" enabled) and the accepted Sentry DPA (version 5.1.0).

Do **not** add Anthropic: answer moderation runs inside the database (word filter); no answer text leaves Supabase.

---

## 1. Section "2. Welche Daten wir erheben" / "2. Data We Collect" — add these sub-sections

### 1a. "Technische Daten" / "Technical Data" — add

**DE**

> **Absturz- und Fehlerdiagnose (App):** Wenn die App abstürzt oder ein Fehler auftritt, erstellen wir einen technischen Fehlerbericht. Er enthält die Fehlermeldung und Programmstelle (Stacktrace), technische Geräte- und App-Informationen (z. B. Gerätemodell, Betriebssystem und -version, App-Version und Build, Kennung eines App-Updates), die zuletzt geöffnete App-Ansicht, die letzten technischen Schritte vor dem Fehler (z. B. Seitenwechsel, Warnungen und Fehlermeldungen der App) sowie deine Nutzer-ID, damit wir einen Fehler einem Konto zuordnen und gezielt beheben können. Außerdem erfassen wir, ob eine App-Sitzung mit oder ohne Absturz endete, und messen bei einem kleinen Teil der Sitzungen (ca. 5 %) Ladezeiten und Bildschirmwechsel. E-Mail-Adresse und Benutzername werden nicht übermittelt, und wir senden Inhalte deiner Antworten oder Kommentare nicht bewusst mit.
>
> **Fehlerdiagnose (Server):** Auch unsere Server-Funktionen (z. B. für Party-Räume und den Versand von Push-Benachrichtigungen) melden technische Fehler. Diese Berichte enthalten technische Angaben zum Fehler und zum betroffenen Vorgang (z. B. eine Raum-Kennung), aber keine Nutzer-ID.

**EN**

> **Crash and error diagnostics (app):** If the app crashes or an error occurs, we create a technical error report. It contains the error message and code location (stack trace), technical device and app information (e.g. device model, operating system and version, app version and build, the identifier of an app update), the app screen that was last open, the last technical steps before the error (e.g. screen changes, the app's warnings and error messages), and your user ID, so we can link an error to an account and fix it. We also record whether an app session ended with or without a crash, and for a small share of sessions (about 5 %) we measure loading times and screen changes. Your email address and username are not transmitted, and we do not deliberately include the content of your answers or comments.
>
> **Error diagnostics (server):** Our server functions (e.g. for party rooms and for sending push notifications) also report technical errors. These reports contain technical details about the error and the affected operation (e.g. a room identifier), but no user ID.

### 1b. "Bei der Nutzung" / "During Use" — add

**DE**

> **Nutzungsdaten:** Wir speichern, wie die App genutzt wird — z. B. App-Start, Öffnen des Feeds, angesehene und übersprungene Antworten im Feed, geöffnete Antworten und Profile, Reaktionen, Kommentare, Follows, Teilen, Aufrufen und Überspringen der Tagesfragen sowie den Abschluss des Onboardings — jeweils mit deiner Nutzer-ID, einer zufälligen Sitzungskennung und dem Zeitpunkt. Zusätzlich speichern wir, welche Antworten dir im Feed bereits angezeigt wurden, damit „Für dich“ dir nicht dieselben Antworten erneut zeigt. Diese Daten bleiben in unserer Datenbank (Supabase) und werden nicht an Werbe- oder Analyse-Anbieter weitergegeben.
>
> **Blockierliste:** Wenn du andere Nutzer blockierst, speichern wir, wen du blockiert hast. Die Liste ist nur für dich sichtbar und wird verwendet, um Inhalte auszublenden und Interaktionen zwischen euch in beide Richtungen zu verhindern. Ob dich jemand blockiert hat, wird dir nicht angezeigt.
>
> **Meldungen:** Wenn du eine Antwort, einen Kommentar oder eine Profilfrage meldest, speichern wir den gemeldeten Inhalt, den von dir gewählten Grund, deine optionale Notiz, den Zeitpunkt und dein Konto. Unsere Moderatoren sehen dabei deinen Benutzernamen. Die gemeldete Person erfährt nicht, wer gemeldet hat.
>
> **Moderation und Sperren:** Wird ein Konto wegen Verstößen gegen die Nutzungsbedingungen gesperrt, speichern wir einen Sperrvermerk (betroffenes Konto, optionaler Grund, Zeitpunkt und welcher Moderator gesperrt hat). Entfernen wir einen deiner Inhalte, erhältst du darüber eine Benachrichtigung.
>
> **Zustimmung zu den Rechtstexten:** Bei der Registrierung speichern wir, welche Version der Nutzungsbedingungen und der Datenschutzerklärung du akzeptiert hast, und den Zeitpunkt deiner Zustimmung — zusammen mit deinen Kontodaten.

**EN**

> **Usage data:** We store how the app is used — e.g. app start, opening the feed, answers viewed and skipped in the feed, answers and profiles opened, reactions, comments, follows, sharing, opening and skipping the daily questions, and completing onboarding — each with your user ID, a random session identifier and the time. We also store which answers have already been shown to you in the feed, so that "For You" does not show you the same answers again. This data stays in our database (Supabase) and is not passed on to advertising or analytics providers.
>
> **Block list:** If you block other users, we store whom you have blocked. The list is visible only to you and is used to hide content and to prevent interactions between you in both directions. You are not shown whether someone has blocked you.
>
> **Reports:** If you report an answer, a comment or a profile question, we store the reported content, the reason you selected, your optional note, the time and your account. Our moderators see your username. The reported person is not told who reported them.
>
> **Moderation and suspensions:** If an account is suspended for violating the Terms of Service, we store a suspension record (the affected account, an optional reason, the time and which moderator suspended it). If we remove one of your posts, you receive a notification about it.
>
> **Consent to the legal texts:** When you sign up, we store which version of the Terms of Service and the Privacy Policy you accepted and when you gave your consent — together with your account data.

## 2. Section "3. Warum wir diese Daten erheben" / "3. Why We Collect This Data" — add

**DE**

> - **Fehlerbehebung und Stabilität:** Absturz-, Fehler- und Performance-Berichte (berechtigtes Interesse an einer funktionierenden und sicheren App, Art. 6 Abs. 1 lit. f DSGVO).
> - **Verbesserung der App und des Feeds:** Nutzungsdaten und angezeigte Feed-Einträge (berechtigtes Interesse, Art. 6 Abs. 1 lit. f DSGVO).
> - **Sicherheit der Community:** automatischer Wortfilter für Antworten, Kommentare und Profilfragen; Meldungen, Blockieren, Entfernen von Inhalten und Kontosperren zum Schutz vor Missbrauch (Art. 6 Abs. 1 lit. b und f DSGVO).
> - **Nachweis deiner Zustimmung** zu den Nutzungsbedingungen (Art. 6 Abs. 1 lit. b und f DSGVO).

**EN**

> - **Troubleshooting and stability:** crash, error and performance reports (legitimate interest in a working and secure app, Art. 6(1)(f) GDPR).
> - **Improving the app and the feed:** usage data and feed items shown (legitimate interest, Art. 6(1)(f) GDPR).
> - **Community safety:** automatic word filter for answers, comments and profile questions; reports, blocking, removal of content and account suspensions to protect against abuse (Art. 6(1)(b) and (f) GDPR).
> - **Record of your consent** to the Terms of Service (Art. 6(1)(b) and (f) GDPR).

> ⚠️ The legal bases are a proposal mirroring the page's existing style — have them confirmed in the legal review.

## 3. Section "4. Drittanbieter" / "4. Third-Party Services" — add after "Expo / EAS"

**DE**

> **Sentry (Absturz- und Fehlerdiagnose)**
> Anbieter ist Functional Software, Inc. („Sentry“), USA. Wir haben für unser Sentry-Projekt die Datenspeicherung in der EU-Region (Frankfurt) gewählt. Sentry erhält die oben beschriebenen technischen Fehler-, Sitzungs- und Performance-Berichte aus der App (einschließlich deiner Nutzer-ID) und aus unseren Server-Funktionen (ohne Nutzer-ID). Beim Empfang eines Berichts verarbeitet Sentry technisch auch die IP-Adresse des sendenden Geräts. Wir haben Sentry so eingestellt, dass IP-Adressen nicht gespeichert werden. Wir nutzen Sentry ausschließlich zur Fehlerbehebung — nicht für Werbung und nicht für Tracking über andere Apps oder Websites hinweg. Mit Sentry haben wir einen Auftragsverarbeitungsvertrag geschlossen. Soweit dabei Daten in die USA übermittelt werden oder von dort aus auf sie zugegriffen werden kann, erfolgt dies nach diesem Vertrag auf Grundlage des EU-US Data Privacy Framework; soweit dieses nicht anwendbar ist, auf Grundlage der EU-Standardvertragsklauseln (Durchführungsbeschluss (EU) 2021/914 der Europäischen Kommission). Datenschutzinformationen von Sentry: https://sentry.io/privacy/

**EN**

> **Sentry (crash and error diagnostics)**
> The provider is Functional Software, Inc. ("Sentry"), USA. For our Sentry project we chose data storage in the EU region (Frankfurt). Sentry receives the technical error, session and performance reports described above from the app (including your user ID) and from our server functions (without a user ID). When receiving a report, Sentry also technically processes the IP address of the sending device. We have configured Sentry not to store IP addresses. We use Sentry solely for troubleshooting — not for advertising and not for tracking across other apps or websites. We have concluded a data processing agreement with Sentry. Insofar as data is transferred to the USA or may be accessed from there, this is based, under that agreement, on the EU-U.S. Data Privacy Framework and, where it does not apply, on the EU Standard Contractual Clauses (European Commission Implementing Decision (EU) 2021/914). Sentry's privacy information: https://sentry.io/privacy/

## 4. Section "5. Datenspeicherung & Löschung" / "5. Data Storage & Deletion" — add

**DE**

> **Konto löschen:** Du kannst dein Konto jederzeit in der App löschen (Profil → Einstellungen → Konto löschen).
>
> **Vollständig gelöscht werden:** deine Zugangsdaten (E-Mail-Adresse, Passwort) samt der gespeicherten Zustimmung zu den Rechtstexten, dein Profil und Profilbild, deine Kommentare, deine Reaktionen auf Antworten und Kommentare, deine Follows (in beide Richtungen), deine Blockierliste, Benachrichtigungen an dich und von dir, deine Push-Tokens, dein Fortschritt (XP, Level, Abzeichen, Erfolge), deine Begleiter-Daten, deine Zeitkapsel- und Reise-Einträge, deine Fragenvorschläge, die Liste der dir angezeigten Feed-Einträge sowie ein etwaiger Sperrvermerk.
>
> **Anonymisiert erhalten bleiben** — ohne jeden Bezug zu deiner Person —, weil andere Nutzer darauf reagiert, geantwortet oder abgestimmt haben bzw. weil es sich um gemeinsame Spielverläufe handelt: deine Antworten, die von dir gestellten Profilfragen (sie werden zusätzlich deaktiviert), deine Stimmen und deine Teilnahme an Party-Runden, von dir abgegebene Meldungen sowie deine Nutzungsdaten (ohne Nutzer-ID).
>
> **Fehlerberichte bei Sentry** sind von der Kontolöschung nicht erfasst; sie werden nach Ablauf der für unser Sentry-Konto geltenden Aufbewahrungsfrist automatisch gelöscht.

**EN**

> **Deleting your account:** You can delete your account at any time in the app (Profile → Settings → Delete account).
>
> **Completely deleted:** your login data (email address, password) including the stored consent to the legal texts, your profile and profile picture, your comments, your reactions to answers and comments, your follows (in both directions), your block list, notifications to and from you, your push tokens, your progress (XP, level, badges, achievements), your companion data, your time capsule and journey entries, your question suggestions, the list of feed items shown to you, and any suspension record.
>
> **Kept in anonymised form** — without any link to you — because other users have reacted to, answered or voted on them, or because they are part of shared game histories: your answers, the profile questions you posted (which are also deactivated), your votes and your participation in party rounds, reports you submitted, and your usage data (without user ID).
>
> **Error reports at Sentry** are not covered by account deletion; they are deleted automatically once the retention period that applies to our Sentry account has passed.

## 5. Section "6. Mindestalter" / "6. Minimum Age"

No text change. Keep the minimum age consistent with the age rating chosen in App Store Connect (see `docs/APP_STORE_CONNECT_CHECKLIST.md` → Age rating).

---

## Before publishing — verify

1. **Legal bases** in section 2: confirm in the legal review.
2. **SQL live:** the suspension consequences described in the Terms assume `supabase/sql/user_suspension_extend.sql` is executed.
