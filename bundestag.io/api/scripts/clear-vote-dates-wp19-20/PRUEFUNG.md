# Abstimmungsdaten WP 19/20: Prüfung und Bereinigung

Stand 17.12.2026. Quellen: api.bundestag.io (Vorgänge, Abstimmungsdaten, Ergebnisse), die Plenarprotokolle der WP 19 und 20 von dserver.bundestag.de (XML; bei 13 Sitzungen, deren XML nur die vorläufige Fassung enthält, das PDF) und die Liste der namentlichen Abstimmungen auf bundestag.de.

## Ergebnis

- **Status „Überwiesen“ / „Beschlussempfehlung liegt vor“ (27 Vorgänge):** 25 davon haben ein Abstimmungsdatum, und an diesem Tag wurde jeweils in der Sache abgestimmt. Die Daten stimmen; veraltet ist nur der Status, weil die Plenarentscheidung nicht in der Vorgangshistorie angekommen ist. Die übrigen zwei (239711, 245218) haben kein Datum und wurden nicht abgestimmt.
- **Falsche Abstimmungsdaten (91 Vorgänge):** fast alle „Erledigt durch Ablauf der Wahlperiode“. An dem Tag gab es keine Sachabstimmung, meist nur eine Zurückverweisung an den Ausschuss nach § 82 Abs. 3 GO-BT (vor allem am 04./05.12. und 18./19.12.2024). Diese Daten entfernt `clear-vote-dates.mjs`, die Liste steht in `vote-dates.json` und unten.
- **Abgeschlossene Abstimmungen ohne Ergebnis:** 14, dazu 6 mit offensichtlich falschem Ergebnis (Ja = 0). Siehe unten; die trägt man im Admin nach.
- **WP 21:** Die Admin-Liste enthält nur die 26 Vorgänge von heute, es gibt keinen Rückstand.

## Skript ausführen

Node ≥ 18, keine Abhängigkeiten. Ohne `--apply` liest das Skript nur. Es löscht ein Datum nur, wenn es noch genau dem Wert in `vote-dates.json` entspricht, und nutzt dieselbe Mutation wie der Admin (`clearProcedureVoteDate`). Dadurch landet das Datum in `customData.clearedVoteDates`, der Import setzt es nicht wieder, und `sync-procedures` entfernt es beim nächsten Lauf auch in der App.

```sh
cd bundestag.io/api/scripts/clear-vote-dates-wp19-20
node clear-vote-dates.mjs                                   # Probelauf
export BIO_EDIT_TOKEN=$(kubectl get secret bundestag-result-edit-token -o jsonpath='{.data.BIO_EDIT_TOKEN}' | base64 -d)
node clear-vote-dates.mjs --apply --only=304682            # erst einer, dann in Admin und App ansehen
node clear-vote-dates.mjs --apply                          # alle; erneut ausführbar
```

Standardziel ist `https://api.bundestag.io/`, ein anderes setzt man mit `BIO_URL`. Rückgängig für einen Vorgang: im Admin „Abstimmungsdatum wiederherstellen“.

## Ergebnisse nachtragen

Die namentlichen Abstimmungen sind inzwischen im Admin zugeordnet; die Ergebnisse schreibt der nächste Lauf von import-named-polls. 286269 und 301601 fehlt danach noch das Abstimmungsdatum, das geht nur in Mongo.

