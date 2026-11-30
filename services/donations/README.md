# donations – Betriebshandbuch

Eigener Dienst für Spenden aus der DEMOCRACY-App. Er nimmt **Einzelspenden** über Stripe an
(Karte, Apple Pay, Google Pay, SEPA-Lastschrift, je nach Zahlungsprofil) und hat bewusst keinen
eigenen Zustand: keine Datenbank, kein Mailversand, keine Verbindung zu anderen DEMOCRACY-Diensten.
Führendes System ist Stripe. Die Quittung verschickt Stripe an die angegebene E-Mail-Adresse.

Dauerspenden gibt es in diesem Dienst noch nicht: `GET /config` meldet `monthlyEnabled: false`,
die `/monthly`-Routen antworten mit `404`.

|           |                                                                                                     |
| --------- | --------------------------------------------------------------------------------------------------- |
| Image     | `democracy/donations`                                                                               |
| Laufzeit  | Node 24 LTS, Fastify, läuft als Nutzer `1000`, Dateisystem schreibgeschützt (nur `/tmp` schreibbar) |
| Port      | `3000` (Variable `PORT`)                                                                            |
| Liveness  | `GET /healthz`                                                                                      |
| Readiness | `GET /readyz` (meldet `503`, sobald der Dienst herunterfährt)                                       |
| API       | `GET /donations/v1/config`, `POST /donations/v1/one-time`, `POST /donations/v1/stripe-webhook`      |

Kubernetes-API-Zugriff braucht der Dienst nicht (`automountServiceAccountToken: false`).

## 1. Konfiguration

Alle Werte kommen aus Umgebungsvariablen. Vorlage: [`.env.example`](./.env.example).

| Variable                                                                                  | Pflicht    | Bedeutung                                                                    |
| ----------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------- |
| `DONATIONS_ENABLED`                                                                       | –          | `true` schaltet Spenden ein. Alles andere: Kill-Switch (siehe 3.)            |
| `STRIPE_SECRET_KEY`                                                                       | bei `true` | Eingeschränkter Schlüssel `rk_…` (empfohlen, siehe 2.2) oder `sk_…`          |
| `STRIPE_PUBLISHABLE_KEY`                                                                  | bei `true` | `pk_…`, gleicher Modus (test/live) wie der Secret Key                        |
| `STRIPE_WEBHOOK_SECRET`                                                                   | bei `true` | Signing Secret des Webhook-Endpoints `whsec_…`                               |
| `STRIPE_PAYMENT_METHOD_CONFIGURATION_ID`                                                  | bei `true` | Zahlungsprofil `pmc_…`                                                       |
| `DONATION_MIN_CENTS`, `DONATION_MAX_CENTS`                                                | –          | Betragsgrenzen in Cent (Standard 500 und 100000)                             |
| `DONATION_PRESETS_ONE_TIME`                                                               | –          | Betragsvorschläge in Cent, kommagetrennt                                     |
| `DONATION_PRESETS_MONTHLY`                                                                | –          | Nur für die Form von `/config`, noch ohne Wirkung                            |
| `DONATION_DEFAULT_INTERVAL`                                                               | –          | Nur `one_time` erlaubt                                                       |
| `DONATION_FEE_*`                                                                          | –          | Gebührensätze für die freiwillige Gebührenübernahme                          |
| `DONATION_BANK_*`                                                                         | –          | Bankverbindung für Überweisungen (wird in der App angezeigt)                 |
| `DONATION_PRIVACY_URL`, `DONATION_NONPROFIT_PROOF_URL`, `DONATION_SIMPLIFIED_RECEIPT_URL` | –          | Rechtstexte                                                                  |
| `DONATION_MERCHANT_DISPLAY_NAME`, `DONATION_RECEIPT_ORGANIZATION`                         | –          | Name im Zahlungsfenster und im Verwendungszweck                              |
| `DONATION_RATE_LIMIT_SALT`                                                                | –          | Salz für das Rate-Limit. Ohne Wert erzeugt der Dienst täglich ein zufälliges |

**Fail fast:** Fehlt bei `DONATIONS_ENABLED=true` ein Pflichtwert oder ist irgendein Wert
ungültig (falsches Präfix, Test- und Live-Schlüssel gemischt, Beträge außerhalb der Grenzen),
startet der Dienst nicht. Er schreibt jedes Problem einzeln ins Log und endet mit Exit-Code 1.
Kubernetes lässt dann die alten Pods weiterlaufen.

Secret Key und Webhook-Secret gehören in ein Kubernetes-Secret, die übrigen Werte in eine
ConfigMap. Ins Repo kommen keine echten Schlüssel.

