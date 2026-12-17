# Prototyp: Fraktionsstimmen aus dem Plenarprotokoll (Stufe 1, ohne KI)

Phase 0 aus [`docs/auto-vote-results-plan.md`](../../docs/auto-vote-results-plan.md). Der Prototyp liest für nicht-namentliche Abstimmungen die Stimme jeder Fraktion aus dem Plenarprotokoll und vergleicht sie mit den Eintragungen in bundestag.io. Er arbeitet nur lesend: Er schreibt nichts in die API oder die Datenbank, nur Dateien nach `data/` und `out/`.

## Ablauf

1. **Statuszeile** (`ConferenceWeekDetail` → `tops.status.line`): Worüber wurde abgestimmt (Vorlage oder Beschlussempfehlung, Buchstabe, Empfehlung) und mit welchem Ergebnis? Überweisungen, Erledigungen, namentliche Abstimmungen und Hammelsprünge werden hier aussortiert.
2. **Protokollausschnitt** (`src/protocol.ts`): Präsidiumsabsätze, die eine Drucksache des Vorgangs nennen. Bei Gesetzen wird die Schlussabstimmung auch hinter Erklärungen und Änderungsanträgen gesucht. Ist die XML noch vorläufig und abgeschnitten, kommt der Text des PDFs dazu.
3. **Regel-Parser** (`src/votes.ts`): Frage und Antwort („Wer stimmt dafür? – Die Koalition.“) und der Schlusssatz („mit den Stimmen der … gegen die Stimmen der … bei Enthaltung der …“).
4. **Prüfungen** (`src/evaluate.ts`). Ein Vorgang gilt nur als _abgedeckt_, wenn alle Prüfungen bestehen:

   - Das Ergebnis nach Sitzen passt zur Statuszeile und zum Ergebnissatz.
   - Der Gegenstand (Beschlussempfehlung oder Vorlage) passt.
   - Die einbringende Fraktion stimmt zu.
   - Es gibt keine Abweichler, keine Korrektur oder Wiederholung und keine Nichtteilnahme.
   - Die Abstimmung verläuft regulär, ohne Nachfragen.
   - Frage/Antwort und Schlusssatz widersprechen sich nicht.
   - Bei Gesetzen ist die Schlussabstimmung gefunden.
   - Der Aufruf der Abstimmung gehört zum Vorgang: Er nennt die Vorlage selbst oder zumindest keine fremde Drucksache und keinen anderen Buchstaben. War vorher von einer namentlichen Abstimmung die Rede, muss er die Vorlage nennen.
   - Abgestimmt wurde in der Sache, nicht über eine Überweisung.
   - Nach dem Ergebnis wird die Abstimmung nicht wiederholt oder korrigiert, und es werden keine Abweichler nachgetragen.

   Stimmen zu einer Beschlussempfehlung „ablehnen“ werden auf den Antrag bzw. Gesetzentwurf umgerechnet.

5. **Beschlusstext** (`src/decision-text.ts`): der Ausschnitt, der als `decisionText` gespeichert und in der App gezeigt würde (siehe unten).

## Benutzung

Node ≥ 22.18 (führt TypeScript direkt aus), keine Abhängigkeiten. Für vorläufige Protokolle optional `pdftotext` (poppler).

```sh
node src/fetch-data.ts 21     # Vorgänge, Sitzungswochen, Protokolle, PDFs nach data/
node src/evaluate.ts 21       # Bericht; out/rows-wp21.json, out/abweichungen-wp21.csv, out/beschlusstext-wp21.csv
node --test 'test/*.test.ts'
```

Das Ladeskript fragt api.bundestag.io in kleinen Seiten mit Pausen ab und überspringt vorhandene Dateien. Bitte die Seitengrößen nicht erhöhen: Große Einzelabfragen haben die API schon kurz lahmgelegt. Protokolle kommen aus der Open-Data-Liste auf bundestag.de. Nur wenn eine Sitzung dort fehlt, wird dserver verwendet.

