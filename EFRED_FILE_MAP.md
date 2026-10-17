# EFRED — Datei-Landkarte

**Zweck:** Vollständige Übersicht aller Dateien in `app/`, `components/`, `lib/`, `supabase/functions/`, `supabase/sql/`, `constants/`, `store/`, `assets/` sowie der zentralen Konfigurationsdateien (`app.json`, `eas.json`, `package.json`). Sortiert nach Wichtigkeit (KRITISCH zuerst), innerhalb jeder Stufe nach Social-Relevanz absteigend.

**Legende Wichtigkeit** (technische Kritikalität für die App als Ganzes):
- **KRITISCH** — App/Kernschleife funktioniert ohne diese Datei nicht oder bricht still.
- **HOCH** — Zentrales Feature, täglich genutzt, App läuft aber grundsätzlich weiter ohne sie.
- **MITTEL** — Unterstützendes Feature, Nebenbildschirm oder Nischensystem.
- **NIEDRIG** — Kosmetisch, veraltet/totes Feature, einmaliger Fix, kaum berührt.

**Legende Social-Relevanz** (Bezug zu sozialen/Multiplayer-Funktionen — Reaktionen, Kommentare, Follows, Party-Modi, Feed, Teilen, Rangliste):
- **HOCH** — direkt Kernbestandteil sozialer Interaktion.
- **MITTEL** — unterstützt oder berührt soziale Funktionen indirekt.
- **NIEDRIG** — geringer sozialer Bezug.
- **KEINE** — rein technisch/infrastrukturell, kein sozialer Bezug.

**Stand:** 2026-09-16 · 178 Dateien/Einträge erfasst (`app/`: 25, `components/`: 20, `lib/`: 21, `supabase/functions/`: 7, `supabase/sql/`: 90, `store/`: 1, `constants/`: 1, `assets/`: 10, Konfiguration: 3).

Hinweis: Mehrere ähnliche Dateien (z. B. die 5 Entwicklungsstufen-Grafiken eines Begleiters, oder die Sound-Effekt-Dateien) sind in `assets/` zu einer Zeile zusammengefasst, da sie denselben Zweck und dieselbe Einstufung teilen — jeder einzelne Dateipfad ist darin trotzdem benannt.

---

## KRITISCH