| Vorgang | abgestimmt am | Protokoll | Art         | Hinweis                                                             | Titel                                                                   |
| ------- | ------------- | --------- | ----------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 254995  | 07.11.2019    | 19/124    | Handzeichen | in der DB steht der 08.11.2019, siehe Sonderfälle                   | Weltbevölkerungskonferenz einberufen (FDP, 19/14779)                    |
| 261360  | 07.05.2020    | 19/158    | Handzeichen |                                                                     | Ausgleich bei krisenbedingten Mietschulden für Familien sicherstellen   |
| 272989  | 05.03.2021    | 19/216    | Handzeichen |                                                                     | Strategie der Maßnahmen zur Bekämpfung des Coronavirus verbessern       |
| 269037  | 10.06.2021    | 19/233    | Handzeichen |                                                                     | Einsetzung einer Enquetekommission – Für eine neue Rundfunkordnung      |
| 273003  | 10.06.2021    | 19/233    | Handzeichen |                                                                     | Auslegung von § 2 Abs. 1 Satz 2 und § 126 GO-BT                         |
| 286269  | 07.04.2022    | 20/28     | namentlich  | Abstimmung 767 (296/378/9); Vorgang hat auch kein Abstimmungsdatum  | Pandemievorsorge … Immunisierung (Impfpflicht ab 60)                    |
| 301601  | 06.07.2023    | 20/115    | namentlich  | Abstimmung 863 (286/375/20); Vorgang hat auch kein Abstimmungsdatum | Suizidhilfe, Entwurf Helling-Plahr/Künast                               |
| 296946  | 14.12.2023    | 20/144    | Handzeichen |                                                                     | Inflationsbedingte Bereicherung des Staates an Erbschaften … verhindern |
| 305527  | 15.12.2023    | 20/145    | namentlich  | Abstimmung 888 (541/69/2)                                           | Änderung des Parteiengesetzes                                           |
| 296250  | 18.01.2024    | 20/147    | namentlich  | Abstimmung 892 (605/75/2)                                           | Friedensinitiative für die Ukraine und Russland                         |
| 304766  | 18.01.2024    | 20/147    | Handzeichen | 2./3. Lesung angenommen                                             | Zweites Gesetz zur Änderung des Energiewirtschaftsgesetzes              |
| 302729  | 02.02.2024    | 20/152    | namentlich  | Abstimmung 898 (385/278/0)                                          | Haushaltsgesetz 2024                                                    |
| 307968  | 20.03.2024    | 20/159    | namentlich  | Abstimmung 907 (553/64/0)                                           | Agrardiesel (AfD)                                                       |
| 319803  | 31.01.2025    | 20/211    | Handzeichen | angenommen (FDP, CDU/CSU dafür)                                     | Keine Blockade parlamentarischer Mehrheitsfindung über Ukraine-Hilfen   |

Ergebnis eingetragen, aber mit Ja = 0, weshalb sie weiter in der Admin-Liste stehen. Ursache ist meist das Admin-Formular: Ändert man bei einem gespeicherten Ergebnis die Stimme einer Fraktion, bleiben deren alte Zahlen als Abweichler stehen, und die API rechnet die Fraktion auf 0. Beim Korrigieren also die Zahlen der Fraktionen auf 0 setzen. Bei 311945 und 320810 fehlt außerdem die Gruppe BSW, die der Admin für WP 20 nicht kennt.

| Vorgang | abgestimmt am | Titel                                                                   |
| ------- | ------------- | ----------------------------------------------------------------------- |
| 273006  | 11.02.2021    | Friedensbemühungen im Jemen intensivieren                               |
| 284459  | 18.02.2022    | Explosion bei den Energiepreisen bekämpfen                              |
| 284457  | 16.03.2022    | Parlamentarischer Beirat für gleichwertige Lebensverhältnisse (CDU/CSU) |
| 304827  | 16.11.2023    | Industriestrompreis einführen, Stromsteuer abschaffen (Linke)           |
| 311945  | 17.10.2024    | Nein zur geplanten Krankenhausreform (BSW)                              |
| 320810  | 18.03.2025    | Nein zur Kriegstüchtigkeit (BSW)                                        |

253087 (Gesetzentwurf des Bundesrates, 02.07.2020) hat ebenfalls Ja = 0; das ist dort plausibel. 290871 (BEEG, Bundesrat) steht nur wegen des Status „Abgeschlossen“ in der Liste: Der Bundesrat hat den Entwurf nicht eingebracht, im Bundestag wurde nicht abgestimmt.

## Sonderfälle

- **254995** wurde am 07.11.2019 abgestimmt, in der Datenbank steht der 08.11.2019. Das Skript fasst den Vorgang nicht an, denn nach dem Löschen setzt der Import nur noch spätere Daten. Wer es korrigieren will, setzt `voteDate` direkt in Mongo; `sync-procedures` liest bei jedem Lauf alle Vorgänge und übernimmt es.
- **240240, 304682, 312314** stehen in der Löschliste, haben aber ein Ergebnis eingetragen (399/308/0, 416/279/39, 455/197/82), obwohl nicht in der Sache abgestimmt wurde. Das Skript entfernt nur das Datum; die Ergebnisse sollten im Admin entfernt werden.
- **312306** (Strom- und Energiesteuerrecht): Bei der namentlichen Schlussabstimmung am 18.10.2024 wurde die Beschlussunfähigkeit festgestellt, also gab es keinen Beschluss. Steht in der Löschliste.
- **Zusammengeführte Entwürfe** (284990/285168 Impfpflicht, 288705/288769 Suizidhilfe): Das Datum stimmt, weil der zusammengeführte Entwurf an dem Tag abgestimmt wurde. Unverändert.
- **Gesetze, die der Bundestag beschlossen hat** und die danach mit der Wahlperiode erledigt waren (300154, 302749, 309844, 310640): Datum stimmt, unverändert.

