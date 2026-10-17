# M2-Kandidatenliste · Today-Slot 1

> **Redaktioneller Vorschlag, keine Freigabe.** Kein `today_status` wird gesetzt, kein SQL ausgeführt, keine Frage geändert oder importiert. Die Freigabe erfolgt ausschließlich durch menschliche Prüfung.

Stand: 2026-10-10 · Überarbeitung 2 (Feedback zu Slot 1 eingearbeitet) · Quelle: Repository-Seeds (kanonischer Bestand, 1.392 Fragen; davon 1114 nach Block-2A-Regeln Today-fähig). Die Live-Inventur liegt dieser Liste **nicht** als Datensatz zugrunde — siehe „ID-Zuordnung“.

## Slot-Rolle und Auswahl

- Slot 1 = **Aufwärmen / leichte Meinung** · Typen `hot_take`, `judgment`, `dilemma`, `persuade`, `prediction` (`ensure_daily_questions`, `daily_slot_groups.sql`).
- Nur Fragen, die nach Block 2A automatisch Today-fähig sind: aktiv, keine Couple-/Impostor-/Profil-/Community-/Debatten-Kategorie, keine Profil- oder Community-Fragen, nicht `adult`.
- **Redaktionelle Entscheidungen (Feedback 1):** (1) leichte, schnell verständliche, spontan beantwortbare Fragen zuerst; (2) Moralfragen nicht pauschal ausgeschlossen — leichte Alltagsdilemmata bleiben, schwere abstrakte oder emotional belastende Reflexionsfragen werden nicht priorisiert; (3) die Frage zur psychischen Gesundheit am Arbeitsplatz ist zurückgestellt; (4) markierte Übersetzungen bleiben offen, unmarkierte gelten nicht als geprüft.
- Reihenfolge: zuerst A, dann B; innerhalb nach **Slot-1-Profil** (leicht → mittel), dann Gesamtpunktzahl, dann Spontanität + sozialer Wert, dann Kürze. Hauptliste 80 Kandidaten, Reserve 25.

## Bewertungsrubrik (einheitlich, redaktionell — keine Nutzungsdaten)

Sieben Kriterien je 0–2 Punkte (max. 14): **Sp** spontan beantwortbar · **Pe** persönlicher Bezug · **So** sozialer Gesprächswert · **Kl** Klarheit · **In** Inklusivität · **Öf** Eignung für öffentliche Antwort · **Ei** Zeitlosigkeit/Eigenständigkeit.

- **A** = ≥ 12 Punkte **und** Sp = 2 **und** So = 2 (Produktziel: spontan, unterhaltsam, persönlich).
- **B** = ≥ 9 Punkte und Sp ≥ 1. **C** = darunter.
- **D** = K.-o.: fehlende Übersetzung, Unklarheit/Grammatikfehler, Politik/Staat/reale Personen, Tod/Trauer/Medizin, Bloßstellung Dritter/Intimes.
- Die Punkte sind regelgestützt vergeben und an einer vollständigen Lektüre des Bestands kalibriert. **A ist eine Untergrenze**; die menschliche Prüfung kann Noten in beide Richtungen korrigieren.

**Slot-1-Profil** (neu, nur für die Reihenfolge — ändert keine A–D-Note): **leicht** = leichtes Alltagsmuster, kurze konkrete Frage oder spielerische Prognose; **mittel** = Alltagsdilemma mit Grundsatzanteil, schnelles aber abstraktes Entweder-oder oder kurze Selbstreflexion; **schwer** = abstrakte Grundsatz-/Moralfrage ohne Alltagsbezug oder emotional belastende Reflexion (Verletzung, Verlassenwerden, Versagen, Beziehungsabbruch, Misstrauen). Zuordnung zuerst per offengelegter Wortregel, danach redaktionelle Korrekturen nach Lektüre aller A/B-Fragen (gekennzeichnet mit „redaktionell“).

## Übersicht Slot 1

| Bewertung im gesamten Slot-1-Pool | A | B | C | D | gesamt |
|---|---|---|---|---|---|
| Anzahl | 18 | 164 | 481 | 31 | 694 |

Die A–D-Zahlen sind gegenüber der ersten Fassung **unverändert**: Die Fragen wurden nicht neu bewertet, nur neu priorisiert.

| Teil | Anzahl | A | B | leicht | mittel | schwer |
|---|---|---|---|---|---|---|
| Hauptliste | 80 | 18 | 62 | 65 | 15 | 0 |
| Reserve | 25 | 0 | 25 | 0 | 25 | 0 |
| zurückgestellt | 1 | 0 | 1 | 0 | 0 | 1 |
| nicht priorisiert (schwer) | 68 | 0 | 68 | 0 | 0 | 68 |
| weitere B (mittel), nicht gelistet | 8 | 0 | 8 | 0 | 8 | 0 |

Herkunft der Hauptliste: question_types_content.sql 44, Batch · Tief & Psychologisch 9, Batch · Provokante Fragen 4, question_types_v2_content.sql 16, Batch · Dark Humor 4, Batch · AI / Zukunft 2, Batch · Moralische Fragen 1.

**Voraussichtliche Lücke zum Ziel 45 Freigaben** (Annahmen, keine Messung — die tatsächliche Quote ergibt erst die Prüfung; Kandidaten mit offenen Übersetzungs- oder Zuordnungsfällen zählen erst nach deren Klärung):

| Szenario | Annahme Freigabequote A / B | nur Hauptliste | Lücke | Haupt + Reserve | Lücke |
|---|---|---|---|---|---|
| vorsichtig | 70 % / 20 % | 25 | 20 | 30 | 15 |
| mittel | 80 % / 35 % | 36 | 9 | 45 | 0 |
| optimistisch | 90 % / 50 % | 47 | 0 | 60 | 0 |

Die Quoten wurden **nicht** angehoben, obwohl die Hauptliste jetzt leichtere B-Fragen enthält — dafür gibt es noch keine Prüfergebnisse. Die Anforderungen wurden nicht gesenkt: C-, D- und schwere B-Fragen bleiben außerhalb von Haupt- und Reserveliste. Eine verbleibende Lücke lässt sich nur über Umformulierungen (neue Fassung in allen drei Sprachen, erneute Prüfung) oder neue, geprüfte Fragen schließen — nicht über die nicht priorisierten Fragen.

## ID-Zuordnung zu Production

- **Feste Repo-ID** (Hauptliste 60, Reserve 18): `question_types_content.sql`, `question_types_v2_content.sql`, `personal_questions_expansion.sql` und `hardcoded_questions_seed.sql` legen die ID fest. Sie gilt **erst** als zugeordnet, wenn die Abfrage im Anhang den Status `OK` liefert.
- **Live-ID unbekannt** (Hauptliste 20, Reserve 7; aus `new_questions_batch.sql`, IDs per `gen_random_uuid()`): angegeben ist der Text-Fingerabdruck `md5(lower(btrim(regexp_replace(text_de, '\s+', ' ', 'g'))))` — derselbe Ausdruck wie in `question_content_audit_precheck.sql`. Es wurden **keine** IDs erfunden.
- **Regeln der Zuordnung** (Anhangsabfrage, read-only, nicht ausgeführt):
  - `OK` nur bei **genau einem** Live-Treffer des Fingerabdrucks, bei fester Repo-ID mit **identischer** ID, und wenn alle relevanten Live-Werte geprüft sind: `question_type` = Repo-Wert und in der Slot-Gruppe, Kategorie und Tier = Repo-Wert, aktiv, keine 2A-Ausschlüsse (Couple/Impostor/Profil/Community/Debatte, `profile_owner_id`, `submitted_by_user_id`, `adult`), EN und AR vorhanden und **textgleich** mit der hier geprüften Fassung (live geänderte Übersetzungen müssten neu geprüft werden).
  - `NOT FOUND` (kein Treffer — Text live geändert oder nicht importiert), `AMBIGUOUS` (mehrere Treffer), `ID DIFFERS` (Treffer hat eine andere ID als die Repo-ID) und `VALUES DIFFER` (Treffer eindeutig, aber Live-Werte abweichend) gelten als **ungeklärt** und dürfen **nicht** in eine spätere Freigabeliste übernommen werden.
  - Der aktuelle `today_status` wird nur angezeigt; er ändert die Zuordnung nicht.

## Übersetzungshinweise

Automatisch markiert: fehlendes EN/AR, lateinische Schrift im Arabischen, vom Zieldialekt (Golf-Arabisch laut Quelldateien) abweichende Formen, auffällige Längenunterschiede EN/DE, bekannte Bedeutungsverschiebungen; dazu manuelle Befunde aus der Lektüre aller gelisteten Kandidaten (Arabisch von einem Nicht-Muttersprachler gelesen). **Markierte Fälle bleiben offen**, bis die betreffende Fassung korrigiert und geprüft ist. **Keine** Übersetzung gilt als geprüft, nur weil sie nicht markiert ist.

| Nr. | Frage (DE) | offener Befund |
|---|---|---|
| H11 | Für immer jung aussehen oder für immer klug sein? | manuell: EN „wise“ / AR „حكيم“ = weise, DE „klug“ = intelligent (leichte Verschiebung) |
| H12 | Immer zu früh sein oder immer zu spät sein? | manuell: AR nennt die Optionen in umgekehrter Reihenfolge (zu spät / zu früh) |
| H20 | Welchen "guten Rat" hältst du eigentlich für schlecht? | manuell: AR verstärkt zu „وايد سيئة“ (sehr schlecht) |
| H24 | Was ist eine unpopuläre Meinung, die du trotzdem verteidigst? | AR levantinisch (Ziel: Golf-Arabisch) |
| H26 | Was ist für dich persönlicher: Geld verdienen oder Zeit zurückzugewinnen? | manuell: DE „persönlicher“ unklar; AR „أهم لك شخصيًا“ = wichtiger; EN/AR ergänzen „mehr“ Geld |
| H77 | Ist es moralisch okay, eine Regel nur deshalb zu brechen, weil niemand dich erwischen wird? | manuell: AR „قانون“ = Gesetz statt Regel |
| H80 | Würdest du lieber wenige Freunde haben, die dich wirklich kennen, oder viele, die dich mögen? | manuell: AR „يعرفونك من قلب“ ungewöhnliche Wendung — muttersprachlich prüfen |
| Z1 | Sollte ein Arbeitgeber wissen dürfen, warum du psychisch nicht mehr leistungsfähig bist? | manuell: Inhalt: psychische Gesundheit am Arbeitsplatz — sensibel (Nähe zum K.O.-Kriterium Medizin), redaktionell abwägen; AR abgeschwächt („مأثرة على شغلك“) |

## Hauptliste (80)

### H1. [A] Welche Regel im Alltag findest du sinnlos?

- **ID:** `51fc770d-a6f7-4238-949e-bc3d8ac4cfdb` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 2 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **14/14**
- **Begründung:** alle Kriterien voll erfüllt
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Which everyday rule do you think is pointless?
- **AR:** أي قاعدة يومية تشوفها بلا فايدة؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H2. [A] Welchen beliebten Trend findest du komplett überbewertet?

- **ID:** `0fe5ea45-c1e5-45e0-8278-c96d199793af` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 2 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **14/14**
- **Begründung:** alle Kriterien voll erfüllt
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Which popular trend do you think is completely overrated?
- **AR:** أي ترند مشهور تشوفه مبالغ فيه تمامًا؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H3. [A] Was findest du gut, das die meisten Leute hassen?

- **ID:** `043f792c-b424-4278-b888-7065ca1b83e8` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 2 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **14/14**
- **Begründung:** alle Kriterien voll erfüllt
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** What do you like that most people hate?
- **AR:** وش شي تحبه وأغلب الناس تكرهه؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H4. [A] Welches Verhalten nervt dich, obwohl fast alle es machen?

- **ID:** `03d94c08-0864-4c9b-8a45-1f317cba5df6` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 2 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **14/14**
- **Begründung:** alle Kriterien voll erfüllt
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** What behavior annoys you even though almost everyone does it?
- **AR:** وش تصرف يضايقك حتى لو أغلب الناس تسويه؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H5. [A] Welche Gewohnheit anderer Leute bringt dich richtig auf die Palme?

- **ID:** `6a312a82-83f6-4bba-a2e0-a43a166de767` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 2 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **14/14**
- **Begründung:** alle Kriterien voll erfüllt
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Which habit of other people really gets on your nerves?
- **AR:** أي عادة عند الناس توصلك للجنون؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H6. [A] Was ist überbewertet, obwohl es alle lieben?