| Datei / Ordner | Zweck | Wichtigkeit | Social-Relevanz |
|---|---|---|---|
| `app/(tabs)/index.tsx` | Heute-Screen: Kern-Spielschleife mit 3 Tagesfragen, Antworten, Reaktionen, Community-Sektion | KRITISCH | HOCH |
| `app/(tabs)/profile.tsx` | Auth-UI (Login/Signup) für Gäste + vollständiges Profil für eingeloggte Nutzer | KRITISCH | HOCH |
| `app/(tabs)/play/party.tsx` | Multiplayer-Hub (Modus-Auswahl) + komplette Crew-/Big-Party-Rundenlogik | KRITISCH | HOCH |
| `components/ReactionBar.tsx` | Emoji-Reaktionsleiste unter Antworten, steuert Begleiter-Fortschritt | KRITISCH | HOCH |
| `supabase/functions/room-actions` | Zustandsmaschine für alle Raum-Modi (Party/Couple/Whosaidit/Impostor/Guessme) | KRITISCH | HOCH |
| `supabase/sql/party_rooms.sql` | Basis-Policies für rooms/room_participants | KRITISCH | HOCH |
| `supabase/sql/reactions.sql` | Emoji-Reaktionen + "Antwort des Tages"-Auswahl | KRITISCH | HOCH |
| `supabase/sql/reaction_companion_migration.sql` | Begleiter-Entwicklung durch erhaltene Reaktionen statt Selbstauswahl (Phase 1) | KRITISCH | HOCH |
| `lib/supabase.ts` | Zentrale API-Schicht (18 Namespaces) — einzige Verbindung der App zu Supabase | KRITISCH | MITTEL |
| `supabase/sql/daily_slots.sql` | 3-Slot-System für Tagesfragen (ersetzt Einzelfrage) | KRITISCH | MITTEL |
| `supabase/sql/daily_confirm.sql` | Zweistufige Veröffentlichung: Staging + admin_confirm_daily_questions | KRITISCH | MITTEL |
| `supabase/sql/daily_fallback.sql` | Automatische Lückenfüllung (ensure_daily_questions, 30-Tage-Historie) | KRITISCH | MITTEL |
| `supabase/sql/daily_slot_groups.sql` | Aktuell gültige Typ-Gruppen je Slot inkl. 3-Stufen-Kaskade | KRITISCH | MITTEL |
| `supabase/sql/rls_answer_visibility.sql` | Schließt RLS-Sicherheitslücke bei answers/rooms/room_participants | KRITISCH | MITTEL |
| `store/index.ts` | Zustand-State-Management: 7 globale Stores (Auth, Spiel, Sprache, Fortschritt, Raum, Benachrichtigungen, Sound) | KRITISCH | MITTEL |
| `app/_layout.tsx` | Root-Layout: Auth-Sync mit Supabase-Session, Error Boundary, Push-/Audio-Setup, Onboarding-Redirect | KRITISCH | NIEDRIG |
| `app/(tabs)/_layout.tsx` | Tab-Navigation (Party/Heute/Feed/Profil/Admin), steuert Admin-Sichtbarkeit | KRITISCH | NIEDRIG |
| `lib/i18n.ts` | Alle Übersetzungen DE/AR/EN | KRITISCH | NIEDRIG |
| `supabase/sql/question_types.sql` | question_type-Enum + Spalte, Basis für das Slot-System | KRITISCH | NIEDRIG |
| `supabase/sql/random_question_rpc.sql` | get_random_question — zentrale Zufallsfragen-Auswahl für alle Modi | KRITISCH | NIEDRIG |
| `supabase/sql/award_xp_event_consolidated.sql` | Zentrale XP-Vergabe-Funktion für alle Standard-Aktionen | KRITISCH | NIEDRIG |
| `supabase/sql/admin_setup.sql` | is_admin(), admin_flags-Tabelle, zentrale Admin-Basisfunktionen | KRITISCH | KEINE |
| `package.json` | Abhängigkeiten und Build-/Start-Skripte | KRITISCH | KEINE |
| `app.json` | Expo-App-Konfiguration (Bundle-ID, Icons, Plugins, Splash) | KRITISCH | KEINE |

## HOCH

