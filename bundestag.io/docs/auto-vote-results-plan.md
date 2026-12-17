# Plan: Ergebnisse nicht-namentlicher Abstimmungen automatisch eintragen (bundestag.io)

Stand 17.12.2026, v2 (nach adversarialem Review und Quellenprüfung). Entwurf zur Diskussion, noch nichts davon ist umgesetzt.

## Ziel

Für Fraktionsabstimmungen (Handzeichen, Aufstehen) trägt bundestag.io das Ergebnis ohne Handarbeit ein: Stimme je Fraktion, Beschlusstext, Abstimmungsdokument. Abstimmungen, die nicht als Fraktionsergebnis eintragbar sind (Überweisung, Absetzung, Zurückverweisung, Beschlussunfähigkeit, Erledigterklärung, Hammelsprung, namentlich), erkennt das System und überlässt sie der Redaktion.

Der Nutzen liegt im Aufwand der Redaktion, nicht in der Geschwindigkeit: WP 21 ist schon heute fast vollständig eingetragen (510 von 516 vergangenen Abstimmungen, die Woche 9.–11.12. war am 17.12. erledigt).

Nicht Teil davon: namentliche Abstimmungen (`import-named-polls`), Altbestand WP 19/20 (PR #768), Wiederherstellung von Push.

## Festgelegt

1. **Konvention:** Stimmen bezogen auf Gesetz bzw. Antrag, `votingDocument = mainDocument`, kein „Ergebnis umdrehen“.
2. **Einführung:** erst Vorschlagsmodus, dann automatisches Speichern für Fälle, die alle Prüfungen bestehen.
3. **votes-ai** bleibt manueller Rückfall hinter „Fetch AI Votes“.

## Offen (Entscheidung Redaktion)

- **Erledigterklärung:** Wie werden Beschlussempfehlungen „für erledigt erklären“ eingetragen? Es gibt Fraktionsstimmen, aber weder Annahme noch Ablehnung des Antrags. Bis zur Entscheidung: nie automatisch.
- **Hammelsprung:** nur Gesamtzahlen, keine Fraktionen. Vorschlag: immer manuell.

## Quellen (Kern der Änderung gegenüber v1)

| Quelle | Wann verfügbar | Liefert | Rolle |
|---|---|---|---|
| ConferenceWeekDetail `tops.status.line` (Crawler alle 30 min) | am Sitzungstag | je Vorlage: Art (Überweisung, abgesetzt, erledigt, namentlich, Hammelsprung), Buchstabe der BE, Empfehlung, angenommen/abgelehnt, z. B. „Gesetzentwurf 21/331 (Beschlussempfehlung 21/6851 Buchstabe b: Gesetzentwurf in Ausschussfassung ablehnen) abgelehnt“ | Rückgrat: Art, worüber, Ergebnis; Gate |
| DIP `history.decision` | einige Tage später | Tenor, Typ (Namentliche Abstimmung, Hammelsprung), Kommentar („einstimmig“), Fundstelle mit Sitzung und Seite („BT-Plenarprotokoll 21/116“, `…pdf#P.14724`) | zweites Gate, Sitzung und Seite |
| Protokoll-XML aus `PlenaryMinute.xml` (nach PR #767: endgültige Fassung aus der Open-Data-Liste auf bundestag.de) | 00:45 Uhr am Folgetag bis d+4; bei langen Sitzungen endgültig erst ca. d+5 | Wortlaut der Abstimmung | Ausschnitt für Fraktionsstimmen |
| Protokoll-PDF (dserver) | ca. 06:20–07:45 Uhr am Folgetag, endgültig ca. d+5 | Wortlaut | Rückfall, wenn die XML noch vorläufig ist (dauerhaft bei 3 von ca. 570 Sitzungen: 19/107, 20/147, 21/102) |

**Nicht verwenden:** die XML auf `dserver.bundestag.de/btp/…`. Sie bleibt bei langen Sitzungen (fast immer Donnerstag, Ende 21:25–02:19 Uhr) dauerhaft vorläufig und abgeschnitten: 22 von 116 Sitzungen in WP 21, 13 in WP 19/20. PR #767 holt die endgültigen XMLs für WP 21; WP 19/20 sollten dazu (Kommentar im PR).

**Nicht als Auslöser verwenden:** `voteDate`. Es liegt in 12 von 440 WP-21-Fällen Wochen oder Monate daneben. Sitzung und TOP kommen aus ConferenceWeekDetail bzw. DIP.

## Ablauf

Cronjob `auto-vote-results` im Monorepo, 01:30 und 09:00 Uhr täglich, `concurrencyPolicy: Forbid`.

**1. Arbeitsliste:** Vorgänge, deren Vorlage in einer Statuszeile der letzten 30 Tage mit „angenommen/abgelehnt“ vorkommt, ohne eingetragene Fraktionsstimmen, ohne `namedPoll`, ohne Statuszeile „namentliche Abstimmung“, ohne offenen oder verworfenen Vorschlag, mit weniger als N Versuchen.

**2. Deterministisch aus der Statuszeile:** Art, Hauptdokument, ggf. BE und Buchstabe, Empfehlung, Ergebnis. Nur „Sachabstimmung über Gesetz/Antrag/BE mit angenommen/abgelehnt“ geht weiter; Überweisung, abgesetzt, erledigt, Hammelsprung, namentlich werden als Hinweis für die Redaktion gespeichert, nie als Ergebnis. „Abstimmungsdatum entfernen“ nur vorschlagen, wenn Statuszeile oder DIP Überweisung/Absetzung bestätigen.

**3. Ausschnitt:** Protokoll der Sitzung aus `PlenaryMinute` (XML), sonst PDF. Treffer zuerst über die Drucksache des Hauptdokuments; die BE-Nummer nur zusammen mit dem Buchstaben aus der Statuszeile (eine BE deckt oft mehrere Vorlagen ab: 175 von 446 Fällen in WP 21). TOP nur als weiche Präferenz (TOP-Bezeichnungen in ConferenceWeekDetail und XML stimmen nicht überein, Abstimmungen werden nach namentlichen Abstimmungen in anderen Blöcken fortgesetzt). PDF-Ausschnitt über die DIP-Seite verankern. Block vom Aufruf bis zum Ergebnissatz inkl. folgender Absätze ohne Drucksachennummer („und Schlussabstimmung …“).

Messung (ohne KI, gegen eingetragene Beschlusstexte): WP 21 mit endgültigen XMLs 370 von 375, mit PDF-Rückfall 374 von 375; WP 20 642 von 663. Ausschnitt im Median ca. 1.000 Tokens.

**4. Fraktionsstimmen, zwei unabhängige Wege:**
- *Regel-Parser* für die Standardformeln („Wer stimmt für …? – Das sind …“, „Koalition“, „alle übrigen“, „das ganze Haus“). Laut Review-Prototyp auf ca. 70 % der Fälle vollständig.
- *Ein Claude-Aufruf* auf den Ausschnitt (strukturierte Ausgabe): Stimmen je Fraktion **so wie im Protokoll** plus wörtlicher Beschlusstext. Art, Dokument und Ergebnis gibt der Code aus Schritt 2 vor, das Modell entscheidet sie nicht.
- Umrechnung auf Gesetz/Antrag im Code.

**5. Prüfungen (blockierend):**
1. Beschlusstext steht wörtlich im Ausschnitt.
2. Jede Fraktion der WP hat genau eine Stimme.
3. Ergebnis aus Stimmen und Sitzen = Ergebnis der Statuszeile (später zusätzlich DIP-Tenor). Hinweis: prüft praktisch nur die Koalition.
4. Die einbringende Oppositionsfraktion stimmt für ihre Vorlage (in den Altdaten 273 von 277, alle 4 Ausnahmen sind Erfassungsfehler). Fängt das Umdrehen von BE/Antrag.
5. Regel-Parser und Claude stimmen überein, wo der Parser ein Ergebnis hat. Wo nicht: nur Vorschlag.
6. Der Ergebnissatz im Ausschnitt gehört zum Buchstaben aus der Statuszeile.

**6. Schreiben:**
- *Vorschlagsmodus:* `customData.voteResultsProposal` (Stimmen, Text, Quelle, Prüfergebnisse, Modell, Zeitpunkt, Version). Admin füllt das Formular vor; Übernehmen/Verwerfen wird protokolliert.
- *Automodus (`AUTO_SAVE`):* eigene Mutation mit bedingtem Update (nur wenn noch keine Fraktionsstimmen, kein `namedPoll`, Vorschlagsversion passt), Kennzeichen „automatisch“. Kein unbedingtes `saveProcedureCustomData`.
- *Push:* automatisch gespeicherte Ergebnisse erst an die App freigeben, wenn das Gate bestanden ist; jede spätere Korrektur löst sonst eine zweite Benachrichtigung aus.

## Änderungen je Komponente

- **non-named-votes-ai:** Endpunkt für Schritt 3–5 (oder Logik direkt im Job, siehe unten). `toAllowedPdfUrl` lässt nur `.pdf` zu, der XML-Abruf braucht eine Erweiterung. Speicherbedarf für XML + PDF prüfen.
- **Cronjob `auto-vote-results`:** Arbeitsliste, Schritt 2, Aufruf, Schreiben, Versuchszähler.
- **API / common:** `voteResultsProposal`, bedingte Mutation, Kennzeichen „automatisch“, Verwerfen-Marker. Zurücknehmen eines falschen Ergebnisses: „Ergebnis entfernen“ aus #771.
- **Admin:** Vorschlag anzeigen, übernehmen/verwerfen, Filter „Vorschläge“, Kennzahlen.
- **import-plenary-minutes:** PR #767 mergen, WP 19/20 ergänzen.
- **Infrastruktur:** Anthropic-Schlüssel für den Dienst bzw. Job. Schreibrechte des Jobs eng begrenzen: eine eigene Mutation, die nur ein Ergebnis bedingt setzt, statt des allgemeinen Bearbeitungs-Tokens (oder direkt in Mongo wie `import-named-polls`). Ein neuer KI-Endpunkt soll nur intern erreichbar sein.

**Architekturfrage:** Da Art und Ergebnis jetzt deterministisch aus der DB kommen und der KI-Teil nur noch ein Aufruf auf einen kleinen Ausschnitt ist, kann die gesamte Logik im Cronjob liegen (direkt mit dem Anthropic SDK). non-named-votes-ai bliebe dann unverändert für „get via AI“. Entscheidung nach dem Prototyp.

## Phasen

**Phase 0 – Prototyp und Messung (lokal, keine Schreibzugriffe):**
- Ground Truth: WP 21 primär (einheitliche Konvention, keine Gruppen). Abweichungen zwischen Prototyp und Altdaten werden gegen das Protokoll entschieden; bekannte Erfassungsfehler, im Review gefunden und am 17.12.2026 korrigiert: 322246 und 326899 (umgedreht), 322242 und 329390 (falsche Abstimmung), 321950 und 324927 (Oppositionsstimmen falsch), 322237 (Beschlusstext eines anderen Antrags); 330036 (Überweisung statt Sache) wird mit #771 entfernt. Für die Messung den korrigierten Stand verwenden. WP 20 nur ergänzend (gemischte Konvention, BSW/Linke als Gruppen ab Dez. 2023).
- Zeitliche Trennung: Prompt und Regeln an Sitzungen bis Juni 2026 entwickeln, Freigabeentscheidung auf Sitzungen ab Juli 2026.
- Kennzahlen je Fehlerklasse: Abdeckung (Anteil, der alle Prüfungen besteht), Fehlerquote innerhalb der Abdeckung, Kosten und Dauer je Abstimmung.
- Reihenfolge: zuerst Statuszeile + Regel-Parser ohne KI messen, dann den Claude-Aufruf dazu (Budget ca. 5 €).
- Stand 17.12.2026: Stufe 1 (ohne KI) ist umgesetzt und gemessen, siehe [`prototypes/auto-vote-results`](../prototypes/auto-vote-results/README.md). Abgedeckt sind in WP 21 64 % (bis Juni 2026) und 83 % (ab Juli), ohne Abweichung; in WP 19/20 22–60 % je Zeitraum. Alle 131 Abweichungen in WP 19/20 waren falsche Eintragungen.

**Phase 1 – Vorschlagsmodus produktiv.** Freigabe für den Automodus erst nach mindestens 150 geprüften Vorschlägen ohne Fehler in der Abdeckung (bei 98 von 100 liegt die untere 95-%-Grenze nur bei 93 %). Bei ca. 30 Fraktionsabstimmungen pro Monat dauert das; Alternative: blinde Doppelerfassung einer Stichprobe. Vorbefüllte Formulare verleiten zum Durchwinken, daher Stichproben gegen das Protokoll.

**Phase 2 – Automodus** für die Abdeckung, Rest bleibt Vorschlag. Täglicher Bericht.

## Risiken

- **Push:** Fehler gehen an Nutzer; Gate vor Freigabe, siehe Schritt 6.
- **Überschreiben:** Job vs. Redaktion und Job vs. `import-named-polls` (2. Lesung per Handzeichen, Schlussabstimmung namentlich): bedingte Updates, namentliche ausschließen.
- **Statuszeile ändert Format** (Crawler, Website-Redesign): Parser-Fehler müssen den Job anhalten, nicht stillschweigend weniger liefern.
- **Parteienmodell:** feste Sitzzahlen, keine Gruppen, keine Fraktionslosen; WP 21 passt.
- **Modell:** Refusals, Modellwechsel; Server-Fallback wie im bestehenden Dienst.

## Korrekturen gegenüber v1

- Freitag → lange Donnerstagssitzungen; „13 Sitzungen“ galt nur für WP 19/20.
- votes-ai: dreht bei BE mit Ablehnungsempfehlung um, aber Beispiel 2 im Systemprompt zeigt bereits umgedrehte Stimmen (Gefahr doppelter Umkehr); „63 von 666“ stammt aus einem GPT-4-Lauf von 2023, keine Messung der Claude-Version. Als zweite Meinung ungeeignet (gleiche Modellfamilie, gleicher Text).
- Arbeitsliste `yes ≥ 1`: in WP 21 kein Fall mit 0 Ja-Stimmen; das Problem betrifft nur WP 19/20 (BSW-Stimmen). Änderung harmlos, aber nicht dringend.