- **ID:** `182d6c1c-11bd-4995-953f-676317459839` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** What's overrated even though everyone loves it?
- **AR:** وش شي مبالغ في تقييمه بس الكل يحبه؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H7. [A] Überzeuge mich, dass Katzen besser sind als Hunde

- **ID:** `e3fe2198-8c8a-495f-ba8b-1560c332c6ed` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that cats are better than dogs
- **AR:** أقنعني إن القطط أحسن من الكلاب
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H8. [A] Überzeuge mich, dass Tee besser ist als Kaffee

- **ID:** `71d9f15e-74b5-479e-b954-324329cc64fc` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that tea is better than coffee
- **AR:** أقنعني إن الشاي أحسن من القهوة
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H9. [A] Überzeuge mich, dass Winter besser ist als Sommer

- **ID:** `6594a6cb-69b1-4587-8297-da62624cc003` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that winter is better than summer
- **AR:** أقنعني إن الشتاء أحسن من الصيف
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H10. [A] Ein Leben ohne Musik oder ein Leben ohne Filme?

- **ID:** `4fd8fcbe-3090-4955-a79f-253ba51f1033` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** A life without music, or a life without movies?
- **AR:** حياة بدون موسيقى، ولا حياة بدون أفلام؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H11. [A] Für immer jung aussehen oder für immer klug sein?

- **ID:** `3d849b60-c10a-4473-8875-89dda4139837` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Look young forever, or be wise forever?
- **AR:** تظل شكلك صغير للأبد، ولا تكون حكيم للأبد؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: manuell: EN „wise“ / AR „حكيم“ = weise, DE „klug“ = intelligent (leichte Verschiebung)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H12. [A] Immer zu früh sein oder immer zu spät sein?

- **ID:** `d97eabce-bd76-4466-8d4b-4f01cff94d6e` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Always too early, or always too late?
- **AR:** دايم متأخر، ولا دايم متقدم بوقتك؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: manuell: AR nennt die Optionen in umgekehrter Reihenfolge (zu spät / zu früh)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H13. [A] Nie wieder reisen oder nie wieder gutes Essen genießen?

- **ID:** `94b7c83b-d31d-4ea4-addd-c6551247978d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Never travel again, or never enjoy good food again?
- **AR:** ما تسافر أبد، ولا ما تاكل أكل زين أبد؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H14. [A] Überzeuge mich, dass Kochen besser ist als Essen gehen

- **ID:** `13cd2d7b-ecf8-4ced-8b31-df70c89318fa` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that cooking is better than eating out
- **AR:** أقنعني إن تطبخ في البيت أحسن من تاكل برا
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H15. [A] Überzeuge mich, dass Zuhause bleiben besser ist als ausgehen

- **ID:** `b5d2ad12-8a3f-4d72-9cfe-131720806a1e` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that staying in is better than going out
- **AR:** أقنعني إن تقعد في البيت أحسن من تطلع برا
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H16. [A] Überzeuge mich, dass früh aufstehen besser ist als lange schlafen

- **ID:** `80581a1d-ef0e-4114-a4f3-83ec9cee203d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that waking up early is better than sleeping in
- **AR:** أقنعني إن تصحى بدري أحسن من تنام وايد
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H17. [A] Überzeuge mich, dass Pizza das beste Essen der Welt ist

- **ID:** `1a409001-4dd5-4121-9b2b-b094b724e959` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that pizza is the best food in the world
- **AR:** أقنعني إن البيتزا أحسن أكلة بالعالم
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H18. [A] Überzeuge mich, dass Urlaub am Meer besser ist als Urlaub in den Bergen

- **ID:** `33dc5c89-c269-42ef-843c-963b08b588a6` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** unpersönlich (kein „du“)
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that a beach vacation is better than a mountain vacation
- **AR:** أقنعني إن إجازة البحر أحسن من إجازة الجبال
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H19. [B] Welche deiner Meinungen bringt dir Ärger ein?

- **ID:** `02433426-392a-418c-b304-135b3ba4c3a7` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Which of your opinions gets you into trouble?
- **AR:** وش الرأي حقك اللي دايم يوريك مشاكل؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H20. [B] Welchen "guten Rat" hältst du eigentlich für schlecht?

- **ID:** `5a8f4c6b-1f6b-44ef-a6e0-7707856607d5` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Which piece of "good advice" do you actually think is bad?
- **AR:** أي "نصيحة زينة" تشوفها بصراحة نصيحة وايد سيئة؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: manuell: AR verstärkt zu „وايد سيئة“ (sehr schlecht)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H21. [B] Worüber streitest du dich am häufigsten mit Freunden?

- **ID:** `6fbf7492-1405-415e-822f-3043bcbc84ca` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** What do you argue about most often with friends?
- **AR:** على وش أكثر شي تختلف مع أصحابك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H22. [B] Bei welchem Thema widersprichst du fast immer allen anderen?

- **ID:** `7be306dc-b453-429d-b442-b9b6ed47bc36` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** What topic do you almost always disagree with everyone else on?
- **AR:** في أي موضوع دايم تخالف كل اللي حولك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H23. [B] Was aus deiner Kindheit wird bald komplett verschwunden sein?

- **ID:** `d35c6f74-6918-4ef6-bc38-abe221b9058a` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose (redaktionell)
- **EN:** What from your childhood will soon be completely gone?
- **AR:** وش من طفولتك بيختفي قريب تمامًا؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H24. [B] Was ist eine unpopuläre Meinung, die du trotzdem verteidigst?

- **ID:** `113b2731-c526-4d5a-bc17-981a0536e89d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** What's an unpopular opinion you still stand by?
- **AR:** وش رأي غير شائع بس لسا متمسك فيه؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: AR levantinisch (Ziel: Golf-Arabisch)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H25. [B] Was lässt dich jemanden schneller respektieren: Intelligenz oder Charakter?

- **ID:** Live-ID unbekannt — Fingerabdruck `82de128819516f3b5c3b87b1c81c0035` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** What makes you respect someone faster: intelligence or character?
- **AR:** شنو يخليك تحترم شخص أسرع: ذكاءه، أو أخلاقه؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H26. [B] Was ist für dich persönlicher: Geld verdienen oder Zeit zurückzugewinnen?

- **ID:** Live-ID unbekannt — Fingerabdruck `b77133616ee4b9495136e00ce11c6dc9` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** What's more personal to you: earning more money or getting more time back?
- **AR:** شنو أهم لك شخصيًا: تزيد فلوسك، أو تسترجع وقتك؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: manuell: DE „persönlicher“ unklar; AR „أهم لك شخصيًا“ = wichtiger; EN/AR ergänzen „mehr“ Geld
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H27. [B] Was würdest du lieber sein: sehr talentiert oder sehr diszipliniert?

- **ID:** Live-ID unbekannt — Fingerabdruck `be49be9b1a6e5aff0eaefb3135b9e083` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Would you rather be extremely talented or extremely disciplined?
- **AR:** تفضّل تكون موهوب جدًا، أو منضبط جدًا؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H28. [B] Alles über jeden wissen oder dass niemand etwas über dich weiß?

- **ID:** `0a7193ed-b660-4fa7-bc68-bd3ad7e3ae7d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Know everything about everyone, or have no one know anything about you?
- **AR:** تعرف كل شي عن الكل، ولا محد يعرف شي عنك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H29. [B] Würdest du lieber von allen gemocht oder von allen respektiert werden?

- **ID:** Live-ID unbekannt — Fingerabdruck `cefada70c56d2f5e587b68d7fb8262ff` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Provokante Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Would you rather be liked by everyone or respected by everyone?
- **AR:** تفضّل الكل يحبك، أو الكل يحترمك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H30. [B] Ist es okay, ein Geschenk weiterzuverschenken, wenn es dir absolut nicht gefällt?

- **ID:** `55ebcec3-ffe4-4edb-8a6a-babb1573167c` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `judgment` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — leichtes Alltagsdilemma (redaktionell)
- **EN:** Is it okay to regift a present if you absolutely don't like it?
- **AR:** عادي تعطي هدية ما عجبتك لشخص ثاني؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H31. [B] Welche Meinung hast du geändert, obwohl du sie früher stur verteidigt hast?

- **ID:** `7eb36fee-a303-4c82-808c-0561c86ad2fa` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Which opinion have you changed even though you used to defend it stubbornly?
- **AR:** أي رأي غيرته بعد ما كنت متمسك فيه بعناد؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H32. [B] Würdest du lieber arm und zufrieden oder reich und ständig gestresst sein?

- **ID:** Live-ID unbekannt — Fingerabdruck `4ef22412c46656d14e66415f48896130` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Dark Humor · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Would you rather be poor and content or rich and constantly stressed?
- **AR:** تفضّل تكون فقير ومرتاح، أو غني وتعيش تحت ضغط طول الوقت؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H33. [B] Würdest du lieber von vielen gemocht oder von wenigen tief verstanden werden?

- **ID:** Live-ID unbekannt — Fingerabdruck `5b0466b1d7dac3e0652967ef108e4e18` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Would you rather be liked by many people or deeply understood by a few?
- **AR:** تفضّل ناس وايد يحبونك، أو ناس قليلين يفهمونك من العمق؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H34. [B] Ist es in Ordnung, eine Verabredung kurzfristig abzusagen, wenn dir etwas Besseres einfällt?

- **ID:** `5bb354a9-71e5-441d-86ae-aab67dba93b4` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — leichtes Alltagsdilemma (redaktionell)
- **EN:** Is it okay to cancel plans last minute if something better comes up?
- **AR:** عادي تلغي خطة بآخر لحظة لو طلع لك شي أحسن؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H35. [B] Überzeuge mich, dass Bücher besser sind als Filme

- **ID:** `86924b48-5cf1-40c4-9d2b-44fafa8f9bc7` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 1 → **11/14**
- **Begründung:** unpersönlich (kein „du“); Fast-Duplikat oder großes Themencluster
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that books are better than movies
- **AR:** أقنعني إن الكتب أحسن من الأفلام
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H36. [B] Überzeuge mich, dass alte Filme besser sind als neue

- **ID:** `620e7d77-80ac-449f-80d4-926dd3603e1b` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 2 · Pe 0 · So 2 · Kl 2 · In 2 · Öf 2 · Ei 1 → **11/14**
- **Begründung:** unpersönlich (kein „du“); Fast-Duplikat oder großes Themencluster
- **Slot-1-Profil:** leicht — leichtes Alltagsmuster (Sp 2)
- **EN:** Convince me that old movies are better than new ones
- **AR:** أقنعني إن الأفلام القديمة أحسن من الجديدة
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H37. [B] Was willst du lieber vermeiden: peinlich zu wirken oder langweilig zu wirken?

- **ID:** Live-ID unbekannt — Fingerabdruck `d74a1e8576bf773b7b50fcd224c7dc6d` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 1 · Ei 2 → **11/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein; verlangt Geheimnis/Peinliches öffentlich
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** What would you rather avoid: looking embarrassing or looking boring?
- **AR:** شنو أكثر شي تبي تتجنبه: إنك تبين محرج، أو ممل؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H38. [B] Was wird 2050 als selbstverständlich gelten?

- **ID:** `8da28150-3807-4306-ac0e-86925982686b` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** What will be taken for granted by 2050?
- **AR:** وش بيصير شي عادي جدًا سنة 2050؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H39. [B] Wie werden Handys in 20 Jahren aussehen?

- **ID:** `b2f8488a-5ea7-4da8-984b-887f56895189` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** What will phones look like in 20 years?
- **AR:** شلون بتصير الجوالات بعد 20 سنة؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H40. [B] Berühmt aber ständig kritisiert oder unbekannt aber respektiert?

- **ID:** `e5455005-f6a0-44c6-b77d-8e6fedc679ad` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Famous but constantly criticized, or unknown but respected?
- **AR:** مشهور بس دايم منتقدينك، ولا مجهول بس محترم؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H41. [B] Deinen Job verlieren oder eine enge Freundschaft verlieren?

- **ID:** `f2196e83-df16-435f-913d-bbed0dd3b85a` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 0 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein; setzt Partner/Job/Kind/Ex o. Ä. voraus
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Lose your job, or lose a close friendship?
- **AR:** تخسر وظيفتك، ولا تخسر صداقة قريبة عليك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H42. [B] Jeden Streit gewinnen oder jeden Streit vermeiden können?