| Datei / Ordner | Zweck | Wichtigkeit | Social-Relevanz |
|---|---|---|---|
| `app/(tabs)/feed.tsx` | Social Feed: Antworten der gefolgten Nutzer mit Reaktionen/Kommentaren | HOCH | HOCH |
| `app/(tabs)/play/whosaidit.tsx` | "Wer hat das gesagt?"-Modus: Antworten den Autoren zuordnen | HOCH | HOCH |
| `app/(tabs)/play/impostor.tsx` | "Der Hochstapler"-Modus: verdecktes Rollenspiel mit Frage-Varianten | HOCH | HOCH |
| `app/(tabs)/play/guessme.tsx` | "Errate meine Antwort"-Modus: Vorhersagen für eine Zielperson | HOCH | HOCH |
| `app/leaderboard.tsx` | Globale und Freunde-Rangliste (nach Gesamt-XP) | HOCH | HOCH |
| `app/player/[id].tsx` | Öffentliches Profil eines anderen Spielers (Begleiter, Follow-Button, Kommentare) | HOCH | HOCH |
| `components/Companion.tsx` | Begleiter-Grafik-Renderer (Charakter-Kunst je Entwicklungsstufe) | HOCH | HOCH |
| `components/CompanionShowcase.tsx` | Begleiter-Sammlung als 2x2-Grid-Modal mit Detailansicht | HOCH | HOCH |
| `components/ShareCard.tsx` | Teilen-Bildgenerator für Antworten/Sieg-Ergebnisse | HOCH | HOCH |
| `components/CommentSection.tsx` | Kommentarfunktion unter Antworten (gefiltert, ratenlimitiert) | HOCH | HOCH |
| `components/WeeklyArchive.tsx` | 7-Tage-Rückblick mit Top-Antworten und Nachhol-Funktion | HOCH | HOCH |
| `lib/companions.ts` | Begleiter-Definitionen, Stufen-Schwellenwerte, dominanter Stil | HOCH | HOCH |
| `lib/useOwnCompanion.ts` | Hook: ermittelt eigenen dominanten Begleiter aus Reaktionsdaten | HOCH | HOCH |
| `lib/share.ts` | Gemeinsame Teilen-Funktion (ViewShot-Erfassung + Sharing) | HOCH | HOCH |
| `lib/follow.ts` | Geteilte Folgen/Entfolgen-Umschaltlogik | HOCH | HOCH |
| `supabase/functions/moderate-answer` | KI-Moderation neu eingereichter Antworten (Claude Haiku) | HOCH | HOCH |
| `supabase/functions/notify-engagement` | Push-Benachrichtigung bei Kommentar/Reaktion/Follow | HOCH | HOCH |
| `supabase/sql/party_guest_hosts.sql` | Gast kann einen Raum ohne Konto erstellen/hosten | HOCH | HOCH |
| `supabase/sql/whosaidit_mode.sql` | Komplette Spiellogik "Wer hat das gesagt?" | HOCH | HOCH |
| `supabase/sql/impostor_mode.sql` | Komplette Spiellogik "Der Hochstapler" | HOCH | HOCH |
| `supabase/sql/guessme_mode.sql` | Komplette Spiellogik "Errate meine Antwort" | HOCH | HOCH |
| `supabase/sql/follows_table.sql` | Folgen-Graph (Follower/Following), Basis für Feed/Freunde-Rangliste | HOCH | HOCH |
| `supabase/sql/comments.sql` | Kommentarfunktion inkl. Filter, Rate-Limit, Melden, Blockieren | HOCH | HOCH |
| `supabase/sql/notifications.sql` | In-App-Benachrichtigungen (Follow/Kommentar/Reaktion) | HOCH | HOCH |
| `supabase/sql/notify_engagement.sql` | Trigger-Logik für Engagement-Push-Benachrichtigungen | HOCH | HOCH |
| `supabase/sql/leaderboard.sql` | Globale und Freunde-Rangliste-RPCs | HOCH | HOCH |
| `supabase/sql/feed_optimization.sql` | get_feed/get_style_counts — Performance-Optimierung | HOCH | HOCH |
| `supabase/sql/weekly_archive.sql` | 7-Tage-Archiv-RPCs mit Nachhol-Funktion | HOCH | HOCH |
| `supabase/sql/reaction_worldmood_and_winner.sql` | Reaktionsbasierte WorldEmotionBar + Gewinner-Mechanik (Phase 2) | HOCH | HOCH |
| `app/(tabs)/admin/index.tsx` | Admin-Panel: Tagesfragen, Fragen-Verwaltung, Nutzer, Meldungen, Statistiken | HOCH | MITTEL |
| `app/(tabs)/play/couple.tsx` | Paar-Modus: privater 2-Spieler-Raum mit Zustimmen/Ablehnen-Mechanik | HOCH | MITTEL |
| `components/Avatar.tsx` | Profilbild-Komponente mit Storage-URL-Größenanpassung | HOCH | MITTEL |
| `lib/notifications.ts` | Lokale Tageserinnerung + Push-Token-Registrierung | HOCH | MITTEL |
| `supabase/sql/users_public_read_policy.sql` | RLS: öffentliches Lesen der users-Tabelle | HOCH | MITTEL |
| `supabase/sql/party_round_advance_sync.sql` | Synchronisierte Runden-Fortschaltung über alle Geräte | HOCH | MITTEL |
| `supabase/sql/couple_agreements.sql` | Aktueller Zustimmen/Ablehnen-Mechanismus + Kompatibilitäts-Score | HOCH | MITTEL |
| `supabase/sql/rate_limit.sql` | Atomares Rate-Limiting für RPCs/Kommentare | HOCH | MITTEL |
| `supabase/sql/reports.sql` | Melde-/Moderationswarteschlange mit Auto-Verbergen ab 3 Meldungen | HOCH | MITTEL |
| `supabase/sql/avatars_storage.sql` | Storage-Bucket + Policies für Profilbilder | HOCH | MITTEL |
| `app/onboarding.tsx` | Intro-Folien + Sprachwahl beim ersten Start (kein Login-Zwang) | HOCH | NIEDRIG |
| `app/settings.tsx` | Einstellungen: Sprache, Push-Toggles, Logout, Konto löschen | HOCH | NIEDRIG |
| `supabase/functions/delete-account` | Konto-Löschung mit vollständigem Daten-Lebenszyklus | HOCH | NIEDRIG |
| `supabase/sql/question_types_v2_enum.sql` | Erweitert Enum um judgment/perspective | HOCH | NIEDRIG |
| `supabase/sql/new_questions_batch.sql` | 900 neue Fragen (aktuelles Content-Batch), DE/AR/EN | HOCH | NIEDRIG |
| `supabase/sql/new_questions_priority.sql` | is_new-Prioritätssystem für Tagesrotation (Tier 0) | HOCH | NIEDRIG |
| `supabase/sql/daily_cron.sql` | pg_cron-Job: tägliche Rotation unabhängig vom App-Öffnen | HOCH | NIEDRIG |
| `supabase/sql/push_tokens.sql` | Speicherung von Push-Benachrichtigungs-Tokens | HOCH | NIEDRIG |
| `supabase/sql/account_deletion_fk_hardening.sql` | FK-Härtung für Kontolöschung (Anonymisieren vs. Löschen) | HOCH | NIEDRIG |
| `app/reset-password.tsx` | Passwort-Reset-Deep-Link-Landingscreen | HOCH | KEINE |
| `lib/database.types.ts` | Generierte Supabase-Typen (Tabellen/Funktionen) | HOCH | KEINE |
| `lib/alert.ts` | Web-sicherer Alert-Wrapper (Alert.alert ist auf Web ein No-Op) | HOCH | KEINE |
| `lib/rtl.ts` | RTL-Layout-Helfer (flexRow) für Arabisch | HOCH | KEINE |
| `supabase/sql/security_fix_xp_votes.sql` | Sicherheits-Fix gegen beliebige XP-Vergabe an fremde Nutzer | HOCH | KEINE |
| `constants/design.ts` | Design-Tokens: Farben, Typografie, Abstände, Style-Farb-Zuordnung | HOCH | KEINE |
| `eas.json` | EAS-Build-Profile (development/preview/production) | HOCH | KEINE |
| `assets/icon.png` | App-Icon (iOS/Android/Web) | HOCH | KEINE |

