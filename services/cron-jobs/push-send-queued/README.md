# push-send-queued

Verschickt die Push-Nachrichten aus der Warteschlange (`pushnotifications`). Läuft als CronJob
jede Minute von 8 bis 20 Uhr. iOS-Tokens gehen direkt an Apple (APNs), Android-Tokens an Firebase
Cloud Messaging (FCM).

Push ist **Opt-in**: Die App meldet ein Token erst an, wenn die Nutzerin oder der Nutzer Push in der
App einschaltet, und löscht es beim Ausschalten wieder (API: `addToken`, `removeToken`).

## Woher die Pushes kommen

| Art | Job | Wann |
|---|---|---|
| Offizielles Ergebnis (`outcome`) | `sync-procedures` (`queuePushsOutcome`) | wenn ein verfolgter Vorgang ein Ergebnis bekommt |
| Sitzungswoche (`conferenceWeek`) | `queue-pushs-conference-week` | sonntags vor einer Sitzungswoche |
| Diese Woche abstimmen (`conferenceWeekVote`) | `queue-pushs-vote-conference-week` | in der Sitzungswoche einmal am Tag |
| Top 100 (`top100`) | `queue-pushs-vote-top-100` | außerhalb der Sitzungswoche einmal am Tag |

Alle Arten verlangen `notificationSettings.enabled` und den jeweiligen Schalter. Neue Geräte haben
alles ausgeschaltet. Die beiden Abstimm-Erinnerungen gehen nur an Geräte mit verifizierter Nummer
und nie zu einem Vorgang, über den dort schon abgestimmt wurde. Das Ergebnis geht je Vorgang und
Token nur einmal raus, auch wenn sich das Ergebnis später noch ändert.

## Was verschickt wird

- Titel und Text der Nachricht.
- Als App-Daten nur `category` und, wenn es genau einen Vorgang gibt, `procedureId`. Die App öffnet
  damit den Vorgang oder die Sitzungswoche.
- Die App-Daten liegen unter `body`, weil expo-notifications sie dort erwartet: bei APNs als Objekt,
  bei FCM als JSON-Text. Android nutzt den Kanal `default`, den die App anlegt.
- Titel und Text laufen über Apple bzw. Google. Deshalb hat das Ergebnis für alle denselben Titel
  („Offizielles Ergebnis zur Abstimmung“), ob jemand abgestimmt hat oder nicht.
- Wer welchen Push bekommt, verrät Apple bzw. Google etwas: Ein Ergebnis bekommt nur, wer über den
  Vorgang abgestimmt hat oder ihm folgt (welches von beiden, bleibt offen). Eine Abstimm-Erinnerung
  bekommt nur, wer verifiziert ist und dort noch nicht abgestimmt hat. Wie jemand abgestimmt hat,
  steht in keinem Push. So entschieden am 17.12.2026, mit einem Vermerk in der
  Datenschutzerklärung (Ziffer 13); wer das ändert, muss den Vermerk anpassen.

## Tokens

- **Gelöscht** wird ein Token, wenn der Anbieter es für ungültig erklärt: APNs `Unregistered`,
  FCM `messaging/registration-token-not-registered`. Seine Einträge in der Warteschlange gehen mit.
- **Nur gelöscht, wenn derselbe Anbieter im selben Lauf einen anderen Push angenommen hat:**
  APNs `BadDeviceToken` und `DeviceTokenNotForTopic`, FCM `messaging/invalid-registration-token`.
  Ein falscher Schlüssel, ein falsches Topic oder das falsche APNs-Gateway liefern diese Antworten
  für alle Tokens. Ohne diese Regel würde eine Fehlkonfiguration alle Tokens löschen.
- **Alle anderen Fehler** (Netz, Kontingent, fehlende Konfiguration) lassen das Token stehen. Der
  Eintrag wird mit `failure` als erledigt markiert und nicht wiederholt.
- Im Log stehen nur Zahlen und Fehlercodes, keine Tokens und keine Titel.

## Warteschlange

- Einträge, die nicht innerhalb von `PUSH_MAX_AGE_HOURS` (Standard 24) verschickt wurden, verwirft
  der Job. Ein Rückstau, etwa nach einer Pause, geht also nie gesammelt raus.