- **ID:** `8cb7baa1-8fde-45bc-8d7c-b691aa461afb` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Win every argument, or avoid every argument?
- **AR:** تكسب كل خلاف تدخل فيه، ولا تتجنب كل خلاف؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H43. [B] Überzeuge mich, dass Ehrlichkeit wichtiger ist als Freundlichkeit

- **ID:** `72ff9623-09a4-48cd-bdc5-75452b0dd34d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that honesty matters more than kindness
- **AR:** أقنعني إن الصراحة أهم من اللطافة
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H44. [B] Überzeuge mich, dass Erfolg wichtiger ist als Glück

- **ID:** `1c528270-2533-4811-87c4-e2e6cf16e3ac` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that success matters more than happiness
- **AR:** أقنعني إن النجاح أهم من السعادة
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H45. [B] Überzeuge mich, dass Perfektionismus mehr schadet als nützt

- **ID:** `a879cfb9-e1b6-45fe-8208-78c026bd7ae7` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that perfectionism does more harm than good
- **AR:** أقنعني إن الكمالية تضر أكثر مما تفيد
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H46. [B] Überzeuge mich, dass Sicherheit wichtiger ist als Freiheit

- **ID:** `b4416fa9-6e00-4b04-aaf6-06795ae9d22e` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that security matters more than freedom
- **AR:** أقنعني إن الأمان أهم من الحرية
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H47. [B] Überzeuge mich, dass Träume wichtiger sind als Pläne

- **ID:** `c8f24ec1-b045-48e0-acd4-004332e32f40` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that dreams matter more than plans
- **AR:** أقنعني إن الأحلام أهم من الخطط
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H48. [B] Welche Stadt wird in Zukunft am meisten wachsen?

- **ID:** `774b83e6-45fa-4562-9eeb-3c62128d0f9e` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose (redaktionell)
- **EN:** Which city will grow the most in the future?
- **AR:** أي مدينة بتكبر أكثر شي بالمستقبل؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H49. [B] Welches Hobby wird in Zukunft total angesagt sein?

- **ID:** `6ddc8a34-d212-4c66-855c-1583590eb59b` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose (redaktionell)
- **EN:** Which hobby will be totally trendy in the future?
- **AR:** أي هواية بتصير موضة كبيرة بالمستقبل؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H50. [B] Ein sicherer, langweiliger Job oder ein spannender, unsicherer Job?

- **ID:** `96371e5f-6c11-4a6f-b8f7-eb57ee9e58d4` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** A safe, boring job, or an exciting, unstable job?
- **AR:** وظيفة آمنة بس ملل، ولا وظيفة مثيرة بس غير مستقرة؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H51. [B] Nie wieder gelobt werden oder nie wieder kritisiert werden?

- **ID:** `4784a4df-93cb-4384-bfbf-b1268754ec3d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Never be praised again, or never be criticized again?
- **AR:** محد يمدحك بعد اليوم، ولا محد ينتقدك بعد اليوم؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H52. [B] Überzeuge mich, dass man Freunden nie Geld leihen sollte

- **ID:** `a4bcdc47-3c05-4788-aaab-16853ac24987` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — Alltagsstreitpunkt (redaktionell)
- **EN:** Convince me that you should never lend money to friends
- **AR:** أقنعني إنه ما لازم تسلف صاحبك فلوس أبد
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H53. [B] Überzeuge mich, dass Wettbewerb Menschen mehr voranbringt als Zusammenarbeit

- **ID:** `ad3c2533-fb7a-44bd-a0d3-2982adee6f6c` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that competition pushes people further than cooperation does
- **AR:** أقنعني إن المنافسة تطور الناس أكثر من التعاون
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H54. [B] Was wird in Zukunft völlig anders bewertet als heute?

- **ID:** `3786aafc-4ac8-489c-86a4-97da488ab163` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose (redaktionell)
- **EN:** What will be judged completely differently in the future than it is today?
- **AR:** وش بيتغير تقييمه تمامًا بالمستقبل عن اليوم؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H55. [B] Welche Gewohnheit von heute werden unsere Enkel komisch finden?

- **ID:** `6636cc2a-643c-4d0c-ad06-98cabdb1adb4` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** Which habit of ours today will our grandkids find weird?
- **AR:** أي عادة عندنا اليوم أحفادنا بيشوفونها غريبة؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H56. [B] Welcher Beruf wird in 10 Jahren nicht mehr existieren?