## MITTEL

| Datei / Ordner | Zweck | Wichtigkeit | Social-Relevanz |
|---|---|---|---|
| `app/followers.tsx` | Follower-/Following-Liste eines Nutzers | MITTEL | HOCH |
| `app/notifications.tsx` | Benachrichtigungs-Center (Follow/Kommentar/Reaktion) | MITTEL | HOCH |
| `app/question/[id].tsx` | Alle Antworten zu einer bestimmten Frage (aus Weekly Archive) | MITTEL | HOCH |
| `app/answer/[id].tsx` | Einzelantwort-Detailansicht, Sprungziel für Kommentar-/Reaktions-Benachrichtigungen | MITTEL | HOCH |
| `app/search.tsx` | Nutzersuche mit Follow-Buttons | MITTEL | HOCH |
| `components/CompanionXPRing.tsx` | Kompakte Begleiter-Anzeige mit Fortschrittsring (Profil) | MITTEL | HOCH |
| `components/DailySummaryShareCard.tsx` | "Alle 3 teilen"-Tageszusammenfassungskarte | MITTEL | HOCH |
| `supabase/sql/highlight_comment.sql` | "Kommentar des Tages"-Auswahl | MITTEL | HOCH |
| `assets/companions/anka_1.png – anka_5.png, anka_showcase_bg.png` | Anka-Begleiter-Grafiken (5 Entwicklungsstufen + Detail-Hintergrund) | MITTEL | HOCH |
| `assets/companions/dschinn_1.png – dschinn_5.png, dschinn_showcase_bg.png` | Dschinn-Begleiter-Grafiken (5 Entwicklungsstufen + Detail-Hintergrund) | MITTEL | HOCH |
| `assets/companions/saqr_1.png – saqr_5.png, saqr_showcase_bg.png` | Saqr-Begleiter-Grafiken (5 Entwicklungsstufen + Detail-Hintergrund) | MITTEL | HOCH |
| `assets/companions/layla_1.png – layla_5.png` | Layla-Begleiter-Grafiken (5 Entwicklungsstufen, ohne eigenen Detail-Hintergrund) | MITTEL | HOCH |
| `app/submit-question.tsx` | Formular für Community-Fragenvorschläge | MITTEL | MITTEL |
| `components/BadgesShowcase.tsx` | Abzeichen-Sammlung (Kategorie-Reisen) | MITTEL | MITTEL |
| `components/CoupleCompatibilityShareCard.tsx` | Kompatibilitäts-Ergebniskarte für Paar-Modus | MITTEL | MITTEL |
| `components/ReportModal.tsx` | Melden-Dialog für unangemessene Antworten | MITTEL | MITTEL |
| `components/QuestionAttribution.tsx` | "💡 von @username"-Credit-Zeile für Community-Fragen | MITTEL | MITTEL |
| `lib/couple.ts` | Paar-Modus Level-Progressionsformel (dupliziert in room-actions) | MITTEL | MITTEL |
| `lib/signupNudge.ts` | "Konto erstellen"-Prompt beim ersten Gast-Interaktionsversuch | MITTEL | MITTEL |
| `supabase/sql/question_attribution_display.sql` | Autor-Zuschreibung für Community-eingereichte Fragen | MITTEL | MITTEL |
| `supabase/sql/party_room_sizes.sql` | Raumgrößen-Konfiguration (Crew/Big Party) | MITTEL | MITTEL |
| `supabase/sql/room_join_routing.sql` | Routing-Logik beim Beitritt zu neuen Spielmodi | MITTEL | MITTEL |
| `supabase/sql/multiplayer_stall_hardening.sql` | Host-Force-Advance gegen hängende Runden (Whosaidit/Impostor/Guessme) | MITTEL | MITTEL |
| `supabase/sql/question_submissions.sql` | Community-Fragenvorschläge (Einreichen/Prüfen) | MITTEL | MITTEL |
| `components/TutorialOverlay.tsx` | 5-Folien-Einführung, erscheint einmalig nach erstem Login | MITTEL | NIEDRIG |
| `components/TimeCapsuleCard.tsx` | Zeitkapsel-Feature: introspektive Antwort, 6 Monate versiegelt | MITTEL | NIEDRIG |
| `components/JourneyCard.tsx` | Themen-Reisen: 8-Fragen-Serien mit XP und Abzeichen | MITTEL | NIEDRIG |
| `lib/arenas.ts` | Kategorie-Filterliste für Zufallsfragen-Pools | MITTEL | NIEDRIG |
| `lib/useAccentColor.ts` | Style-abhängige Farbinterpolation (native-Driver-sicher) | MITTEL | NIEDRIG |
| `lib/leveling.ts` | Level/XP-Kurve | MITTEL | NIEDRIG |
| `supabase/sql/admin_update_question.sql` | Admin-RPC zum Bearbeiten einzelner Fragen | MITTEL | NIEDRIG |
| `supabase/sql/admin_stats.sql` | get_admin_stats/get_recent_signups fürs Admin-Overview | MITTEL | NIEDRIG |
| `supabase/sql/question_types_content.sql` | Seed-Inhalte für question_type (erste Runde) | MITTEL | NIEDRIG |
| `supabase/sql/question_types_v2_content.sql` | Seed-Inhalte für die neuen v2-Typen | MITTEL | NIEDRIG |
| `supabase/sql/personal_questions_expansion.sql` | Erweiterung der confession/memory-Fragen | MITTEL | NIEDRIG |
| `supabase/sql/daily_answers_require_account.sql` | Tagesantworten erfordern ein echtes Konto | MITTEL | NIEDRIG |
| `supabase/sql/combo_system.sql` | Gewinn-Streak-XP-Multiplikator | MITTEL | NIEDRIG |
| `supabase/sql/couple_mode_enum.sql` | game_mode-Enum-Wert 'couple' | MITTEL | NIEDRIG |
| `supabase/sql/couple_sublevels.sql` | 8-Unterstufen-Fortschrittssystem für Paar-Modus | MITTEL | NIEDRIG |
| `supabase/sql/whosaidit_mode_enum.sql` | game_mode-Enum-Wert 'whosaidit' | MITTEL | NIEDRIG |
| `supabase/sql/impostor_mode_enum.sql` | game_mode-Enum-Wert 'impostor' | MITTEL | NIEDRIG |
| `supabase/sql/impostor_pairs.sql` | Kuratierte Fragenpaare (Varianten A/B) | MITTEL | NIEDRIG |
| `supabase/sql/guessme_mode_enum.sql` | game_mode-Enum-Wert 'guessme' | MITTEL | NIEDRIG |
| `supabase/sql/record_answer_stats_rpc.sql` | Statistik-Aufzeichnung pro abgegebener Antwort | MITTEL | NIEDRIG |
| `supabase/sql/time_capsule.sql` | Zeitkapsel-Funktion (Antwort 6 Monate versiegelt) | MITTEL | NIEDRIG |
| `supabase/sql/category_journeys.sql` | Themen-Reisen (5 Serien à 8 Fragen, Abzeichen) | MITTEL | NIEDRIG |
| `assets/companions/efred_universe.png` | Haupt-Illustration (Onboarding, Showcase-Hero, Heute-Screen) | MITTEL | NIEDRIG |
| `lib/deepLinks.ts` | Feste Passwort-Reset-Redirect-URL | MITTEL | KEINE |
| `lib/recoveryLink.ts` | Warm-Start-Zwischenspeicher für Passwort-Reset-Link | MITTEL | KEINE |
| `supabase/functions/admin-reset-password` | Admin-ausgelöster Passwort-Reset für Nutzer | MITTEL | KEINE |
| `supabase/sql/get_random_question_overload_fix.sql` | Behebt Produktions-Bug (Funktions-Overload-Mehrdeutigkeit) | MITTEL | KEINE |
| `assets/splash.png` | Splash-Screen-Bild | MITTEL | KEINE |