**Proxy und Rate-Limit:** Der Dienst vertraut genau einem Proxy (dem Ingress) und nimmt die
Client-Adresse aus dessen `X-Forwarded-For`. `POST /one-time` ist auf 30 Versuche je 10 Minuten und
Client begrenzt. Der Zählerschlüssel ist ein SHA-256-Hash aus Salz und IP (IPv6 auf das /56-Netz
gekürzt). Die Zähler liegen nur im Speicher, je Pod.

**Logs:** JSON-Zeilen auf stdout/stderr. Sie enthalten nur Stripe-IDs (`pi_…`, `evt_…`, `ch_…`),
Event-Typen und Fehlercodes. Keine IP, keine E-Mail-Adresse, keine Namen und keine Request-Bodies.
Fastify-Request-Logs sind abgeschaltet.

## 2. Stripe einrichten

Erst vollständig im **Testmodus**, dann identisch im Live-Modus. Das Konto teilt sich der Verein mit
DonorBox. Kontoweite Einstellungen (Standard-API-Version, Branding, E-Mail-Einstellungen, Radar)
deshalb nicht nebenbei ändern, sie gelten auch für DonorBox.

### 2.1 Zahlungsprofil

Dashboard → Einstellungen → Zahlungen → Zahlungsmethoden: ein eigenes Profil für die App anlegen,
die ID `pmc_…` kommt in `STRIPE_PAYMENT_METHOD_CONFIGURATION_ID`.

- Karten, Apple Pay, Google Pay und SEPA-Lastschrift an.
- PayPal nach Bedarf (PayPal-Geschäftskonto über Stripe verknüpfen).
- Klarna, Link, Giropay und Sofort aus, sonst erscheinen sie in der App.

### 2.2 Eingeschränkter API-Schlüssel

Dashboard → Entwickler → API-Schlüssel → „Eingeschränkten Schlüssel erstellen“, Name
`democracy donations`:

| Ressource      | Recht     | wofür                                     |
| -------------- | --------- | ----------------------------------------- |
| Customers      | Schreiben | Spender:in per E-Mail finden oder anlegen |
| PaymentIntents | Schreiben | Einzelspende anlegen                      |
| PaymentMethods | Lesen     | Herkunft von Mandaten bestimmen           |
| Mandates       | Lesen     | Hinweis bei beendeten SEPA-Mandaten       |

Der Schlüssel `rk_…` kommt in `STRIPE_SECRET_KEY`.

### 2.3 Webhook-Endpoint

> **API-Version:** Der Dienst ist auf `2026-10-28.endive` gepinnt (`src/stripe.ts`). Events in einer
> anderen Version lehnt er mit `400` ab und loggt „falsche Stripe-API-Version“. Stripe wiederholt
> solche Events in derselben Version, sie sind dann verloren. Den Endpoint deshalb **vor** dem
> Einschalten mit genau dieser Version anlegen. Die Standard-Version des Kontos nicht ändern
> (DonorBox).

Dashboard → Entwickler → Webhooks → Endpoint hinzufügen:

- URL: `https://<host>/donations/v1/stripe-webhook`
- API-Version: `2026-10-28.endive`
- Events:

```
payment_intent.succeeded
payment_intent.payment_failed
charge.refunded
charge.dispute.created
mandate.updated
```

Das Signing Secret kommt in `STRIPE_WEBHOOK_SECRET`. Den Endpoint erst anlegen, wenn der Dienst
unter der URL erreichbar ist. Sonst deaktiviert Stripe ihn nach wiederholten Fehlzustellungen.

Was der Webhook tut:

- Er prüft die Signatur. Ungültige Anfragen bekommen `400` und landen nur als `info` im Log, ohne Alarm.
- Er verarbeitet nur Objekte mit `metadata.source = democracy-app`. Fremde Zahlungen (DonorBox)
  bestätigt er mit `200` und ignoriert sie.
- Doppelt zugestellte Events erkennt er an der Event-ID und verarbeitet sie nicht erneut. Das
  Gedächtnis dafür liegt im Speicher des Pods (drei Tage, begrenzte Anzahl). Nach einem Neustart
  oder auf einem anderen Replica kann ein Duplikat durchrutschen. Das bleibt folgenlos, denn die
  Handler schreiben nur Log-Einträge. Die Quittung verschickt Stripe genau einmal, das Anlegen der
  Zahlung ist über den `Idempotency-Key` der App abgesichert.