## Ergebnisse (Stand 17.12.2026)

| Zeitraum                        | mit Eintragung |   abgedeckt | gleich | abweichend |
| ------------------------------- | -------------: | ----------: | -----: | ---------: |
| WP 21 bis Juni 2026             |            305 |  194 (64 %) |    194 |          0 |
| WP 21 ab Juli 2026              |            213 |  177 (83 %) |    177 |          0 |
| WP 20 bis Januar 2024           |            667 |  372 (56 %) |    355 |         17 |
| WP 20 ab Februar 2024 (Gruppen) |            227 |   49 (22 %) |     43 |          6 |
| WP 19                           |           2608 | 1558 (60 %) |   1451 |        107 |

**Abweichungen:** Alle 131 Abweichungen in WP 19 und 20 wurden gegen das Protokoll geprüft, 130 davon blind (die Prüfer wussten nicht, welche Fassung vom Prototyp stammt), eine von Hand. In 130 Fällen stützte das Protokoll den Prototyp, die Eintragungen waren falsch und sind korrigiert. Einmal (261345) lag der Prototyp falsch: Das Präsidium hat die Abstimmung nach dem Ergebnis wiederholt, und die blinde Prüfung sah nur den Ausschnitt bis zum ersten Ergebnis. Seitdem prüft der Prototyp auch den Text danach; der Fall ist nicht mehr abgedeckt. Ein häufiges Muster (37 Fälle): Die Stimmen zur Beschlussempfehlung wurden gespeichert, ohne „Ergebnis umdrehen“.

**Sauberer Test:** Der erste Lauf auf WP 19 lief mit eingefrorenem Parser, bevor irgendeine Regel an WP 19 angepasst wurde. Ergebnis: 1589 abgedeckt, 116 Abweichungen, davon 7 Fehler des Prototyps (0,4 % der abgedeckten). Diese Fälle schließen die Prüfungen inzwischen aus. Die Zahlen oben für WP 20 und 21 sind nach Anpassungen an genau diesen Daten entstanden und daher eher optimistisch.

## Beschlusstext

Der Text wird geschnitten wie in der Korrekturliste vom Dezember 2026, die die Redaktion abgenommen hat, plus dem einleitenden Satz:

- **Anfang:** der ganze Satz, der die Abstimmung aufruft, also der letzte Aufruf vor der ersten Abstimmungsfrage („Der Ausschuss für … empfiehlt unter Buchstabe a …“, „Dritte Beratung und Schlussabstimmung.“, „Wir kommen zur Abstimmung über …“). Nie mitten im Satz und nie mitten in der Überschrift des Tagesordnungspunkts. Gibt es keinen Aufruf, beginnt der Text mit der Frage („Wer stimmt für diesen Antrag?“).
- **Einleitender Satz:** Steht direkt vor der Empfehlung des Ausschusses ein Satz wie „Wir kommen zur Abstimmung über die Beschlussempfehlung … zu dem Antrag … mit dem Titel „…“.“, gehört er dazu. Er darf keine fremde Drucksache nennen. Die Nummer des Tagesordnungspunkts davor bleibt weg.
- **Buchstaben:** Beginnt der Text danach noch mit „Unter Buchstabe c empfiehlt der Ausschuss …“, wird der allgemeine Aufruf derselben Beschlussempfehlung aus dem Protokoll davor gestellt, getrennt durch „[…]“. Das gilt nur, wenn dieser Aufruf die Drucksache der Beschlussempfehlung nennt und keinen anderen Buchstaben, Antrag oder Gesetzentwurf. Sonst bleibt der Satz mit „Unter Buchstabe …“ stehen.
- **Ende:** der Ergebnissatz. Zwischenrufe und Fußnotenverweise werden entfernt, sonst nichts gekürzt.