## NIEDRIG

| Datei / Ordner | Zweck | Wichtigkeit | Social-Relevanz |
|---|---|---|---|
| `components/SubmitQuestionTile.tsx` | Einstiegspunkt Fragenvorschlag (Entdecken-Kachel) | NIEDRIG | MITTEL |
| `components/SubmitQuestionPrompt.tsx` | Einstiegspunkt Fragenvorschlag (Ende-des-Tages-Einladung) | NIEDRIG | MITTEL |
| `supabase/functions/notify-admin-submission` | Push an Admins bei neuem Fragenvorschlag | NIEDRIG | MITTEL |
| `supabase/sql/submission_flexible_language.sql` | Flexible Spracheingabe bei Fragenvorschlägen | NIEDRIG | MITTEL |
| `supabase/sql/feed_fix.sql` | Korrektur an der Feed-Abfrage | NIEDRIG | MITTEL |
| `supabase/sql/profile_bio.sql` | Bio-Textfeld im Nutzerprofil | NIEDRIG | MITTEL |
| `app/(tabs)/play/starduell.tsx` | Star-Duell: Mock-Screen, aktuell nicht erreichbar (der einzige Einstieg, Heutes LiveBanner, war nie aktiv und wurde in Block 2B entfernt) | NIEDRIG | NIEDRIG |
| `components/ComboBadge.tsx` | Anzeige für Gewinn-Streak-Kombo | NIEDRIG | NIEDRIG |
| `lib/ranks.ts` | Level-zu-Rang-Titel-Mapping | NIEDRIG | NIEDRIG |
| `supabase/sql/admin_daily_question.sql` | VERALTET: Einzel-Tagesfrage-System, abgelöst durch daily_slots.sql | NIEDRIG | NIEDRIG |
| `supabase/sql/hardcoded_questions_seed.sql` | Ursprüngliche fest codierte Fragen-Seed-Daten | NIEDRIG | NIEDRIG |
| `supabase/sql/debate_questions_seed.sql` | Debatten-Fragen-Seed (politische/prominente Themen) | NIEDRIG | NIEDRIG |
| `supabase/sql/party_skip_question.sql` | Host kann eine Frage überspringen | NIEDRIG | NIEDRIG |
| `supabase/sql/room_force_end.sql` | Host kann einen Raum zwangsweise beenden | NIEDRIG | NIEDRIG |
| `supabase/sql/vote_requires_answer.sql` | Abstimmung erfordert eigene Antwort im Raum | NIEDRIG | NIEDRIG |
| `supabase/sql/guest_votes_fix.sql` | Fix: Gäste können korrekt abstimmen | NIEDRIG | NIEDRIG |
| `supabase/sql/guest_answers_fix.sql` | Fix: Gäste können korrekt antworten | NIEDRIG | NIEDRIG |
| `supabase/sql/couple_new_questions.sql` | Neue Paar-Modus-Frageninhalte | NIEDRIG | NIEDRIG |
| `supabase/sql/impostor_pairs_revision.sql` | Überarbeitung der 20 aktiven Fragenpaare | NIEDRIG | NIEDRIG |
| `supabase/sql/self_vote_guard.sql` | Verhindert Selbst-Abstimmung auf eigene Antworten | NIEDRIG | NIEDRIG |
| `supabase/sql/arena_categories.sql` | Kategorie-Filter für Zufallsfragen (Arenen) | NIEDRIG | NIEDRIG |
| `app/(tabs)/play/solo.tsx` | Solo-Modus: keine Backend-Anbindung (Fake-Daten), aus Navigation entfernt | NIEDRIG | KEINE |
| `app/(tabs)/play/fanstage.tsx` | Fanstage-Modus: keine Backend-Anbindung, unerreichbar (tote Route) | NIEDRIG | KEINE |
| `components/SectionHeaderLine.tsx` | Wiederverwendbarer Abschnitts-Header (Emoji + Gold-Label) | NIEDRIG | KEINE |
| `lib/sound.ts` | Einmalige Soundeffekte, No-Op auf Web | NIEDRIG | KEINE |
| `lib/haptics.ts` | Vibrationsfeedback-Wrapper (kein Web-Support) | NIEDRIG | KEINE |
| `lib/legal.ts` | Datenschutz-/AGB-URL-Konstanten | NIEDRIG | KEINE |
| `supabase/functions/generate-questions` | TOT/veraltet — referenziert nicht existierendes KI-Modell, wird nirgends aufgerufen | NIEDRIG | KEINE |
| `supabase/sql/admin_delete_own_answers.sql` | Admin löscht eigene Test-Antworten (XP/Stats zurückgesetzt) | NIEDRIG | KEINE |
| `supabase/sql/question_types_v2_fix.sql` | Korrektur-Patch zu v2-Seed-Inhalten | NIEDRIG | KEINE |
| `supabase/sql/question_review_flag.sql` | Admin-Markierung "geprüft" für Fragen | NIEDRIG | KEINE |
| `supabase/sql/question_attribution_fk_fix.sql` | FK-Fix: Attribution bei Kontolöschung nicht mehr blockierend | NIEDRIG | KEINE |
| `supabase/sql/questions_updated_at_and_display_number.sql` | updated_at-Trigger + laufende Anzeige-Nummer | NIEDRIG | KEINE |
| `supabase/sql/daily_stats_fix.sql` | Korrektur an Tages-Statistik-Berechnung | NIEDRIG | KEINE |
| `supabase/sql/room_participants_unique_fix.sql` | Unique-Constraint-Fix für Raumteilnehmer | NIEDRIG | KEINE |
| `supabase/sql/close_round_reentry_fix.sql` | Fix für erneutes/gleichzeitiges Runden-Schließen | NIEDRIG | KEINE |
| `supabase/sql/sudden_death.sql` | Stichentscheid bei Gleichstand (später entfernt) | NIEDRIG | KEINE |
| `supabase/sql/remove_sudden_death.sql` | Entfernt die Sudden-Death-Funktion wieder | NIEDRIG | KEINE |
| `supabase/sql/vote_count_fix.sql` | Korrektur an der Stimmenzählung | NIEDRIG | KEINE |
| `supabase/sql/vote_round_integrity_fix.sql` | Integritäts-Fix für Abstimmungsrunden | NIEDRIG | KEINE |
| `supabase/sql/couple_mode.sql` | VERALTET: ursprünglicher Herz-Tipp-Mechanismus (toter Code) | NIEDRIG | KEINE |
| `supabase/sql/impostor_pairs_fix2.sql` | Korrektur an den Fragenpaaren | NIEDRIG | KEINE |
| `supabase/sql/push_registration_log.sql` | Diagnose-Log für Push-Registrierungs-Fehlschläge | NIEDRIG | KEINE |
| `assets/companions/README.md` | Dokumentation zu den Begleiter-Assets | NIEDRIG | KEINE |
| `assets/sounds/levelup.mp3, reaction.wav, submit.mp3, tick.mp3, vote.mp3, win.mp3` | Soundeffekte für Spielaktionen | NIEDRIG | KEINE |
| `assets/sounds/README.md` | Dokumentation zu den Sound-Assets | NIEDRIG | KEINE |