- **ID:** `a3759b6e-5517-4b16-8e72-f324d4b4805d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** Which job will no longer exist in 10 years?
- **AR:** أي مهنة بتختفي بعد 10 سنين؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H57. [B] Was ist in 20 Jahren normal, das heute verrückt klingt?

- **ID:** `a43d928b-f276-46a2-ab1e-896e6cc6dc17` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** What will be normal in 20 years that sounds crazy today?
- **AR:** وش بيصير طبيعي بعد 20 سنة بس اليوم يبان جنون؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H58. [B] Was wird in 10 Jahren aus sozialen Medien geworden sein?

- **ID:** `75400ee0-25f2-4794-a7ce-1ff44436faa9` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** What will social media have turned into in 10 years?
- **AR:** وش بيصير مصير السوشيال ميديا بعد 10 سنين؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H59. [B] Ein durchschnittliches Leben ohne Konflikte oder ein aufregendes Leben voller Streit?

- **ID:** `e9064080-9f47-4f49-8231-f4a379d6b71b` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** An average life with no conflict, or an exciting life full of arguments?
- **AR:** حياة عادية بدون مشاكل، ولا حياة مثيرة فيها خلافات كثيرة؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H60. [B] Überzeuge mich, dass Geld glücklicher macht, als die meisten Leute zugeben

- **ID:** `72d69a8f-a95a-4416-9111-fc09b6bc3930` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — provokante Alltagsthese (redaktionell)
- **EN:** Convince me that money makes you happier than most people admit
- **AR:** أقنعني إن الفلوس تسعدك أكثر مما يعترف فيه أغلب الناس
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H61. [B] Überzeuge mich, dass man aufhören sollte, sich für andere zu verbiegen

- **ID:** `1e36827a-bf86-4ba5-bf4c-b7fe300ec955` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that people should stop bending themselves out of shape for others
- **AR:** أقنعني إنه لازم توقف تغير نفسك عشان ترضي الناس
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H62. [B] Was wird die nächste große Erfindung sein, die unseren Alltag verändert?

- **ID:** `e1bccb24-d88d-4d0f-b997-b6a1bb12f6f2` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** What will be the next big invention that changes everyday life?
- **AR:** وش بيكون أكبر اختراع جاي يغير حياتنا اليومية؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H63. [B] Wie wird sich das Reisen in den nächsten 20 Jahren verändern?

- **ID:** `0c016073-5305-4eb8-9b48-f701ec399493` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `prediction` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — spielerische Alltagsprognose
- **EN:** How will travel change over the next 20 years?
- **AR:** شلون بيتغير السفر بالعشرين سنة الجاية؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H64. [B] Nie wieder etwas vergessen können oder jedes schlechte Erlebnis sofort vergessen können?

- **ID:** `c7672c1f-a423-4d53-b9c0-a8027fb9613c` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Never be able to forget anything again, or instantly forget every bad experience?
- **AR:** ما تقدر تنسى أي شي أبد، ولا تنسى أي موقف سيء على طول؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H65. [B] Überzeuge mich, dass ein ruhiges Leben besser ist als ein aufregendes Leben

- **ID:** `5b83e48f-69d3-47b4-b74d-c3f000ebfca6` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** leicht — kurz, konkret, ohne Belastungsmarker
- **EN:** Convince me that a quiet life is better than an exciting life
- **AR:** أقنعني إن الحياة الهادية أحسن من الحياة المثيرة
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H66. [B] Deine Vergangenheit komplett vergessen oder deine Zukunft schon jetzt genau kennen?

- **ID:** `90cdbd5f-17d8-4b03-82c3-0d11296a734f` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — klassisches Entweder-oder, aber grundsätzlich (redaktionell)
- **EN:** Completely forget your past, or know your exact future right now?
- **AR:** تنسى ماضيك بالكامل، ولا تعرف مستقبلك بالضبط من الحين؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H67. [B] Was fällt dir schwerer: Hilfe anzunehmen oder zuzugeben, dass du sie brauchst?

- **ID:** Live-ID unbekannt — Fingerabdruck `b73fff3fe3b108c9776420cfdb64e89c` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — kurz, aber Selbstreflexion statt Spontanreaktion (redaktionell)
- **EN:** What's harder for you: accepting help or admitting that you need it?
- **AR:** شنو أصعب عليك: تقبل المساعدة، أو تعترف إنك تحتاجها؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H68. [B] Was wäre schlimmer: Deine letzten 100 Suchanfragen oder deine letzten 100 Gedanken?

- **ID:** Live-ID unbekannt — Fingerabdruck `a8b726cb39340742cec1f44a2e615d66` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Dark Humor · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — humorvolles Gedankenspiel, Peinlichkeitsanteil (redaktionell)
- **EN:** What would be worse: your last 100 searches or your last 100 thoughts?
- **AR:** شنو أسوأ: آخر 100 بحث سويته، أو آخر 100 فكرة مرت في بالك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H69. [B] Würde das Wissen um deine Zukunft dein Leben besser oder schlechter machen?

- **ID:** Live-ID unbekannt — Fingerabdruck `c9bac12d63600060a61665cca95f4b0e` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · AI / Zukunft · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — kurz, aber Selbstreflexion statt Spontanreaktion (redaktionell)
- **EN:** Would knowing your future make your life better or worse?
- **AR:** معرفة مستقبلك بتخلي حياتك أحسن أو أسوأ؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H70. [B] Was fällt dir leichter: über deine Vergangenheit zu sprechen oder über deine Zukunft?

- **ID:** Live-ID unbekannt — Fingerabdruck `618a9c0f28c599f1dfa8aa166391400d` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** What's easier for you: talking about your past or talking about your future?
- **AR:** شنو أسهل عليك: الكلام عن ماضيك، أو عن مستقبلك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H71. [B] Würdest du einem Freund eine schmerzhafte Wahrheit sagen, auch wenn es ihn verletzt?

- **ID:** `f6cf3649-07d9-44f6-a289-ddfa56c35ac0` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `judgment` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsdilemma unter Freunden (redaktionell)
- **EN:** Would you tell a friend a painful truth, even if it hurts them?
- **AR:** بتقول لصديقك الحقيقة حتى لو بتجرحه؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H72. [B] Würdest du lieber ein langes, durchschnittliches Leben oder ein kurzes, unglaubliches Leben führen?

- **ID:** Live-ID unbekannt — Fingerabdruck `ff49c0e5efe0b746d01c217f46cb6b93` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Dark Humor · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Would you rather live a long, average life or a short, extraordinary one?
- **AR:** تفضّل تعيش حياة طويلة وعادية، أو قصيرة بس استثنائية؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H73. [B] Würdest du mit jemandem befreundet bleiben, wenn du sein Verhalten moralisch falsch findest?

- **ID:** Live-ID unbekannt — Fingerabdruck `f909d6820362a5a112105e0e03aa788a` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `judgment` / `general` / `standard` · **Quelle:** Batch · Provokante Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsdilemma in der Freundschaft (redaktionell)
- **EN:** Would you stay friends with someone whose behavior you find morally wrong?
- **AR:** بتظل رفيج شخص إذا تصرفاته بالنسبة لك غلط أخلاقيًا؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H74. [B] Ist es unfair, von einem Menschen zu erwarten, dass er sich für dich verändert?

- **ID:** Live-ID unbekannt — Fingerabdruck `0c881125ffc68dbc75df2c31487e0f2d` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** Batch · Provokante Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Is it unfair to expect someone to change for you?
- **AR:** ظلم تتوقع شخص يغير نفسه عشانك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H75. [B] Was fällt dir leichter: über etwas Witz zu machen oder ernst darüber zu sprechen?

- **ID:** Live-ID unbekannt — Fingerabdruck `48cacf169b8e88e579a10a82b8f38c56` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** What's easier for you: joking about something or talking about it seriously?
- **AR:** شنو أسهل عليك: تضحك على الشي، أو تتكلم عنه بجدية؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H76. [B] Würdest du lieber ewig jung bleiben oder normal altern und ein normales Leben führen?

- **ID:** Live-ID unbekannt — Fingerabdruck `2d882d04053f417077f4924fbed4b598` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · AI / Zukunft · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Would you rather stay young forever or age normally and live a normal life?
- **AR:** تفضّل تظل صغير للأبد، أو تكبر بشكل طبيعي وتعيش حياة عادية؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H77. [B] Ist es moralisch okay, eine Regel nur deshalb zu brechen, weil niemand dich erwischen wird?

- **ID:** Live-ID unbekannt — Fingerabdruck `cbf7c0b14f95a57be01bedeca1fd7943` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `judgment` / `general` / `standard` · **Quelle:** Batch · Moralische Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsdilemma (Regel), moralisch formuliert (redaktionell)
- **EN:** Is it morally okay to break a rule simply because you won't get caught?
- **AR:** عادي أخلاقيًا تكسر قانون بس لأنك متأكد إن محد بيكشفك؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: manuell: AR „قانون“ = Gesetz statt Regel
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H78. [B] Was ist schwieriger: „Nein“ zu sagen oder mit der Reaktion auf dein „Nein“ zu leben?

- **ID:** Live-ID unbekannt — Fingerabdruck `9219c01ef655c4e55612ef9aad9f0a84` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** What's harder: saying no or dealing with the reaction to your no?
- **AR:** شنو أصعب: تقول «لا»، أو تتحمل ردة فعل الناس بعد ما تقولها؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H79. [B] Welche Beziehung würdest du eher retten: die zu deinem Geld oder die zu einem Menschen?

- **ID:** Live-ID unbekannt — Fingerabdruck `3f74f011a6433edfbf7a96f97d148592` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Dark Humor · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Entweder-oder, leicht konstruiert (redaktionell)
- **EN:** Which relationship would you rather save: your relationship with money or with a person?
- **AR:** أي علاقة تفضّل تنقذ: علاقتك بالفلوس، أو علاقتك بإنسان؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### H80. [B] Würdest du lieber wenige Freunde haben, die dich wirklich kennen, oder viele, die dich mögen?

- **ID:** Live-ID unbekannt — Fingerabdruck `b726bcd7e198ec500abdee1317c6c074` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Provokante Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Would you rather have a few friends who truly know you or many who like you?
- **AR:** تفضّل ربع قليلين يعرفونك من قلب، أو ناس وايد يحبونك؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: manuell: AR „يعرفونك من قلب“ ungewöhnliche Wendung — muttersprachlich prüfen
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

## Reserve-Liste (25)

Aus den noch nicht gelisteten, Today-fähigen B-Fragen; leichte und zugängliche zuerst. Alle leichten B-Fragen stehen bereits in der Hauptliste, die Reserve besteht deshalb aus B-Fragen mit Profil „mittel“ (vor allem Alltagsdilemmata und schnelle Entweder-oder-Fragen). Schwere Fragen wurden nicht aufgenommen, um die Zahl zu erreichen.

### R1. [B] Würdest du "Nein" sagen, wenn ein Verwandter dich um Geld bittet, das du eigentlich entbehren könntest?

- **ID:** `2b0581fe-2de2-4fd3-b509-28bbc81a9769` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `judgment` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsdilemma, Familie/Geld (redaktionell)
- **EN:** Would you say no if a relative asked you for money you could actually afford to give?
- **AR:** لو قريب لك طلب منك فلوس وانت فعليًا تقدر تعطيه، بترفض؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R2. [B] Würdest du lieber nie wieder eine unangenehme Erinnerung haben oder nie wieder eine schöne Erinnerung verlieren?

- **ID:** Live-ID unbekannt — Fingerabdruck `217a52c27999b417aaa48fe7786fbe69` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Dark Humor · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Would you rather never have another painful memory or never lose another beautiful one?
- **AR:** تفضّل ما يكون عندك أي ذكرى مؤلمة، أو ما تنسى أي ذكرى حلوة؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R3. [B] Würdest du schweigen, wenn du weißt, dass ein Freund bei einer Prüfung betrügt?

- **ID:** `af5a1b28-8754-4738-8dfa-279c327c1e69` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `judgment` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 1 · Ei 2 → **11/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein; verlangt Geheimnis/Peinliches öffentlich
- **Slot-1-Profil:** mittel — Alltagsdilemma unter Freunden (redaktionell)
- **EN:** Would you stay silent if you knew a friend was cheating on an exam?
- **AR:** بتسكت لو تعرف إن صديقك يغش بامتحان؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R4. [B] Was ist wertvoller: Freiheit oder Stabilität?

- **ID:** Live-ID unbekannt — Fingerabdruck `9d68c9fea13e6de6cdcd20755b35122c` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — schnelles Entweder-oder, aber abstrakt (redaktionell)
- **EN:** What's more valuable: freedom or stability?
- **AR:** شنو أغلى بالنسبة لك: الحرية، أو الاستقرار؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R5. [B] Reich und einsam oder arm und geliebt?

- **ID:** `5346db45-cb32-4f53-a2ba-9411eef09ed5` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — klassisches Entweder-oder mit Gefühlsanteil (redaktionell)
- **EN:** Rich and lonely, or poor and loved?
- **AR:** غني ووحيد، ولا فقير ومحبوب؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R6. [B] Überzeuge mich, dass Karriere wichtiger ist als Familie

- **ID:** `b21af186-fffd-42b8-91be-91ece657349d` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsbezug, aber Verzicht auf nahe Menschen (redaktionell)
- **EN:** Convince me that career matters more than family
- **AR:** أقنعني إن الوظيفة أهم من العائلة
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R7. [B] Die Vergangenheit ändern können oder die Zukunft sehen können?

- **ID:** `7364f265-1ee3-4a8c-bfa9-acebac6cec32` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — klassisches Entweder-oder, aber grundsätzlich (redaktionell)
- **EN:** Be able to change the past, or see the future?
- **AR:** تقدر تغير الماضي، ولا تقدر تشوف المستقبل؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R8. [B] Was wäre gefährlicher: zu viel Vorsicht oder zu wenig?

- **ID:** Live-ID unbekannt — Fingerabdruck `1cb67fefe3763bb5d28098e037f17cac` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · AI / Zukunft · `is_new`
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — schnelles Entweder-oder, aber abstrakt (redaktionell)
- **EN:** What's more dangerous: too much caution or too little?
- **AR:** شنو أخطر: الحذر الزايد، أو الحذر القليل؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R9. [B] Ein Jahr ohne Handy oder ein Jahr ohne Freunde treffen?

- **ID:** `29d1b93e-516b-4ffc-9b2f-3979799eb2fe` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsbezug, aber Verzicht auf nahe Menschen (redaktionell)
- **EN:** A year without your phone, or a year without seeing friends?
- **AR:** سنة بدون جوالك، ولا سنة بدون تشوف أصحابك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R10. [B] Was ist wichtiger: ein interessantes Leben oder ein glückliches Leben?

- **ID:** Live-ID unbekannt — Fingerabdruck `27ca7eb8415587bea3b61d4498306526` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Provokante Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — kurz, aber Selbstreflexion statt Spontanreaktion (redaktionell)
- **EN:** What's more important: an interesting life or a happy life?
- **AR:** شنو أهم: حياة مثيرة، أو حياة سعيدة؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R11. [B] Für andere immer verfügbar sein oder komplett unabhängig, aber allein sein?

- **ID:** `163445c7-a5d7-479f-ae35-a7736a451363` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — kurz, aber Selbstreflexion statt Spontanreaktion (redaktionell)
- **EN:** Always be available for others, or be completely independent but alone?
- **AR:** تكون دايم موجود لأي أحد يحتاجك، ولا تكون مستقل تمامًا بس لحالك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R12. [B] Für immer die Wahrheit hören müssen oder nie wieder eine hören?

- **ID:** `7d4a70d7-f1c7-4cb9-8c1d-8805561a6c29` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — klassisches Entweder-oder, aber grundsätzlich (redaktionell)
- **EN:** Have to hear the truth forever, or never hear it again?
- **AR:** تسمع الحقيقة طول عمرك، ولا ما تسمعها أبد؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R13. [B] Nie wieder Familie sehen können oder nie wieder Freunde sehen können?

- **ID:** `df8718e3-0de0-4f6b-bb2e-6195540c6934` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsbezug, aber Verzicht auf nahe Menschen (redaktionell)
- **EN:** Never see your family again, or never see your friends again?
- **AR:** ما تشوف عائلتك أبد، ولا ما تشوف أصحابك أبد؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R14. [B] Überzeuge mich, dass man wichtige Entscheidungen immer allein treffen sollte, nicht gemeinsam

- **ID:** `05d9baf4-5bf1-4812-ac51-f8ddd99f40fa` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsthese, ohne Vorwissen vertretbar (redaktionell)
- **EN:** Convince me that important decisions should always be made alone, not together
- **AR:** أقنعني إنه لازم تاخذ القرارات المهمة لحالك، مو مع حد ثاني
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R15. [B] Was ist gefährlicher für eine Beziehung: fehlende Kommunikation oder zu viel Kommunikation?

- **ID:** Live-ID unbekannt — Fingerabdruck `c1faf03c06bc380285e315230ce60ac1` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** Batch · Tief & Psychologisch · `is_new`
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Beziehungsthema, ohne Partner beantwortbar (redaktionell)
- **EN:** What's more dangerous for a relationship: too little communication or too much?
- **AR:** شنو أخطر على العلاقة: قلة الكلام، أو كثرة الكلام؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R16. [B] Welche Jobs sollten niemals automatisiert werden, selbst wenn es technisch möglich wäre?

- **ID:** Live-ID unbekannt — Fingerabdruck `1a988151c429b8b670f6ae046cde2645` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** Batch · AI / Zukunft · `is_new`
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Grundsatzfrage mit Alltagsbezug (redaktionell)
- **EN:** Which jobs should never be automated, even if technically possible?
- **AR:** شنو الوظايف اللي المفروض ما نأتمتها أبد، حتى لو نقدر تقنيًا؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R17. [B] Anderen bei jeder Entscheidung helfen müssen oder nie wieder um Hilfe gebeten werden?

- **ID:** `e2d9b91f-7d5e-4771-9c85-0406557a7544` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Have to help others with every decision they make, or never be asked for help again?
- **AR:** تساعد الكل بكل قرار ياخذونه، ولا محد يطلب مساعدتك أبد؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R18. [B] Ein sicheres Zuhause ohne Abenteuer oder ein Leben voller Abenteuer ohne festen Ort?

- **ID:** `f89e43d8-e081-4ae4-b189-a67f13048cc6` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** A safe home with no adventure, or a life full of adventure with no fixed home?
- **AR:** بيت آمن بدون أي مغامرة، ولا حياة مليانة مغامرات بدون مكان ثابت؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R19. [B] Einen großen Fehler öffentlich zugeben müssen oder ihn für immer geheim halten können?

- **ID:** `8a631980-a5a9-459b-8835-a74f2cf840a0` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Have to admit a big mistake publicly, or be able to keep it secret forever?
- **AR:** تعترف بغلطة كبيرة قدام الكل، ولا تخليها سر للأبد؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R20. [B] Immer die Meinung der Gruppe vertreten müssen oder immer allein gegen alle stehen?

- **ID:** `8f6735fd-a056-4812-96a4-9eed11c0fe94` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Always have to go along with the group's opinion, or always stand alone against everyone?
- **AR:** دايم تمشي مع رأي الجماعة، ولا دايم تقف وحدك ضد الكل؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R21. [B] Überzeuge mich, dass es besser ist, Fehler öffentlich zuzugeben, als sie zu verstecken

- **ID:** `a5c660e3-44a6-4508-8da3-3abed0439f5f` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Convince me that admitting mistakes publicly is better than hiding them
- **AR:** أقنعني إن تعترف بغلطتك قدام الكل أحسن من تخفيها
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R22. [B] Wie viel Zeit sollte zwischen einer schlechten Tat und einer zweiten Chance liegen?

- **ID:** Live-ID unbekannt — Fingerabdruck `2404f0f4aeb44ea167f0d0c77bc8b8cb` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** Batch · Moralische Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** How much time should pass between a serious wrongdoing and a second chance?
- **AR:** شكثر لازم يمر وقت بين الغلطة الكبيرة والفرصة الثانية؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R23. [B] Alles über die Zukunft deiner Kinder wissen oder alles über deine eigene Zukunft wissen?

- **ID:** `8f537724-66d8-474d-a025-26e2dda75783` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 0 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein; setzt Partner/Job/Kind/Ex o. Ä. voraus
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Know everything about your kids' future, or know everything about your own future?
- **AR:** تعرف كل شي عن مستقبل عيالك، ولا تعرف كل شي عن مستقبلك انت؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R24. [B] Immer Recht haben, aber allein sein, oder oft falsch liegen, aber nie allein sein?

- **ID:** `62a9ea15-f4f3-40aa-a128-0f6d342136fb` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `dilemma` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — konkret, aber länger
- **EN:** Always be right but alone, or often be wrong but never alone?
- **AR:** دايم تكون على حق بس وحيد، ولا دايم تغلط بس ما تكون لحالك؟
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

### R25. [B] Überzeuge mich, dass eine schnelle Entschuldigung wichtiger ist als zu klären, wer schuld ist

- **ID:** `ac6000eb-4aa3-4089-9564-3752236789e7` (feste Repo-ID — gilt erst nach Zuordnungsabfrage mit Status OK)
- **Typ / Kategorie / Tier:** `persuade` / `general` / `standard` · **Quelle:** question_types_v2_content.sql
- **Punkte:** Sp 1 · Pe 0 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **10/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; unpersönlich (kein „du“); lädt zum Vergleichen ein
- **Slot-1-Profil:** mittel — Alltagsthese, ohne Vorwissen vertretbar (redaktionell)
- **EN:** Convince me that a quick apology matters more than figuring out who's at fault
- **AR:** أقنعني إن الاعتذار السريع أهم من تحديد مين الغلطان
- **Übersetzung:** keine Auffälligkeit erkannt — **nicht geprüft** (muttersprachliche Prüfung steht aus)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

## Zurückgestellt (1)

Grund: psychische Gesundheit am Arbeitsplatz — zurückgestellt bis zur redaktionellen Klärung (Entscheidung 3).

### Z1. [B] Sollte ein Arbeitgeber wissen dürfen, warum du psychisch nicht mehr leistungsfähig bist?

- **ID:** Live-ID unbekannt — Fingerabdruck `1f3e03f667d4ea41c04d62a1c7ffc0bd` (Zuordnung nur bei genau einem Treffer)
- **Typ / Kategorie / Tier:** `hot_take` / `general` / `standard` · **Quelle:** Batch · Provokante Fragen · `is_new`
- **Punkte:** Sp 1 · Pe 2 · So 1 · Kl 2 · In 2 · Öf 2 · Ei 2 → **12/14**
- **Begründung:** in kurzer Zeit beantwortbar, aber nicht sofort; lädt zum Vergleichen ein
- **Slot-1-Profil:** schwer — psychische Gesundheit — zurückgestellt (redaktionell)
- **EN:** Should an employer have the right to know why you're no longer mentally capable of performing?
- **AR:** من حق جهة العمل تعرف ليش حالتك النفسية مأثرة على شغلك؟
- **Übersetzung:** ⚠️ **offen** — bleibt gesperrt, bis die korrigierte Fassung geprüft ist: manuell: Inhalt: psychische Gesundheit am Arbeitsplatz — sensibel (Nähe zum K.O.-Kriterium Medizin), redaktionell abwägen; AR abgeschwächt („مأثرة على شغلك“)
- **Entscheidung:** ☐ freigeben ☐ ablehnen ☐ umformulieren · Notiz: 

## Nicht priorisiert: schwere B-Fragen (68)

Bleiben Today-fähig und B-bewertet, werden für Slot 1 aber nicht vorgeschlagen (Entscheidung 2). Kurzform ohne Übersetzungen; keine Zuordnung in der Anhangsabfrage.

| Note | Punkte | Profil-Begründung | Frage (DE) |
|---|---|---|---|
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Was ist für dich schwieriger: loslassen oder akzeptieren? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Was würdest du eher verlieren: Kontrolle oder Sicherheit? |
| B | 12 | emotional belastende Reflexion | Was würdest du eher verstecken: Eifersucht oder Verletztheit? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Was wäre dir schwerer: langsamer Fortschritt oder kein Applaus? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Wem gehört deine Aufmerksamkeit eigentlich: dir oder den Plattformen? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Ist Charakter das, was du tust, wenn niemand dich sieht? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Ist Nichthelfen moralisch falsch, wenn du selbst nichts davon hast? |
| B | 12 | emotional belastende Reflexion | Was bringt dich schneller dazu, dich zurückzuziehen: Enttäuschung oder Gleichgültigkeit? |
| B | 12 | emotional belastende Reflexion | Was bringt dich schneller zum Weinen: Traurigkeit, Erleichterung oder Dankbarkeit? |
| B | 12 | emotional belastende Reflexion | Was wäre für dich verletzender: abgelehnt oder vergessen zu werden? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Hat ein Partner Anspruch darauf, dass du in schweren Zeiten bleibst? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Hat ein Versprechen noch moralisches Gewicht, wenn es dir heute schadet? |
| B | 12 | emotional belastende Reflexion | Ist „was dich nicht umbringt, macht dich stärker“ vielleicht einfach falsch? |
| B | 12 | emotional belastende Reflexion | Was ist schlimmer für dich: zu viel Nähe oder zu wenig? |
| B | 12 | emotional belastende Reflexion | Was ist schlimmer: vor anderen zu versagen oder vor dir selbst? |
| B | 12 | emotional belastende Reflexion | Würdest du lieber ein glücklicher Durchschnittsmensch oder ein unglückliches Genie sein? |
| B | 12 | emotional belastende Reflexion | Ist es egoistisch, glücklich zu sein, während jemand, den du liebst, leidet? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Ist es moralisch falsch, einen Menschen zu bevorzugen, den du persönlich kennst? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Was glaubst du, ist wichtiger: gebraucht zu werden oder bewundert zu werden? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Was macht dich menschlich, wenn Technologie immer mehr von dir übernehmen kann? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Ist es manipulativ, Werbung so gut zu personalisieren, dass du kaum widerstehen kannst? |
| B | 12 | emotional belastende Reflexion | Was ist für dich intimer: jemandem deine Zukunft zu erzählen oder deine Vergangenheit? |
| B | 12 | emotional belastende Reflexion | Was versteckst du eher: deine Schwäche oder wie wichtig dir etwas wirklich ist? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Wenn du jede schlechte Eigenschaft aus dir entfernen könntest, solltest du es tun? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Wenn Technologie jede Überraschung aus deinem Leben entfernen könnte, solltest du das wollen? |
| B | 12 | Strafrecht/Anzeige gegen Nahestehende (redaktionell) | Würdest du einen engen Freund anzeigen, wenn du weißt, dass er Steuern hinterzieht? |
| B | 12 | Beziehungsabbruch, emotional belastend (redaktionell) | Ist es okay, eine langjährige Freundschaft zu beenden, wenn sie dir nur noch schadet? |
| B | 12 | emotional belastende Reflexion | Was macht dich schneller defensiv: Kritik an deinen Entscheidungen oder Kritik an deinem Charakter? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Was wäre wichtiger: eine echte Welt oder eine Welt, in der du glücklich bist? |
| B | 12 | emotional belastende Reflexion | Was würdest du eher verlieren: deine Unabhängigkeit oder die Nähe zu einem geliebten Menschen? |
| B | 12 | emotional belastende Reflexion | Was zählt mehr: dass jemand dich wirklich liebt oder dass du dich geliebt fühlst? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Wie viel Veränderung ist nötig, bevor du sagen würdest: „Das bin ich nicht mehr“? |
| B | 12 | Trennungsentscheidung, emotional belastend (redaktionell) | Würdest du eine langjährige Beziehung beenden, wenn du nur noch aus Gewohnheit dabei bist? |
| B | 12 | abstrakte Moralfrage, lang (redaktionell) | Ist Geheimhaltung gegenüber einem Freund moralisch falsch, wenn du weißt, dass er einen Fehler begeht? |
| B | 12 | emotional belastende Reflexion | Kann man jemanden lieben und trotzdem wünschen, dass er nie wieder Teil deines Lebens wird? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Sollte ein Unternehmen psychologische Tricks nutzen dürfen, um dich länger in einer App zu halten? |
| B | 12 | emotional belastende Reflexion | Was wäre schlimmer: Zu wissen, dass jemand dich nicht mag, oder nie zu wissen warum? |
| B | 12 | emotional belastende Reflexion | Was würdest du lieber wissen: warum jemand dich verlassen hat oder ob er es bereut? |
| B | 12 | emotional belastende Reflexion | Wenn dein 15-jähriges Ich dein heutiges Leben sehen würde: Würde es beeindruckt oder enttäuscht sein? |
| B | 12 | abstrakte Grundsatz-/Reflexionsfrage | Ist es moralisch okay, einem Fremden nicht zu helfen, weil du zuerst deine Familie schützen willst? |
| B | 12 | emotional belastende Reflexion | Was ist schwieriger: jemanden zu verlassen, den du liebst, oder jemanden zu verlassen, der dich liebt? |
| B | 11 | abstrakte Grundsatz-/Reflexionsfrage | Was ist dir wichtiger: Frieden oder Gerechtigkeit? |
| B | 11 | abstrakte Grundsatz-/Reflexionsfrage | Ist eine Lüge moralisch weniger schlimm, wenn sie nur dich selbst schützt? |
| B | 11 | abstrakte Grundsatz-/Reflexionsfrage | Ist es okay, ein Gespräch heimlich aufzunehmen, wenn du dich später rechtlich absichern willst? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wann verdient jemand keine Hilfe mehr? |
| B | 10 | emotional belastende Reflexion | Verändert persönliche Schuld den Wert von Hilfe? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wann darf man ein Gesetz moralisch brechen? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wie viel Mitgefühl darf moralisches Urteil verändern? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wären wir glücklicher, wenn wir weniger Möglichkeiten hätten? |
| B | 10 | emotional belastende Reflexion | Ab wann wird eine zweite Chance einfach eine dritte Enttäuschung? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Würde eine Welt mit extrem intelligenten Menschen automatisch besser werden? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wäre eine Welt ohne Alterung besser oder einfach voller neuer Probleme? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Was zählt moralisch mehr: die Absicht einer Handlung oder ihre Folgen? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Müssen Menschen wirklich „sie selbst“ sein, wenn sie dadurch weniger erfolgreich sind? |
| B | 10 | emotional belastende Reflexion | Überzeuge mich, dass man nach einer Trennung den Kontakt komplett abbrechen sollte |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wenn jemand durch Technologie zehnmal intelligenter werden könnte, sollte das erlaubt sein? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Verdient ein Mensch eine zweite Chance, wenn Millionen Menschen bereits gegen ihn sind? |
| B | 10 | emotional belastende Reflexion | Überzeuge mich, dass man immer die Wahrheit sagen sollte, egal wie sehr sie verletzt |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wenn eine Erfindung gefährlich, aber extrem nützlich ist – sollte man sie trotzdem entwickeln? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wenn zukünftige Generationen von unseren Entscheidungen abhängen, wie viel Freiheit sollten wir heute opfern? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wenn jemand freiwillig extrem viel arbeitet und dadurch reich wird, sollte die Gesellschaft das feiern? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wer trägt mehr Verantwortung: derjenige, der ein schädliches Produkt entwickelt, oder derjenige, der es kauft? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wie viel darf eine Generation der nächsten Generation hinterlassen, das sie selbst nicht gewählt hat? |
| B | 10 | abstrakte Grundsatz-/Reflexionsfrage | Wie viel Verantwortung trägt ein Mensch für Dinge, die er unter starkem Druck getan hat? |
| B | 9 | abstrakte Grundsatz-/Reflexionsfrage | Was wäre schlimmer: Eine Gesellschaft ohne Privatsphäre oder eine Gesellschaft ohne Geheimnisse? |
| B | 9 | emotional belastende Reflexion | Würde eine Welt ohne traumatische Erinnerungen besser funktionieren – oder weniger menschlich werden? |
| B | 9 | Misstrauen in der Beziehung, setzt Partner voraus (redaktionell) | Ist es okay, das Handy deines Partners zu checken, wenn du einen konkreten Verdacht hast? |
| B | 9 | abstrakte Grundsatz-/Reflexionsfrage | Wenn Technologie alles möglich macht, werden wir dann besser darin, Entscheidungen zu treffen – oder schlechter? |

Weitere 8 B-Fragen (Profil „mittel“) sind weder in Haupt- noch in Reserveliste: „Überzeuge mich, dass es besser ist, allein zu leben, als mit einem Partner zusammenzuziehen“, „Überzeuge mich, dass es besser ist, Risiken einzugehen, als auf Nummer sicher zu gehen“, „Überzeuge mich, dass es besser ist, unbeliebt, aber ehrlich zu sein, als beliebt, aber angepasst“, „Überzeuge mich, dass man Kindern lieber zu viel Freiheit geben sollte als zu viel Kontrolle“, „Viel beruflichen Erfolg, aber wenig Zeit für Liebe, oder viel Liebe, aber wenig beruflichen Erfolg?“, „Was wäre schwieriger: ein ruhiges Leben ohne Anerkennung oder ein beeindruckendes Leben mit ständigem Druck?“, „Würdest du einen eigenen Fehler bei der Arbeit verschweigen, wenn ihn sonst niemand bemerkt hätte?“, „Würdest du einen Kollegen melden, der ständig zu spät kommt und dadurch dir mehr Arbeit aufbürdet?“.

## Anhang · read-only Zuordnungsabfrage (nicht ausgeführt)

Ordnet Haupt-, Reserve- und zurückgestellte Kandidaten (`list` = H/R/Z, `nr` wie oben) den Live-Zeilen zu. Nur lesend, eine Anweisung, im Supabase SQL Editor ausführbar; tolerant gegenüber fehlenden Spalten (`to_jsonb`). Gleicher Inhalt als Datei: `m2_slot1_mapping_query.sql`. Sie ist **nicht** Teil einer Migration.

```sql
-- M2 · Slot 1 · read-only Zuordnung der Kandidaten zu Production. Eine Anweisung, ändert nichts.
-- mapping: OK | NOT FOUND | AMBIGUOUS | ID DIFFERS | VALUES DIFFER (nur OK ist zugeordnet)
with cand(list, nr, repo_id, fp, exp_type, exp_category, exp_tier, fp_en, fp_ar) as (
  values
    ('H', 1, '51fc770d-a6f7-4238-949e-bc3d8ac4cfdb'::uuid, '3daefdf9b8c419b228005c2f28986b6d', 'hot_take', 'general', 'standard', '72ce6a354ae9f135bfe7f9607f66f5eb', '0da69952c90f4e9014849fdbfcdd892c'),
    ('H', 2, '0fe5ea45-c1e5-45e0-8278-c96d199793af'::uuid, '23ff2b7832a8760363fc534dd50cbc08', 'hot_take', 'general', 'standard', '0c4472fc9e474825856633cfce7e6c64', '88eacc07e57935b993c7287f655bf9c3'),
    ('H', 3, '043f792c-b424-4278-b888-7065ca1b83e8'::uuid, 'b5a14adca920d8e8f940a79193effc0b', 'hot_take', 'general', 'standard', 'a3e2f49b6d1e379e7308c16f33c15a37', '6a14fe4329a9da8d56c6a795861ff3a7'),
    ('H', 4, '03d94c08-0864-4c9b-8a45-1f317cba5df6'::uuid, '1afddd1df7807efcf591073605afc66c', 'hot_take', 'general', 'standard', 'a359d4bf3201decabb13055d5ab71fcb', '3045b4c67def9d0887648c1b60616a5f'),
    ('H', 5, '6a312a82-83f6-4bba-a2e0-a43a166de767'::uuid, '1413a69086bdd55876291b56d72c0d9e', 'hot_take', 'general', 'standard', '62d1277cd032a8a7afcdd5b850ecfbb1', '3ba5935a3cbdfa851fea52aaaca80587'),
    ('H', 6, '182d6c1c-11bd-4995-953f-676317459839'::uuid, '658a73f71bb86f322d993edbf9368129', 'hot_take', 'general', 'standard', '579923329bbb2201aa7417f39cd7706f', '4e00cbfbacbf984e45db400891b61404'),
    ('H', 7, 'e3fe2198-8c8a-495f-ba8b-1560c332c6ed'::uuid, 'aa58620f7e5c903b3f9d72b725154409', 'persuade', 'general', 'standard', '49ca390d493ef5f7c5411dd406a1296b', '1ddfdd120c24a6733c2ec1acef07ce78'),
    ('H', 8, '71d9f15e-74b5-479e-b954-324329cc64fc'::uuid, 'b0faf3515bc58b6c02564c5f32b0b5a2', 'persuade', 'general', 'standard', 'cef0f046ed7a06f62e7659f58225b3c5', '443425d0ef55c8b46196025340d2b2c3'),
    ('H', 9, '6594a6cb-69b1-4587-8297-da62624cc003'::uuid, '515728da51827a52a2b251411f9d6f06', 'persuade', 'general', 'standard', '8f194d6a7b2a8b0e4e159434252bb94d', 'd64ee1479d5d29b322d1c24de0a75470'),
    ('H', 10, '4fd8fcbe-3090-4955-a79f-253ba51f1033'::uuid, '4104a7b46f7d2a3bb29c1e964e4e6520', 'dilemma', 'general', 'standard', '0ae92771bcbad752d7ebacc03728e072', '471c7eb87da3cf2928ef80c6e09f32bd'),
    ('H', 11, '3d849b60-c10a-4473-8875-89dda4139837'::uuid, '6e9b288f329c2d11947165100c09f750', 'dilemma', 'general', 'standard', '9fc061793d53e082f8b6e5a7b2c6d3b2', '1c0b3677b09d56c41c190bd5e9570cba'),
    ('H', 12, 'd97eabce-bd76-4466-8d4b-4f01cff94d6e'::uuid, 'f71371dee0d60ddcbd842ae8d2d6cb1d', 'dilemma', 'general', 'standard', '2fee85fab7869e1da416115721a99069', 'f5e3aba9f9d4c3e3c7ad7d3d2153e7c1'),
    ('H', 13, '94b7c83b-d31d-4ea4-addd-c6551247978d'::uuid, '3200e895027109eb390ab5e1933eac56', 'dilemma', 'general', 'standard', '68987facddc620e56ca4fa3592fa9853', '38a887e93a347fbd6d7240324de1280b'),
    ('H', 14, '13cd2d7b-ecf8-4ced-8b31-df70c89318fa'::uuid, 'e5775493d90c398c252ef25616ea1b00', 'persuade', 'general', 'standard', '9d626226bae668fe3e8f6449466517e2', '5f32215f735efcee2d6443b0efdbd6a6'),
    ('H', 15, 'b5d2ad12-8a3f-4d72-9cfe-131720806a1e'::uuid, '8ad6bb594c2c7a7aa851cf65e4aa53a0', 'persuade', 'general', 'standard', '84ef46bf376f0b6f5f37d96b1452ff27', 'c6367d5893d8959a943622620e2de922'),
    ('H', 16, '80581a1d-ef0e-4114-a4f3-83ec9cee203d'::uuid, '8a1887b9a047a93f55f80508430fc459', 'persuade', 'general', 'standard', '4670bdeb7593bfc1560daee49fc7b30b', '1518605b49edc03cdff4c5d27a70b5e8'),
    ('H', 17, '1a409001-4dd5-4121-9b2b-b094b724e959'::uuid, 'a29bbe2eca1a3b6c1e882409c7998ab1', 'persuade', 'general', 'standard', '31be6fee48f0950368b44f591051bb8b', '10a6e7df639f6150718220161bef5ac0'),
    ('H', 18, '33dc5c89-c269-42ef-843c-963b08b588a6'::uuid, '26ca409e50d8391e79452368b8e6b07a', 'persuade', 'general', 'standard', '53e67f6fa88915ef76f8112823f2167d', '7591e78150eb7840baf7be4cffdb53cd'),
    ('H', 19, '02433426-392a-418c-b304-135b3ba4c3a7'::uuid, 'e68d769ea2b827ba51a6e9ef487068ad', 'hot_take', 'general', 'standard', 'f3a214367bb3d6c35834c3a63e38793e', '320a35290029ee0b8bf9cb6f93bdfe1d'),
    ('H', 20, '5a8f4c6b-1f6b-44ef-a6e0-7707856607d5'::uuid, '137f6df4d639f079f0ad6f4c07ac046e', 'hot_take', 'general', 'standard', '82f1e09f5924401291b037e729caf203', '657ced02adef3182e4ea7117d3cc0397'),
    ('H', 21, '6fbf7492-1405-415e-822f-3043bcbc84ca'::uuid, 'a0fcb067a64c825da0409bd41beb2d8a', 'hot_take', 'general', 'standard', 'e1085f7fa082a06652efb113babed79f', '8bed1ce55c3d0cc1a249131b9f0eb606'),
    ('H', 22, '7be306dc-b453-429d-b442-b9b6ed47bc36'::uuid, '6ec01415e8a84c3763d9e3d87af9827a', 'hot_take', 'general', 'standard', '7465888aaee95fd3d35052c468373984', '67d3d5433d93608747893c9cf3587dfe'),
    ('H', 23, 'd35c6f74-6918-4ef6-bc38-abe221b9058a'::uuid, 'a190bf6e00fe592c48cd25c06c94097a', 'prediction', 'general', 'standard', '1523c7278b9437522cebf98ec79268ef', '40d010bd757f2e615d3601b5de5edfa3'),
    ('H', 24, '113b2731-c526-4d5a-bc17-981a0536e89d'::uuid, '803d85d721927cd5bd31da8243b197a9', 'hot_take', 'general', 'standard', '2859441fd1fce3985fea7a3c7e2a1e03', '408fc734a2bbea111a9dcffedb4608f6'),
    ('H', 25, null::uuid, '82de128819516f3b5c3b87b1c81c0035', 'dilemma', 'general', 'standard', '8e2bf96f0e6e506aea216259cce9b711', '5bf6df36eeb90fdfa7a8c0e2d2b31717'),
    ('H', 26, null::uuid, 'b77133616ee4b9495136e00ce11c6dc9', 'dilemma', 'general', 'standard', '082c9c7b7c2c25157a61e42d6cb9c935', '49f4e19c0afb8e4f1bcabac943ffee7f'),
    ('H', 27, null::uuid, 'be49be9b1a6e5aff0eaefb3135b9e083', 'dilemma', 'general', 'standard', '62eed5e95f1b2664af8b60710a43d03b', '9d71b31d55dc4cf823e0daddb7828cf3'),
    ('H', 28, '0a7193ed-b660-4fa7-bc68-bd3ad7e3ae7d'::uuid, '4a47657c0d88c2abcae764b3a5e0833b', 'dilemma', 'general', 'standard', 'acb32f48bb9c00ef061a73b574c1bb30', 'f17c2a69d6059bff9999dbc154f65f16'),
    ('H', 29, null::uuid, 'cefada70c56d2f5e587b68d7fb8262ff', 'dilemma', 'general', 'standard', '1880f8990b4e8cf61f962193c544ddcf', 'c4a98c88f7ab483850aeef9a2ecc76eb'),
    ('H', 30, '55ebcec3-ffe4-4edb-8a6a-babb1573167c'::uuid, '18a37881e7d10e660749a97e6bf31a9c', 'judgment', 'general', 'standard', 'a088dbc3597a7ed736f848eb3d95dcc1', '1eae871941475c813769fb28099c6ada'),
    ('H', 31, '7eb36fee-a303-4c82-808c-0561c86ad2fa'::uuid, '181e1dfc1606aabf5b577c3d1885efaf', 'hot_take', 'general', 'standard', '02de02a0a0181818af0d06a8ec00ccbb', '7693ec0618fc2151288c7a94452bafb1'),
    ('H', 32, null::uuid, '4ef22412c46656d14e66415f48896130', 'dilemma', 'general', 'standard', 'bcf99e6d125db6f4690de1ca3a226609', '18860463f216a8ecfd51aeacbfc3594f'),
    ('H', 33, null::uuid, '5b0466b1d7dac3e0652967ef108e4e18', 'dilemma', 'general', 'standard', '9de9bfb4cdd7e852e8a8db7b656fb369', '07804f36c5e8ec78f9690d6f424613f5'),
    ('H', 34, '5bb354a9-71e5-441d-86ae-aab67dba93b4'::uuid, 'cde33468255bc06fc619a26f0482d2d0', 'hot_take', 'general', 'standard', '3280b07c954c052022c911bbcab815f1', '7493b14c9bbde8e2685e14b1fb9f9c4a'),
    ('H', 35, '86924b48-5cf1-40c4-9d2b-44fafa8f9bc7'::uuid, '4d585a8edb4e7ccfe60172b3a3dde508', 'persuade', 'general', 'standard', '9fa0717734ce1193225da9ac91fd350d', '24a518a7bb57cfdfe849df364648ef72'),
    ('H', 36, '620e7d77-80ac-449f-80d4-926dd3603e1b'::uuid, 'b8e12db12a5f7733b2836530392652aa', 'persuade', 'general', 'standard', '4232d6a5a94dec4316f82ef255e3fe58', 'ad7570bbf2faaccf90cf3ca49ea23c7f'),
    ('H', 37, null::uuid, 'd74a1e8576bf773b7b50fcd224c7dc6d', 'dilemma', 'general', 'standard', '0f161ac8797c5e73b194884e7d103617', '2a289393602c5c405b699101aa2613f2'),
    ('H', 38, '8da28150-3807-4306-ac0e-86925982686b'::uuid, 'fee734e546bd5105115eccb3be60b7c3', 'prediction', 'general', 'standard', '87c8b4463b7f820b78d4b99dc14a4003', '83ab7dcb9a170435cfa9cfd48056b121'),
    ('H', 39, 'b2f8488a-5ea7-4da8-984b-887f56895189'::uuid, '9913483d5c27ae763e005878608f1757', 'prediction', 'general', 'standard', 'a8b366355148e9c13805b997e50d33f1', '995f1f7602c73be69a86d5eecff75c4e'),
    ('H', 40, 'e5455005-f6a0-44c6-b77d-8e6fedc679ad'::uuid, 'fb05af5d443aaa9721cf5eb03c1f98ec', 'dilemma', 'general', 'standard', 'a48713f636e520b884c0265d40db5825', '938b0e8c73cef19e5943072c53ec858c'),
    ('H', 41, 'f2196e83-df16-435f-913d-bbed0dd3b85a'::uuid, '7527e7c989df95c6e9e0c5b1aa820d58', 'dilemma', 'general', 'standard', '6e510196fb6e12ef43b4e6cf66816b59', 'ff37abe38f940a9e21da6988e7408278'),
    ('H', 42, '8cb7baa1-8fde-45bc-8d7c-b691aa461afb'::uuid, '4b23bee2837f0f2da533858bd637164f', 'dilemma', 'general', 'standard', 'a29d0ed2cf3e4dae414b923826342142', '862c56fc25bdda0670b009d8a3e14848'),
    ('H', 43, '72ff9623-09a4-48cd-bdc5-75452b0dd34d'::uuid, '3fa9fe3416b9543b372b29314f4e77f6', 'persuade', 'general', 'standard', '32d8d5a71d66991908308a9d51135825', 'f38b66a78393d639a410dc34d22407b8'),
    ('H', 44, '1c528270-2533-4811-87c4-e2e6cf16e3ac'::uuid, '5acef5d81c0ea5529df760797025010f', 'persuade', 'general', 'standard', '6ec91e1da5e11f52c2da7c99d528a952', '77dcbd63404c56f7846f8c841647a508'),
    ('H', 45, 'a879cfb9-e1b6-45fe-8208-78c026bd7ae7'::uuid, '492c0fecd8c1c8f282148481a76a60de', 'persuade', 'general', 'standard', '78de7c1dad38afd280907035fa0d2f63', '242759d5f23850800bb2e707b1e41d43'),
    ('H', 46, 'b4416fa9-6e00-4b04-aaf6-06795ae9d22e'::uuid, '52c72597ea57a98f5b1e476c55c4552b', 'persuade', 'general', 'standard', 'd1e6674014176094307195eb5b43f0fe', '461474f601636477fe769adcc6e85d8d'),
    ('H', 47, 'c8f24ec1-b045-48e0-acd4-004332e32f40'::uuid, 'ae779b7eb8e439ed28fb1f65b6586f3e', 'persuade', 'general', 'standard', '0f1d46d4122e99004abd72b96a136254', '25b454e911599a67c233104f40265c80'),
    ('H', 48, '774b83e6-45fa-4562-9eeb-3c62128d0f9e'::uuid, '89095ddaf7c6fde288b3795424da92be', 'prediction', 'general', 'standard', '117c9d2a9ae8b37b409edf7ec44b27d1', 'b737d59fd8e6e96a73c73943852c6f10'),
    ('H', 49, '6ddc8a34-d212-4c66-855c-1583590eb59b'::uuid, 'bbb2cada9b955b5ebd0b9f407426d43a', 'prediction', 'general', 'standard', '186b81e3c2a07172a32f00b7a506099d', '74a0356354f28a4cd808e0a8a382c4d2'),
    ('H', 50, '96371e5f-6c11-4a6f-b8f7-eb57ee9e58d4'::uuid, '27a94b645c9b430e7ec6953853908858', 'dilemma', 'general', 'standard', 'f95a4678dc153905d1a076370bd4ab37', 'f03605ac7fa31d38d89fd105bdaac46b'),
    ('H', 51, '4784a4df-93cb-4384-bfbf-b1268754ec3d'::uuid, '435412c2f45fa281437b2689530f5f8b', 'dilemma', 'general', 'standard', '1433e3fc75bda45ad95835df1823e245', 'e3c7c4ac14f300fe1e7f290368ac34cb'),
    ('H', 52, 'a4bcdc47-3c05-4788-aaab-16853ac24987'::uuid, '45232d84ecb24b76858c0769d9973f3d', 'persuade', 'general', 'standard', 'd0b198347abc6895313d00d8f4000166', '5ad1dc965375192da935798eaf3c85e4'),
    ('H', 53, 'ad3c2533-fb7a-44bd-a0d3-2982adee6f6c'::uuid, 'bcf77e3c5139c12db529501a0aa4ae96', 'persuade', 'general', 'standard', 'cd7a040b57c145baf837f21de59f8911', 'eb259eaa2ab4b98af7bcbc1281d1bf2b'),
    ('H', 54, '3786aafc-4ac8-489c-86a4-97da488ab163'::uuid, 'cbf9bcc65b17e722242fc71ca442005e', 'prediction', 'general', 'standard', '1e839931d3294ce521d24a227c4ce220', '57f3eff97318f8ea8a94d41b646d6a59'),
    ('H', 55, '6636cc2a-643c-4d0c-ad06-98cabdb1adb4'::uuid, '564b382168c114c6e1a381031986c1dd', 'prediction', 'general', 'standard', '4cb81a21987e452844e43e0123de53e8', 'bfb0f47289f130f25a8ef61406353126'),
    ('H', 56, 'a3759b6e-5517-4b16-8e72-f324d4b4805d'::uuid, '8c11c0164f0abaeb9422cbb399f2f78f', 'prediction', 'general', 'standard', '209da6be85340b12de793429a1448a0d', 'ba47728c17d8ca93d5e7e05db2abda2e'),
    ('H', 57, 'a43d928b-f276-46a2-ab1e-896e6cc6dc17'::uuid, 'a743bfd8f64d862d7a76fd259dc405c3', 'prediction', 'general', 'standard', '095902789fd506aa5ee5cbab722bfc57', '540979be646544009b54354ae4fcf245'),
    ('H', 58, '75400ee0-25f2-4794-a7ce-1ff44436faa9'::uuid, 'fdd83e9d8beec2aadd6d774b1099a57e', 'prediction', 'general', 'standard', 'a1f4ef65d3b1cb52f6eef159f9209966', 'e33c04192b535d3edb93a85a79f6d371'),
    ('H', 59, 'e9064080-9f47-4f49-8231-f4a379d6b71b'::uuid, '717762fd059178bddb0b031811fc8eb6', 'dilemma', 'general', 'standard', 'f1396c7ba6c606b40693f83fac61b1e0', '748fa98a7f565156b7b3ae60f809838c'),
    ('H', 60, '72d69a8f-a95a-4416-9111-fc09b6bc3930'::uuid, '66ba8fa4bc45224afb7410237233e17c', 'persuade', 'general', 'standard', 'ea6a5c54e984a66af8d69e61618c7969', '31e1d6cb61faa21a7f61252e2671e153'),
    ('H', 61, '1e36827a-bf86-4ba5-bf4c-b7fe300ec955'::uuid, '75749ddc8106fd44b53e1510ce984c82', 'persuade', 'general', 'standard', 'b35b6b771306d95855676f5cca771f36', '17d49e668f6a670b03b52947586448f4'),
    ('H', 62, 'e1bccb24-d88d-4d0f-b997-b6a1bb12f6f2'::uuid, 'd9ddb223643e7cc995b91d5b0a80067e', 'prediction', 'general', 'standard', '240cb68165dc16fa399c91bbba04c528', '4f6fb5e23675deac03557ed9df46df92'),
    ('H', 63, '0c016073-5305-4eb8-9b48-f701ec399493'::uuid, 'ca0119154beb45f91567c0580c51b8de', 'prediction', 'general', 'standard', 'efeb54aa4154448d1b90c3bad8bcb9d5', 'bb4b3c47ba410bc5cd3a44dd81bd2176'),
    ('H', 64, 'c7672c1f-a423-4d53-b9c0-a8027fb9613c'::uuid, 'f40d8d570955ffd2ce112c6657abba70', 'dilemma', 'general', 'standard', '93222dd9e59080b2b345abdb6132bfc1', '3a68cdbcc5b1126b01b494cacf4dc26b'),
    ('H', 65, '5b83e48f-69d3-47b4-b74d-c3f000ebfca6'::uuid, 'c9162bc0550958893f3033558159ded9', 'persuade', 'general', 'standard', '0d8c17ffaeca1b7f72a31f1bfd6e30b1', 'ea6446217ec39419b443ce38130c1641'),
    ('H', 66, '90cdbd5f-17d8-4b03-82c3-0d11296a734f'::uuid, 'cc25a1edda941e1de8c229b0e9e34e00', 'dilemma', 'general', 'standard', '92bec8bb07b49639a2028526fdc3dc7e', '20e1d8a119a5659c26daa757e63e9974'),
    ('H', 67, null::uuid, 'b73fff3fe3b108c9776420cfdb64e89c', 'dilemma', 'general', 'standard', '2190adadbb2ac47861f8db423b9e6db4', '384a2584491a25544d16fd9948505639'),
    ('H', 68, null::uuid, 'a8b726cb39340742cec1f44a2e615d66', 'dilemma', 'general', 'standard', 'ee467a00b77e9e5a705dede2fb642065', 'b8b2614adc00c27bcb20d8668876f820'),
    ('H', 69, null::uuid, 'c9bac12d63600060a61665cca95f4b0e', 'dilemma', 'general', 'standard', '4c849cfa7dbd1ad16f3504372a47df5e', 'e91b51658e5c2a16a247783beab43fea'),
    ('H', 70, null::uuid, '618a9c0f28c599f1dfa8aa166391400d', 'dilemma', 'general', 'standard', '07452612143b6633dc6de6aadcf60dc7', '4aa6f2516a8518bca8644f1574b298f9'),
    ('H', 71, 'f6cf3649-07d9-44f6-a289-ddfa56c35ac0'::uuid, 'c08620d279dd61bff964310e3f6b1f7a', 'judgment', 'general', 'standard', 'd1647bfa32c7f97ba1033ec593687479', '683ffbf8afcc598d03337ab595f7ca3f'),
    ('H', 72, null::uuid, 'ff49c0e5efe0b746d01c217f46cb6b93', 'dilemma', 'general', 'standard', '7fd2384abbf6d5cfbf9c9d7ea2bc9b61', '136717c79ab1ace48f8b67f58c917d3c'),
    ('H', 73, null::uuid, 'f909d6820362a5a112105e0e03aa788a', 'judgment', 'general', 'standard', 'efb2317b9e42117f93747a7bb9751e66', '08b9770e000fc54f458df7f3e31a4087'),
    ('H', 74, null::uuid, '0c881125ffc68dbc75df2c31487e0f2d', 'hot_take', 'general', 'standard', 'ddb092eabebd00f211780229660cae7d', '4c58823b906db9d9e085b28b67b99171'),
    ('H', 75, null::uuid, '48cacf169b8e88e579a10a82b8f38c56', 'dilemma', 'general', 'standard', '0ce46b6491ddbd8f921d459d58681a3e', '05aac22bd04b0696fa45b9ecfc5c7aaa'),
    ('H', 76, null::uuid, '2d882d04053f417077f4924fbed4b598', 'dilemma', 'general', 'standard', '1277528031f367223aae94bd09429cd8', 'e9ee500e1dec6a01163e5e6119938f83'),
    ('H', 77, null::uuid, 'cbf7c0b14f95a57be01bedeca1fd7943', 'judgment', 'general', 'standard', 'eebd5cbe3cf750b7f77431ade0dcd42a', 'b869f1c69861873743412aa343e0529d'),
    ('H', 78, null::uuid, '9219c01ef655c4e55612ef9aad9f0a84', 'dilemma', 'general', 'standard', '0e99c63783948a752334684b3308a096', '1af4ddb3f593dcc602cfe472f6411f7d'),
    ('H', 79, null::uuid, '3f74f011a6433edfbf7a96f97d148592', 'dilemma', 'general', 'standard', '831a9058814644ddb027f30b85475a0d', '55f000b887f76c0593af5daa7597615b'),
    ('H', 80, null::uuid, 'b726bcd7e198ec500abdee1317c6c074', 'dilemma', 'general', 'standard', '4b832fcb054c3189d3e5c4c222333123', 'ea4ed59c8716b5421a6e0ac040663b9c'),
    ('R', 1, '2b0581fe-2de2-4fd3-b509-28bbc81a9769'::uuid, '3f79cff6bc7f256ace0713a5d6faa054', 'judgment', 'general', 'standard', 'c9cf6ea127d3a4a64f7c1c7f91abb76a', 'df6ef26615414120dd485a0bc0ad48e6'),
    ('R', 2, null::uuid, '217a52c27999b417aaa48fe7786fbe69', 'dilemma', 'general', 'standard', '8756f80b4a1d858038fae6a9007d0788', '1d5a9d419b7c2e0bf3aefb427168b53f'),
    ('R', 3, 'af5a1b28-8754-4738-8dfa-279c327c1e69'::uuid, 'cb3a652099ab3809c2f5fcc8017a9539', 'judgment', 'general', 'standard', '9f68389940a6f115ac719850b2f9c4e0', '62b5ab92548f4a7c8c606f25c806581d'),
    ('R', 4, null::uuid, '9d68c9fea13e6de6cdcd20755b35122c', 'dilemma', 'general', 'standard', '6283f75300dd4c8dd8511004fc64bd12', 'e4946b5e7794e0d257fb6bfbf7bf652d'),
    ('R', 5, '5346db45-cb32-4f53-a2ba-9411eef09ed5'::uuid, '97397c7d7de487a5e06b354e6f887174', 'dilemma', 'general', 'standard', '19394d9140510fa7f349c9a7377cc9a7', '08265ab0b2cd055d5f7a390d8c4e56b5'),
    ('R', 6, 'b21af186-fffd-42b8-91be-91ece657349d'::uuid, 'e61e2685979c586071560a3aed249ce3', 'persuade', 'general', 'standard', 'b108138808e5cc56eb2b65038198ad09', '3624a60b2317b465f083424b9b199d4a'),
    ('R', 7, '7364f265-1ee3-4a8c-bfa9-acebac6cec32'::uuid, '7c4a450fc715261af29c33889849a240', 'dilemma', 'general', 'standard', '9a74d8a2bf6f90ec0131ff6bcdb77586', 'd0827feceedf60bd00c9c6f66257dca5'),
    ('R', 8, null::uuid, '1cb67fefe3763bb5d28098e037f17cac', 'dilemma', 'general', 'standard', 'b2809fee5eebf7ea33bdce8a09573210', 'b8427cdf24a3efd5cd640432245409ab'),
    ('R', 9, '29d1b93e-516b-4ffc-9b2f-3979799eb2fe'::uuid, 'eb2279d77e248d18f5298c25f6499303', 'dilemma', 'general', 'standard', 'ab2a957a36c77d6fb42169c4df34caf1', '6d4287852c3f0ce7c2b5d2ee80add0f4'),
    ('R', 10, null::uuid, '27ca7eb8415587bea3b61d4498306526', 'dilemma', 'general', 'standard', '9039acc9c21a7a5f320acd5681c520ae', '0d59b67ef61fccf0704d9c77ed94227d'),
    ('R', 11, '163445c7-a5d7-479f-ae35-a7736a451363'::uuid, '743e4346b64d3705b0603a8f28873042', 'dilemma', 'general', 'standard', 'ae6a0e1091b13d37b72597f6e57cd563', 'd0aa7e44ac9807a761f0f6a83a8aa882'),
    ('R', 12, '7d4a70d7-f1c7-4cb9-8c1d-8805561a6c29'::uuid, '81d5ccf5e82944b9a83a4b69757eafd7', 'dilemma', 'general', 'standard', 'c5c6151589fcb8b8caa77ed7685acc23', 'e5f03f968a70aa707c90e62b44f5239f'),
    ('R', 13, 'df8718e3-0de0-4f6b-bb2e-6195540c6934'::uuid, '43308b5d78cb4b5755c60a76cd3fad94', 'dilemma', 'general', 'standard', '26567fb27f29684c01514ef9499ceb06', '0ea8d2dc64fb1b654d30ef3f9866cefe'),
    ('R', 14, '05d9baf4-5bf1-4812-ac51-f8ddd99f40fa'::uuid, 'bb4c0bf6b6a0531e3720651a04576878', 'persuade', 'general', 'standard', '4985d1102eefe29e35af3ef28dac66b2', '758b412cf84d13e1f4c59a1275c727db'),
    ('R', 15, null::uuid, 'c1faf03c06bc380285e315230ce60ac1', 'dilemma', 'general', 'standard', '4020afee5edd867687f4ccdc1ec6fa9f', '93448a37013d9ac4cacb9a401499ebb0'),
    ('R', 16, null::uuid, '1a988151c429b8b670f6ae046cde2645', 'hot_take', 'general', 'standard', '389ff893313d9c5356c29c5c6b43ff15', '33cc04a9effd00424050392504406302'),
    ('R', 17, 'e2d9b91f-7d5e-4771-9c85-0406557a7544'::uuid, 'f9932421adbecdf257bc50752efe3849', 'dilemma', 'general', 'standard', 'a1b6954f6869045c7210073f9742a546', 'e6a4e688a79b4da2ca31c4c8d7c62db8'),
    ('R', 18, 'f89e43d8-e081-4ae4-b189-a67f13048cc6'::uuid, '8ddf6fdcb0c5aa95cb1e80dd5e3aef9d', 'dilemma', 'general', 'standard', '27ae888c11462e61d8fc93c9d1d2a254', '41a894a07771c3fe8d99e27724ce6316'),
    ('R', 19, '8a631980-a5a9-459b-8835-a74f2cf840a0'::uuid, 'dd5e06b4f94be088447ef9798ac56777', 'dilemma', 'general', 'standard', '9df793d6004b8b69358bf77a5847c53b', 'dea822986b5a26160d9074c5b1941bbf'),
    ('R', 20, '8f6735fd-a056-4812-96a4-9eed11c0fe94'::uuid, '2e62c901a7ffbaa5c7f11de2a36f7e53', 'dilemma', 'general', 'standard', '254e9cfe8b869e3c6d541ed3112e3f23', '71c7176e0990e35d0a6775774b5378df'),
    ('R', 21, 'a5c660e3-44a6-4508-8da3-3abed0439f5f'::uuid, '5a391a25aa584745338440873e776ebd', 'persuade', 'general', 'standard', 'dc2b5c6aa902dc7e5d9bafc219cbbc65', '35df5b6a2903ea23982b980ec846400f'),
    ('R', 22, null::uuid, '2404f0f4aeb44ea167f0d0c77bc8b8cb', 'hot_take', 'general', 'standard', '60bafec69e2a8c5c3689fb1f51abb790', '42695619837b43ee7d58ef68c7b8c327'),
    ('R', 23, '8f537724-66d8-474d-a025-26e2dda75783'::uuid, '230c7b592451ab73e5891e89619a7576', 'dilemma', 'general', 'standard', 'f84f4849d9a66e055d2213f1a658a561', 'e1d73210c5ba2067a5c2e33e25dab2f4'),
    ('R', 24, '62a9ea15-f4f3-40aa-a128-0f6d342136fb'::uuid, '663406bd23d3bd6f56f4258b4bc2766b', 'dilemma', 'general', 'standard', 'b6ad5d5d25f92f65e12f76ea9a097817', '21afb58f76bd5a7c7bdf618ed97e8376'),
    ('R', 25, 'ac6000eb-4aa3-4089-9564-3752236789e7'::uuid, '6e971497cc8531f4f656a5e900fca929', 'persuade', 'general', 'standard', '7bfd4d7639fed12e7f748c5486093c9a', 'b9f3d671f33e5425ce745c225fbe9585'),
    ('Z', 1, null::uuid, '1f3e03f667d4ea41c04d62a1c7ffc0bd', 'hot_take', 'general', 'standard', 'e287c89cf5b0323923fd18ad167ddb0b', '4baeaadb057ce61793b4960f0851b9ad')
),
live as (
  select q.id, to_jsonb(q) as j,
         md5(lower(btrim(regexp_replace(q.text_de, '\s+', ' ', 'g')))) as fp
  from public.questions q
),
hits as (
  select c.list, c.nr, count(l.id) as n, (array_agg(l.id order by l.id))[1] as one_id,
         string_agg(l.id::text, ',' order by l.id) as live_ids
  from cand c left join live l on l.fp = c.fp
  group by c.list, c.nr
),
chk as (
  select c.*, h.n, h.live_ids, h.one_id, l.j,
         (select l2.fp from live l2 where l2.id = c.repo_id) as repo_id_live_fp,
         array_remove(array[
           case when coalesce(l.j->>'question_type','') <> coalesce(c.exp_type,'') then 'question_type=' || coalesce(l.j->>'question_type','NULL') end,
           case when coalesce(l.j->>'question_type','') not in ('hot_take', 'judgment', 'dilemma', 'persuade', 'prediction') then 'type not in slot 1' end,
           case when coalesce(l.j->>'category','') <> coalesce(c.exp_category,'') then 'category=' || coalesce(l.j->>'category','NULL') end,
           case when coalesce(l.j->>'tier','') <> coalesce(c.exp_tier,'') then 'tier=' || coalesce(l.j->>'tier','NULL') end,
           case when coalesce(l.j->>'is_active','') <> 'true' then 'inactive' end,
           case when l.j->>'tier' = 'adult' then 'adult' end,
           case when l.j->>'category' like 'couple_%' or l.j->>'category' like 'impostor%' or l.j->>'category' in ('profile','community','debate') then '2A category' end,
           case when l.j->>'profile_owner_id' is not null then 'profile_owner_id' end,
           case when l.j->>'submitted_by_user_id' is not null then 'submitted_by_user_id' end,
           case when not (l.j ? 'today_status') then 'today_status missing (M1?)' end,
           case when coalesce(btrim(l.j->>'text_en'),'') = '' then 'EN missing'
                when md5(lower(btrim(regexp_replace(l.j->>'text_en', '\s+', ' ', 'g')))) <> c.fp_en then 'EN text differs' end,
           case when coalesce(btrim(l.j->>'text_ar'),'') = '' then 'AR missing'
                when md5(lower(btrim(regexp_replace(l.j->>'text_ar', '\s+', ' ', 'g')))) <> c.fp_ar then 'AR text differs' end
         ], null) as diffs
  from cand c
  join hits h on h.list = c.list and h.nr = c.nr
  left join live l on l.id = h.one_id and h.n = 1
)
select list, nr,
       case when n = 0 then 'NOT FOUND'
            when n > 1 then 'AMBIGUOUS'
            when repo_id is not null and one_id <> repo_id then 'ID DIFFERS'
            when cardinality(diffs) > 0 then 'VALUES DIFFER'
            else 'OK' end as mapping,
       case when n = 1 then one_id::text end as live_id,
       concat_ws(' | ',
         case when n > 1 then n || ' Treffer: ' || live_ids end,
         case when n = 0 and repo_id is not null and repo_id_live_fp is not null then 'Repo-ID live vorhanden, DE-Text abweichend' end,
         case when n = 0 and repo_id is not null and repo_id_live_fp is null then 'Repo-ID live nicht vorhanden' end,
         case when repo_id is not null and n = 1 and one_id <> repo_id then 'Repo-ID ' || repo_id end,
         case when cardinality(diffs) > 0 then array_to_string(diffs, ', ') end) as detail,
       j->>'today_status' as live_today_status
from chk
order by list = 'Z', list = 'R', nr;
```