Die Tests in `test/decision-text.test.ts` halten diese Regeln an Protokollstellen fest. Von den 133 Ausschnitten der Liste schneidet der Parser 91 gleich und 40 nur mit dem einleitenden Satz davor. Einer beginnt ohne Aufruf an der Frage statt an der Überschrift, einen deckt der Prototyp nicht mehr ab.

Zum Vergleich: die Texte, die die Redaktion bisher gespeichert hat, bei abgedeckten Vorgängen (Leerzeichen, Striche und Anführungszeichen vereinheitlicht):

|       | abgedeckt mit Text |     gleich | gleicher Anfang | gleiches Ende |
| ----- | -----------------: | ---------: | --------------: | ------------: |
| WP 21 |                371 | 215 (58 %) |      245 (66 %) |    344 (93 %) |
| WP 20 |                422 | 120 (28 %) |      157 (37 %) |    357 (85 %) |
| WP 19 |               1562 | 469 (30 %) |      578 (37 %) |   1305 (84 %) |

In WP 19 und 20 hat die Redaktion den einleitenden Satz meist weggelassen, in WP 21 meist mitgenommen (77 von 113 Fällen, in denen es ihn gibt). Die übrigen Unterschiede in WP 21:

- 44 gespeicherte Texte beginnen mit einem abgeschnittenen „und Schlussabstimmung.“ oder „dritten Beratung und Schlussabstimmung.“.
- 29 beginnen früher, bei Gesetzen oft mit der ganzen zweiten Beratung.
- 12 hängen „Damit entfällt nach unserer Geschäftsordnung die weitere Beratung.“ an, 11 beginnen mit der Nummer des Tagesordnungspunkts.

Die abweichenden Fälle stehen in `out/beschlusstext-wpN.csv`. Damit lässt sich die Regel nachschärfen. Später können abgenommene Texte in Stufe 2 als Beispiele im Prompt dienen.

## Grenzen

- Etwa 40 % der Abstimmungen bleiben offen. Die Gründe: meist unvollständige Antworten („Wer stimmt dagegen? – Wer enthält sich? –“ ohne Fraktionen und ohne vollständigen Schlusssatz), dann fehlgeschlagene Prüfungen oder eine Statuszeile, die keine Sachabstimmung zeigt. Für diese Fälle ist Stufe 2 gedacht: ein Claude-Aufruf auf den Ausschnitt, mit denselben Prüfungen.
- Die blinde Prüfung sah nur den Ausschnitt, den der Prototyp gewählt hatte. Hätte er die falsche Abstimmung erwischt, wäre das dort nicht aufgefallen. Dagegen prüft er Buchstabe und Drucksache.
- Verglichen werden nur Vorgänge mit Eintragung. Von den neun abgedeckten Vorgängen ohne Eintragung waren vier falsch gewählt: Über den Vorgang wurde namentlich abgestimmt, und die Einheit enthielt die anschließende Abstimmung per Handzeichen über etwas anderes. Die Prüfung des Aufrufs schließt sie jetzt aus. Vorgänge ohne Eintragung sind aber gerade die, die automatisch gefüllt werden sollen, und sie sind oft ungewöhnlich. Vorschläge sollten dort zuerst von Hand bestätigt werden.
- Fraktionen, Gruppen und Sitzzahlen sind je Zeitraum fest hinterlegt (`src/votes.ts`). Fraktionslose werden nicht erfasst. In WP 20 ab Februar 2024 haben die Eintragungen meist kein Feld für das BSW; verglichen werden nur die eingetragenen Fraktionen.
- Die Statuszeilen sind Voraussetzung. Ändert sich ihr Format, sinkt die Abdeckung, ohne dass Fehler entstehen.
- Neu geladene Daten können leicht andere Zahlen ergeben: Eintragungen werden korrigiert, und einige Protokolle aus WP 19/20 lagen bei der Messung nur in der vorläufigen Fassung vor.
