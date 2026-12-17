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
alles ausgeschaltet.

## Was verschickt wird

- Titel und Text der Nachricht.
- Als App-Daten nur `category` und, wenn es genau einen Vorgang gibt, `procedureId`. Die App öffnet
  damit den Vorgang oder die Sitzungswoche.
- Die App-Daten liegen unter `body`, weil expo-notifications sie dort erwartet: bei APNs als Objekt,
  bei FCM als JSON-Text. Android nutzt den Kanal `default`, den die App anlegt.
- Titel und Text laufen über Apple bzw. Google. Deshalb hat das Ergebnis für alle denselben Titel
  („Offizielles Ergebnis zur Abstimmung“), ob jemand abgestimmt hat oder nicht.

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
- `cleanup-push-queue` löscht verschickte Sitzungswochen- und Ergebnis-Einträge sofort und
  unverschickte Einträge nach einem Tag.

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

Push war bis März 2025 Opt-out und ist seitdem abgeschaltet. Vor dem Neustart:

1. **Daten zurücksetzen**, bevor die neue App-Version Tokens anmelden kann. Das Skript löscht alle
   alten Tokens, die ganze Warteschlange und alle Schalter und Glocken:
   ```sh
   mongosh "$DB_URL" --quiet --file scripts/reset-push-data.js            # nur zählen
   APPLY=1 mongosh "$DB_URL" --quiet --file scripts/reset-push-data.js    # ausführen
   ```
   Den alten Index `time_-1` auf `pushnotifications` braucht danach niemand mehr; der TTL-Index
   `time_1` entsteht beim ersten Start eines Jobs.
2. **Secrets** für APNs und FCM anlegen (siehe oben).
3. **API** mit `addToken`/`removeToken` ausrollen, dann die **App** veröffentlichen.
4. **CronJobs einschalten:** `push-send-queued`, danach die Warteschlangen-Jobs.

Getestet gegen eine lokale MongoDB: alle Warteschlangen-Jobs, `cleanup-push-queue`, der Versand
ohne Zugangsdaten (Tokens bleiben, Einträge mit `failure`) und das Skript (Probelauf, dann
Ausführung). Die Anbieter selbst lassen sich nur mit echten Schlüsseln testen.
