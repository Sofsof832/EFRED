# lib/companion3d — 3D-Begleiter

Die Begleiter als echte 3D-Figuren mit three.js. Derselbe Code läuft im
Browser und in der App über expo-gl.

Anka, Dschinn, Saqr und Layla sind **aus ihren Charakterblättern gebaut**
(„painted“): Die gemalten Vorder-, Rück- und Seitenansichten sind die Haut
der Figur, die Form wird aus den Umrissen dieser Ansichten erzeugt. Dadurch
sehen sie von vorn genau aus wie das Blatt. Fanak hat noch kein Blatt und ist
deshalb die im Code modellierte Version (wie früher alle).

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `painted.ts` | Die Blatt-Figuren: Mesh-Daten entpacken, Karten für Flügel/Ohren/Fühler, der Shader, der die gemalten Ansichten auf die Form legt, und Gesichts-Effekte direkt im Bild: Lider, Lach-Augen ^^, Blick, Glühen, Erröten, Brillen-Lupe (Saqr), offener Lach-Mund (Dschinn) |
| `models/*.ts` | GENERIERT aus den Blättern (Teile, Meshes, Ansichten, Augen, Mund) – nicht von Hand ändern |
| `kit.ts`, `kit2.ts` | Bausteine der im Code modellierten Figuren: Augen, Mund, Röhren, Flammen, Partikel, Umrisslinien |
| `rig.ts` | Gemeinsames Leben jeder Figur: Atmen, Blinzeln, Umschauen, Finger folgen, Drehen mit Rückfeder, Stimmung (`hype`/`urgent`), Aktionen als überblendende Ebenen, Reaktionen `win` / `lose` / `evolve` |
| `stage.ts` | Szene, Kamera (passt die Figur wie das PNG ein), Licht, Bodenschatten |
| `characters/*Painted.ts` | Die vier Blatt-Figuren mit ihren Aktionen |
| `characters/*.ts` | Die im Code modellierten Figuren (Fanak + Rückfallebene der anderen) |
| `characters/index.ts` | `createRig()`: nimmt die Blatt-Figur, sobald ihre Textur geladen ist, sonst die modellierte |

Die Texturen liegen in `assets/companions3d/<name>.png` (ein Atlas pro Figur,
~600 KB). `components/Companion3D.tsx` lädt sie über expo-asset; auf dem
Gerät dekodiert expo-gl die Datei selbst.

## Aktionen

| Begleiter | Reaktion | Signatur-Aktion (`signature`) | Kleine Gesten |
| --- | --- | --- | --- |
| Anka | 🔥 | `fire` – dreht sich, holt Luft mit hochgezogenen Flügeln, speit Feuer, Glut vom Kamm | `bigFlap`, `ruffle`, `lookAround` |
| Dschinn | 😂 | `laugh` – Kopf zurück, Augen ^^, Mund weit offen, schüttelt sich, Freudentränen, wischt eine weg | `wink`, `chuckle`, `orbit` |
| Saqr | 💯 | `glasses` – eine Brille funkelt herbei und fliegt ihm auf den Schnabel, die Gläser vergrößern seine Augen wirklich, er beugt sich vor und mustert dich | `owlTurn`, `fluff`, `tilt` |
| Layla | 🤝 | `charm` – Kopf schief, Wimpernklimpern, Zwinkern mit Funkeln, Erröten, Herzen, Flügelflattern | `flutter`, `shy`, `twirl` |
| Fanak | 😈 | `glare` – Ohren an, Glühaugen, beugt sich vor … dann Zwinkern | `earFlick`, `tailSwish`, `snicker` |

Allgemein für alle: `hop`, `sad`, `evolve`.

Eine Aktion ist eine Funktion der Zeit `u`: sie addiert Pose-Werte (`c.add`)
und zieht Gesichtskanäle (`c.face`) mit Hüllkurven (`env`) hin und zurück.
Neue Aktion = neuer Eintrag in `charActions()` der Figur.

## Stufen

Die Blatt-Figuren zeigen in allen fünf Stufen das Design ihres Blatts; die
Stufe steuert nur die Effekte (mehr Glut, Staub, Flammentropfen). Für
sichtbar unterschiedliche Stufen braucht es ein Blatt pro Stufe – dann wird
pro Stufe ein Modell erzeugt.

## Figuren neu erzeugen

Werkzeuge und Eingaben liegen in `tools/companion3d/` (Python, siehe
`tools/companion3d/README.md`). Kurz:

```
cd tools/companion3d
python3 build_char.py dschinn     # Form + Atlas aus views/ und cfg_dschinn.py
python3 export_model.py dschinn   # → lib/companion3d/models/dschinn.ts + assets/companions3d/dschinn.png
```

## In der App

`components/Companion.tsx` zeigt weiter standardmäßig das gemalte PNG.
Ein Screen schaltet 3D mit `render3d` ein (`interactive` = Tippen/Drehen,
`autoSignature` = Sekunden zwischen automatischen Aktionen). Zurück auf das
PNG geht es automatisch bei: App-Builds ohne expo-gl (OTA-sicher), GL-Fehler,
„Bewegung reduzieren“, Größe unter 60. Share-Karten bleiben bewusst 2D
(view-shot kann GL nicht fotografieren). Neue Texturen und expo-gl brauchen
einen neuen nativen Build (EAS) – ein reines OTA-Update auf alte Builds zeigt
dort weiter die PNGs.

Eingeschaltet in: Sammlung (Detailansicht), Profil-Karte, Heute-Karte,
Level-Up, öffentliches Profil.

`lib/__tests__/companion3d.test.ts` baut jede Figur in jeder Stufe (modelliert
und aus dem Blatt) und spielt jede Aktion headless durch.