- Ein TTL-Index löscht jeden Eintrag 35 Tage nach seinem Zeitpunkt. So lange brauchen die Jobs die
  Einträge, um denselben Vorgang nicht zu wiederholen (Abstimmen: eine Woche, Top 100: ein Monat).
- `cleanup-push-queue` löscht verschickte Sitzungswochen-Einträge sofort und unverschickte Einträge
  nach einem Tag. Verschickte Ergebnis-Einträge bleiben bis zum TTL, damit dasselbe Ergebnis nicht
  noch einmal rausgeht.

## Konfiguration

| Variable | Pflicht | Bedeutung |
|---|---|---|
| `DB_URL` | ja | MongoDB |
| `APPLE_APN_KEY` | für iOS | Inhalt der `.p8`-Datei (Zeilenumbrüche als `\n` erlaubt) |
| `APPLE_APN_KEY_ID` | für iOS | Key ID des Schlüssels |
| `APPLE_TEAMID` | für iOS | Team ID des Apple-Entwicklerkontos |
| `APN_TOPIC` | für iOS | Bundle ID der App-Variante dieser Umgebung |
| `APNS_PRODUCTION` | nein | `false` nur für Entwicklungs-Builds (Sandbox). TestFlight und App Store nutzen das Produktions-Gateway. |
| `SERVICE_ACCOUNT_CLIENT_EMAIL`, `SERVICE_ACCOUNT_PRIVATE_KEY`, `SERVICE_ACCOUNT_PROJECT_ID` | für Android | Firebase-Dienstkonto mit Recht auf Cloud Messaging |
| `CRON_SEND_QUED_PUSHS_LIMIT` | nein | Höchstzahl je Lauf, Standard 1000 |
| `PUSH_MAX_AGE_HOURS` | nein | Standard 24 |

Fehlt die Konfiguration für einen Anbieter, schlagen dessen Pushes mit `apns/not-configured` bzw.
`fcm/not-configured` fehl. Tokens bleiben dabei unberührt.

## Neustart

Push war bis März 2025 Opt-out und ist seitdem abgeschaltet. Die Reihenfolge ist wichtig: Bis die
neue API läuft, speichert die alte jedes Token, das eine alte App-Version schickt, und legt neue
Geräte mit eingeschaltetem Push an.

1. **API** mit `addToken`/`removeToken` ausrollen. Ab dann nimmt sie Tokens und das Einschalten nur
   von App-Versionen nach 1.5.13 an, und neue Geräte starten mit allem aus.
2. **Daten zurücksetzen**, bevor die neue App-Version erscheint. Das Skript löscht alle alten Tokens
   und die ganze Warteschlange und setzt bei allen Geräten alle Schalter und Glocken auf „aus“:
   ```sh
   mongosh "$DB_URL" --quiet --file scripts/reset-push-data.js            # nur zählen
   APPLY=1 mongosh "$DB_URL" --quiet --file scripts/reset-push-data.js    # ausführen
   ```
   Den alten Index `time_-1` auf `pushnotifications` braucht danach niemand mehr; der TTL-Index
   `time_1` entsteht beim ersten Start eines Jobs.
3. **Secrets** für APNs und FCM anlegen (siehe oben).
4. **Images** aus diesem Stand für alle Push-Jobs ausrollen: `push-send-queued`,
   `queue-pushs-conference-week`, `queue-pushs-vote-conference-week`, `queue-pushs-vote-top-100`,
   `cleanup-push-queue` und `sync-procedures` (Ergebnis-Push). Die alten Images fragen die
   20. Wahlperiode ab, löschen verschickte Erinnerungen und schicken zum Ergebnis noch einen eigenen
   Titel an Abstimmende.
5. **App** veröffentlichen.
6. **CronJobs einschalten:** `push-send-queued`, danach die Warteschlangen-Jobs.

Tokens, die alte Installationen mit `os: fcm` gespeichert haben, verschickt der Job nie; er löscht sie.

Getestet gegen eine lokale MongoDB: alle Warteschlangen-Jobs, `cleanup-push-queue`, der Versand
ohne Zugangsdaten (Tokens bleiben, Einträge mit `failure`) und das Skript (Probelauf, dann
Ausführung). Die Anbieter selbst lassen sich nur mit echten Schlüsseln testen.