## Vorgehen und Grenzen

Für jeden Vorgang wurden in den Abstimmungsabsätzen der Protokolle die Drucksachennummern aus Historie und Dokumenten sowie der Titelanfang gesucht und getrennt, ob in der Sache oder nur über das Verfahren abgestimmt wurde (Überweisung, Zurückverweisung, Absetzung). Fälle ohne eindeutigen Treffer und alle Abweichungen wurden am Protokolltext von Hand geprüft. Die Zurückverweisungen vom Dezember 2024 sind nach dem Muster der Sammelabstimmungen zugeordnet und stichprobenartig geprüft.

## Löschliste (91)

| Vorgang | Datum in der DB | Protokoll | Grund                                                              | Titel                                                                            |
| ------- | --------------- | --------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| 237116  | 28.06.2018      | 19/42     | nur Überweisung an den Ausschuss, keine Sachabstimmung             | Unvereinbarkeit des Verordnungsentwurfs über die Festlegung von Durchführungsma… |
| 237127  | 28.06.2018      | 19/42     | nur Überweisung an den Ausschuss, keine Sachabstimmung             | zu dem Vorschlag für einen Beschluss des Rates über das Eigenmittelsystem der E… |
| 240240  | 11.10.2018      | 19/55     | nur Überweisung an den Ausschuss, keine Sachabstimmung             | Freihandelsabkommen mit Singapur fair nachverhandeln - Investitionsschutzabkomm… |
| 251735  | 12.12.2019      | 19/134    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Überleitung von Freizügigkeitsrechten in das Aufenthaltsrecht infolg… |
| 253395  | 19.12.2019      | 19/137    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Einführung und Verwendung eines Tierwohlkennzeichens (Tierwohlkennze… |
| 261972  | 14.05.2020      | 19/160    | Die AfD-Fraktion bat, den Antrag nicht zu behandeln                | Stärkung des Sozialstaates und Soforthilfen für Mieter und Wohnungswirtschaft    |
| 260947  | 06.05.2021      | 19/227    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Übertragung der Aufsicht über Finanzanlagenvermittler und Honorar-Fi… |
| 277676  | 24.06.2021      | 19/236    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Wirtschaftliche Perspektive eröffnen, Energieversorgung sichern - Ukraine zum P… |
| 254997  | 24.06.2021      | 19/236    | Tagesordnungspunkt abgesetzt                                       | Gesetz zum umfassenden Wirtschafts- und Handelsabkommen (CETA) vom 30. Oktober…  |
| 275934  | 25.06.2021      | 19/237    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Änderung des Tierschutzgesetzes - Tierschutzkontrollen an Tierkörpern |
| 297464  | 30.03.2023      | 20/94     | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz für einen besseren Schutz hinweisgebender Personen sowie zur Umsetzung d… |
| 304682  | 18.01.2024      | 20/147    | nur Überweisungen im vereinfachten Verfahren, keine Sachabstimmung | Gesetz zur Einführung einer Kindergrundsicherung                                 |
| 312306  | 18.10.2024      | 20/195    | Schlussabstimmung gescheitert: Beschlussunfähigkeit festgestellt   | Gesetz zur Modernisierung und zum Bürokratieabbau im Strom- und Energiesteuerre… |
| 312305  | 13.11.2024      | 20/199    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Umsetzung der Richtlinie (EU) 2017/541 zur Terrorismusbekämpfung      |
| 312312  | 13.11.2024      | 20/199    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Änderung des Gesetzes über Energiedienstleistungen und andere Effizi… |
| 312314  | 13.11.2024      | 20/199    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Einführung einer elektronischen Präsenzbeurkundung                    |
| 312436  | 13.11.2024      | 20/199    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Beschleunigung der Verfügbarkeit von Wasserstoff und zur Änderung we… |
| 311335  | 04.12.2024      | 20/202    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Beitritt zur europäischen Nuklearallianz                                         |
| 316288  | 04.12.2024      | 20/202    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Wohlstand statt Verzicht - Neuanfang wagen mit Kernenergie - Verlässliche, kost… |
| 316295  | 04.12.2024      | 20/202    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Moratorium für den Rückbau abgeschalteter Kernkraftwerke                         |
| 315336  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Kehrtwende in der Migrationspolitik jetzt einleiten - Maßnahmen zur sofortigen…  |
| 287338  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Änderung des Infektionsschutzgesetzes - Gesetz zur Erfassung der Her… |
| 287339  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Änderung des Infektionsschutzgesetzes - Gesetz zur Einführung einer…  |
| 292628  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Sozialstaatsmagnet sofort abstellen - Ende des Rechtskreiswechsels für Kriegsfl… |
| 292646  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Erweiterungsbau für das Bundeskanzleramt stoppen                                 |
| 293216  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Mindestlohnkommission stärken - Krisenfesten Mindestlohn gewährleisten           |
| 295355  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Aufhebung besonderer Schutzmaßnahmen zur Verhinderung der Verbreitun… |
| 295410  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Verhinderung der Einführung einer Impfpflicht durch Rechtsverordnung  |
| 295435  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Deutsche Identität verteidigen - Kulturpolitik grundsätzlich neu ausrichten      |
| 297556  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Bürokratieentlastung jetzt - Gaststätten- und Beherbergungsgewerbe stärken, Kle… |
| 297563  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Wirtschaft stärken - Nationales Raumfahrtgesetz für Deutschland                  |
| 298966  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Wirtschaftliche Zusammenarbeit mit Indien stärken - Entwicklungsleistungen für…  |
| 299326  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Verbot der Organisation "Letzte Generation"                                      |
| 299362  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Sojaimporte aus dem Ausland verringern - Heimischen Eiweißpflanzenanbau fördern  |
| 299380  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Konsequente Beendigung der Entwicklungszusammenarbeit in und mit Afghanistan -…  |
| 300704  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Wissenschaftliche Untersuchung der Parteizugehörigkeit und Funktionärstätigkeit… |
| 300734  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Die Restitution von Benin-Bronzen aus deutschen Museumssammlungen an Nigeria um… |
| 301549  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Bundesweite Hofübernahmeprämie für Junglandwirte einführen                       |
| 301629  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Zuwanderung muss sich für Deutschland lohnen - Stabile Sozialsysteme brauchen T… |
| 303464  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Partnerschaft mit den Visegrád-Staaten ausbauen - Abendländische Werte verteidi… |
| 303868  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Keine Ideologisierung der Bundesfilmförderung - Der Kunstfreiheit Geltung versc… |
| 304043  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Verhinderung von Falschmeldungen und zur Transparenz der Medienmacht… |
| 304858  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Änderung des Gesetzes zur Einführung eines Lobbyregisters für die In… |
| 307979  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Sozialstaat sichern - Bürgergeld für EU-Bürger und Drittstaatsangehörige begren… |
| 310756  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Kulturgut Fleisch schützen - Kennzeichnungspflicht für künstlichen Fleischersat… |
| 311913  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Forschungsverbünde zur DDR-Geschichte stärken - Forschungsförderung des Bundes…  |
| 312584  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Für eine vollumfängliche deutsch-indische Partnerschaft im 21. Jahrhundert       |
| 312597  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Berliner Bauakademie von Karl Friedrich Schinkel jetzt nach historischem Vorbil… |
| 313511  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Rehabilitierung von Personen, die aufgrund von Verstößen gegen Verha… |
| 313693  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Die Handlungsweise der polnischen Regierung im Hinblick auf die Einhaltung von…  |
| 315970  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Arbeitsplätze in der deutschen Automobilindustrie schützen - Den Verbrennungsmo… |
| 315972  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Die Geschichte der Speziallager in der Sowjetischen Besatzungszone weiterhin au… |
| 316605  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Würdige Beisetzung auch von deutschen Gefallenen der Zeit vor den Weltkriegen    |
| 312394  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Verbrenner-Aus stoppen - Zukunft der deutschen Automobilindustrie sichern - Arb… |
| 312887  | 05.12.2024      | 20/203    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Technologieoffener Klimaschutz im Straßenverkehr - Kein Verbot des klimaneutral… |
| 305964  | 18.12.2024      | 20/206    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Berufstätige Pendler sofort entlasten - Entfernungspauschalen für Kraftfahrzeug… |
| 284437  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Für bezahlbares Bauen und Wohnen - Neue Deutsche Wohnungsnot stoppen             |
| 290752  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Vom Land der Mieter zum Land der Eigentümer                                      |
| 292263  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Energieversorgung gewährleisten - Nord Stream reparieren, öffnen, sichern        |
| 293189  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Der Mittelstand ist systemrelevant - Regierungspolitik angesichts aktueller Kri… |
| 294439  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Mitteldeutsche Ölversorgung gewährleisten - Für die Raffinerie PCK Schwedt Voll… |
| 295825  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Einführung eines Internationalen Tages gegen die Christenverfolgung              |
| 296251  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Verhältnismäßigkeit bei der Regulierung kleiner und mittlerer Unternehmen herst… |
| 296945  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Folgen von Massenmigration, Wohnungsnot und Stadt-Land-Flucht bewältigen         |
| 299924  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Städte und Gemeinden vor Wohnungsnot schützen - Vetorecht bei Zwangszuweisungen… |
| 299957  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Moratorium der Klimaschutzpolitik und des Übereinkommens von Paris               |
| 301051  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Funktionsfähigkeit der Institutssicherungssysteme bewahren und Vergemeinschaftu… |
| 301057  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Wärmewende stoppen - Die sichere, lückenlose und bezahlbare Energieversorgung g… |
| 301466  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Gesetz zur Neufassung des Gesetzes zur Beschleunigung von Beschaffungsmaßnahmen… |
| 301540  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Urlaubsgebiete schützen - Energieversorgung sichern                              |
| 303874  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Freiheit statt Ideologie - Aufkündigung aller internationalen Klimavereinbarung… |
| 304467  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Angesichts des Terrorangriffs der Hamas auf Israel - Mittelvergabe an das Hilfs… |
| 304469  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Erziehung von Kindern in den palästinensischen Gebieten zum Terrorismus verurte… |
| 306396  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Abschaffung der CO2-Bepreisung statt Erhöhung zum 1. Januar 2024                 |
| 308037  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Identität und baukulturelles Erbe deutscher Städte bewahren - Raum- und Gestalt… |
| 309030  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Vom dänischen Umgang mit Parallelgesellschaften lernen - Strategische Wende in…  |
| 312865  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Einführung einer gesetzlichen Haftpflichtversicherung für die Binnenschifffahrt  |
| 312893  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Deutsche Rüstungsunternehmen am höheren Rüstungsetat beteiligen - Rüstungsindus… |
| 312972  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Internationale Wettbewerbsfähigkeit deutscher Rüstungsgüter erhöhen - Für eine…  |
| 313710  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Christenverfolgung in Afghanistan ächten - Druck auf das Talibanregime erhöhen   |
| 316289  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Verbesserung der Rahmenbedingungen für deutsche Vertreter in internationalen no… |
| 310876  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Zukunft, mitbestimmt - Demokratie braucht starke betriebliche Mitbestimmung      |
| 310877  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Zukunft, mitbestimmt - Transformation braucht starke betriebliche Mitbestimmung  |
| 310878  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Zukunft, mitbestimmt - Betriebliche Mitbestimmung braucht Betriebsräte           |
| 311937  | 19.12.2024      | 20/207    | nur Zurückverweisung an den Ausschuss, keine Sachabstimmung        | Aktionsplan zur Stärkung der Tarifbindung - Für gute Arbeitsbedingungen und höh… |
| 314980  | 20.12.2024      | 20/208    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Modernisierung der Arbeitslosenversicherung und Arbeitsförderung (SG… |
| 314884  | 30.01.2025      | 20/210    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Stärkung der Öffentlichen Gesundheit                                  |
| 314977  | 30.01.2025      | 20/210    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Umsetzung der Richtlinie (EU) 2022/2464 des Europäischen Parlaments…  |
| 314986  | 30.01.2025      | 20/210    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz zur Umsetzung der Richtlinie (EU) 2023/2413 in den Bereichen Windenergie… |
| 315277  | 30.01.2025      | 20/210    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Gesetz über die Feststellung eines Nachtrags zum Bundeshaushaltsplan für das Ha… |
| 318701  | 31.01.2025      | 20/211    | keine Abstimmung im Plenarprotokoll dieses Tages                   | Unterlassung von Informationen mit bewerbendem Charakter zu Pubertätsblocker- u… |