- **Hinweise für den Kassenwart** schreibt er als `warn` ins Log, für das ganze Konto (auch
  DonorBox), mit Herkunft „app“ oder „andere“:

  - `Zahlung erstattet` (`charge.refunded`)
  - `Rückbuchung/Widerspruch eingegangen` (`charge.dispute.created`), im Dashboard prüfen
  - `SEPA-Mandat nicht mehr gültig` (`mandate.updated`, nur wiederverwendbare Mandate)
  - `Lastschrift einer Einzelspende gescheitert` (`payment_intent.payment_failed` bei SEPA)

  Den eigentlichen Alarm liefern Stripes E-Mail-Benachrichtigungen an den Vorstand.

Lokal braucht es keinen Dashboard-Endpoint:

```bash
stripe listen --forward-to localhost:3000/donations/v1/stripe-webhook
```

`stripe listen --print-secret` liefert das passende `whsec_…`. Kommen die Events in einer anderen
API-Version als der gepinnten, lehnt der Dienst sie ab. Dann einen Dashboard-Endpoint im
Testmodus verwenden.

### 2.4 Quittungen

Gibt die Spender:in eine E-Mail-Adresse an, setzt der Dienst `receipt_email` am PaymentIntent.

- **Live:** Stripe verschickt die Quittung dann unabhängig von der kontoweiten Einstellung für
  E-Mail-Quittungen. Diese Einstellung bleibt deshalb unverändert (sie gilt auch für DonorBox).
- **SEPA:** Die Quittung kommt erst, wenn die Lastschrift erfolgreich ist, also nach einigen Tagen.
- **Testmodus:** Stripe verschickt keine automatischen Quittungen. Zum Ansehen im Dashboard an der
  Zahlung „Beleg senden“ wählen.
- **Ohne E-Mail-Adresse** gibt es keine Quittung, auch nicht bei SEPA. Das Log vermerkt es.

Text, Logo und Farben der Quittung kommen aus dem Branding des Kontos.

### 2.5 Radar

Hauptschutz gegen Card-Testing ist Stripe Radar, das Rate-Limit des Dienstes ergänzt ihn nur.

## 3. Abschalten

| Ziel                            | Vorgehen                                                                | Wirkung                                                                                                                                                                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spenden vorübergehend aussetzen | `DONATIONS_ENABLED=false` setzen, Pods neu starten                      | `GET /config` meldet `enabled: false` und keinen Publishable Key. Die App zeigt nur die Bankverbindung. `POST /one-time` antwortet `503 donations_disabled`. Der Webhook läuft weiter, damit späte SEPA-Ergebnisse und Kassenwart-Hinweise ankommen. |
| Dienst ganz stoppen             | Deployment auf 0 Replicas                                               | Die App erreicht den Dienst nicht und bietet keine In-App-Spende an. Stripe wiederholt Webhooks bis zu drei Tage lang.                                                                                                                               |
| Schlüssel kompromittiert        | Schlüssel im Stripe-Dashboard rollen, Secret tauschen, Pods neu starten | Alte Schlüssel sind sofort ungültig.                                                                                                                                                                                                                 |
| Webhook stilllegen              | Endpoint im Dashboard deaktivieren                                      | Keine Kassenwart-Hinweise mehr im Log. Zahlungen funktionieren weiter.                                                                                                                                                                               |

## 4. Entwicklung

```bash
pnpm --filter donations dev     # Build im Watch-Modus, Start mit Werten aus services/donations/.env
pnpm --filter donations test    # Unit-Tests
pnpm --filter donations lint    # Typprüfung
pnpm --filter donations build
```

Image lokal bauen und so starten, wie es im Cluster läuft:

```bash
docker build -f services/donations/Dockerfile -t donations:local .
docker run --rm --read-only --tmpfs /tmp --cap-drop ALL -p 3000:3000 donations:local
```

### E2E gegen die Stripe-Testumgebung

Legt über den laufenden Dienst echte Einzelspenden im Testmodus an (Karte und SEPA mit Test-IBAN),
bestätigt sie wie die App und spielt die Ergebnisse als signierte Webhooks zurück. Der Lauf braucht
einen Test-Secret-Key, der PaymentMethods anlegen darf. Der eingeschränkte Schlüssel des Dienstes
darf das nicht. Mit einem Live-Schlüssel bricht der Lauf sofort ab.

```bash
STRIPE_SECRET_KEY=sk_test_… STRIPE_PUBLISHABLE_KEY=pk_test_… \
STRIPE_PAYMENT_METHOD_CONFIGURATION_ID=pmc_… pnpm --filter donations test:e2e
```

Die Testzahlungen bleiben im Stripe-Testmodus sichtbar (E-Mail `e2e-spende@example.org`).
