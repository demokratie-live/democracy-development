# donations – Betriebshandbuch

Eigener Dienst für Spenden aus der DEMOCRACY-App. Er nimmt **Einzel- und Dauerspenden** über Stripe
an (Karte, Apple Pay, Google Pay, SEPA-Lastschrift, je nach Zahlungsprofil) und hat bewusst keinen
eigenen Zustand: keine Datenbank, kein Mailversand, keine Verbindung zu anderen DEMOCRACY-Diensten.
Führendes System ist Stripe. Die Quittung verschickt Stripe an die angegebene E-Mail-Adresse.

|           |                                                                                                     |
| --------- | --------------------------------------------------------------------------------------------------- |
| Image     | `democracy/donations`                                                                               |
| Laufzeit  | Node 24 LTS, Fastify, läuft als Nutzer `1000`, Dateisystem schreibgeschützt (nur `/tmp` schreibbar) |
| Port      | `3000` (Variable `PORT`)                                                                            |
| Liveness  | `GET /healthz`                                                                                      |
| Readiness | `GET /readyz` (meldet `503`, sobald der Dienst herunterfährt)                                       |
| API       | unter `/donations/v1`, siehe 5.                                                                     |

Kubernetes-API-Zugriff braucht der Dienst nicht (`automountServiceAccountToken: false`).

## 1. Konfiguration

Alle Werte kommen aus Umgebungsvariablen. Vorlage: [`.env.example`](./.env.example).

| Variable                                                                                  | Pflicht    | Bedeutung                                                                                         |
| ----------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------- |
| `DONATIONS_ENABLED`                                                                       | –          | `true` schaltet Spenden ein. Alles andere: Kill-Switch (siehe 3.)                                 |
| `STRIPE_SECRET_KEY`                                                                       | bei `true` | Eingeschränkter Schlüssel `rk_…` (empfohlen, siehe 2.2) oder `sk_…`                               |
| `STRIPE_PUBLISHABLE_KEY`                                                                  | bei `true` | `pk_…`, gleicher Modus (test/live) wie der Secret Key                                             |
| `STRIPE_WEBHOOK_SECRET`                                                                   | mit Key    | Signing Secret des Webhook-Endpoints `whsec_…`                                                    |
| `STRIPE_PAYMENT_METHOD_CONFIGURATION_ID`                                                  | bei `true` | Zahlungsprofil `pmc_…`                                                                            |
| `DONATION_MONTHLY_ENABLED`                                                                | –          | `false` bietet nur Einzelspenden an (Standard `true`)                                             |
| `STRIPE_DONATION_PRODUCT_ID`                                                              | monatlich  | Produkt `prod_…`, zu dem die Preise der Dauerspenden gehören                                      |
| `STRIPE_PORTAL_CONFIGURATION_ID`                                                          | mit Key    | Kundenportal-Konfiguration `bpc_…`                                                                |
| `DONATIONS_PUBLIC_URL`                                                                    | mit Key    | Öffentliche Adresse ohne Pfad (`https://api.democracy-app.de`), für den Rücksprung aus dem Portal |
| `STRIPE_PORTAL_LOGIN_URL`                                                                 | –          | Login-Link des Kundenportals (siehe 2.6)                                                          |
| `DONATION_MIN_CENTS`, `DONATION_MAX_CENTS`                                                | –          | Betragsgrenzen in Cent (Standard 500 und 100000)                                                  |
| `DONATION_PRESETS_ONE_TIME`, `DONATION_PRESETS_MONTHLY`                                   | –          | Betragsvorschläge in Cent, kommagetrennt                                                          |
| `DONATION_DEFAULT_INTERVAL`                                                               | –          | Vorauswahl in der App: `monthly` (Standard) oder `one_time`                                       |
| `DONATION_FEE_*`                                                                          | –          | Gebührensätze für die freiwillige Gebührenübernahme                                               |
| `DONATION_BANK_*`                                                                         | –          | Bankverbindung für Überweisungen (wird in der App angezeigt)                                      |
| `DONATION_PRIVACY_URL`, `DONATION_NONPROFIT_PROOF_URL`, `DONATION_SIMPLIFIED_RECEIPT_URL` | –          | Rechtstexte                                                                                       |
| `DONATION_MERCHANT_DISPLAY_NAME`, `DONATION_RECEIPT_ORGANIZATION`                         | –          | Name im Zahlungsfenster und im Verwendungszweck                                                   |
| `DONATION_RATE_LIMIT_SALT`                                                                | –          | Salz für das Rate-Limit. Ohne Wert erzeugt der Dienst täglich ein zufälliges                      |

„mit Key“: Pflicht, sobald `STRIPE_SECRET_KEY` gesetzt ist, auch bei abgeschaltetem Dienst. Dann kann
es Dauerspenden geben, und Verwalten, Kündigen, Quittungen und Kundenportal müssen weiter funktionieren.
Ohne `STRIPE_SECRET_KEY` läuft der Dienst nur mit Kill-Switch.

**Fail fast:** Fehlt ein Pflichtwert oder ist irgendein Wert
ungültig (falsches Präfix, Test- und Live-Schlüssel gemischt, Beträge außerhalb der Grenzen),
startet der Dienst nicht. Er schreibt jedes Problem einzeln ins Log und endet mit Exit-Code 1.
Bei einem Rollout lässt Kubernetes dann die alten Pods weiterlaufen. Beim ersten Deploy oder nach
einem Neustart gibt es keine, dann ist `/donations` nicht erreichbar: Das Secret deshalb erst
anlegen, wenn alle Werte „mit Key“ in der ConfigMap stehen.

Secret Key und Webhook-Secret gehören in ein Kubernetes-Secret, die übrigen Werte in eine
ConfigMap. Ins Repo kommen keine echten Schlüssel.

**Proxy und Rate-Limit:** Der Dienst vertraut genau einem Proxy (dem Ingress) und nimmt die
Client-Adresse aus dessen `X-Forwarded-For`. Je Route, Client und 10 Minuten sind 30 Zahlungsversuche
bzw. 60 Verwaltungsaufrufe erlaubt. Der Zählerschlüssel ist ein SHA-256-Hash aus Salz und IP (IPv6 auf
das /56-Netz gekürzt). Die Zähler liegen nur im Speicher, je Pod: Mit zwei Pods kommt ein Client auf
bis zu doppelt so viele Versuche.

**Logs:** JSON-Zeilen auf stdout/stderr. Sie enthalten nur Stripe-IDs (`pi_…`, `sub_…`, `evt_…`),
Event-Typen und Fehlercodes. Keine IP, keine E-Mail-Adresse, keine Namen und keine Request-Bodies.
Fastify-Request-Logs sind abgeschaltet.

## 2. Stripe einrichten

Erst vollständig im **Testmodus**, dann identisch im Live-Modus. Das Konto teilt sich der Verein mit
DonorBox. Kontoweite Einstellungen (Standard-API-Version, Branding, E-Mail-Einstellungen, Radar)
deshalb nicht nebenbei ändern, sie gelten auch für DonorBox.

### 2.1 Zahlungsprofil

Dashboard → Einstellungen → Zahlungen → Zahlungsmethoden: Die ID `pmc_…` kommt in
`STRIPE_PAYMENT_METHOD_CONFIGURATION_ID`. Es muss das **Standardprofil** des Kontos sein: Das
Zahlungsfenster der App und die Abos von Stripe nutzen immer das Standardprofil. Weicht das hier
eingetragene ab, bietet die App Zahlungsarten an, die der Dienst dann ablehnt.

- Karten, Apple Pay, Google Pay und SEPA-Lastschrift an.
- PayPal nach Bedarf (PayPal-Geschäftskonto über Stripe verknüpfen).
- Klarna, Link, Giropay und Sofort aus, sonst erscheinen sie in der App.

### 2.2 Eingeschränkter API-Schlüssel

Dashboard → Entwickler → API-Schlüssel → „Eingeschränkten Schlüssel erstellen“, Name
`democracy donations`:

| Ressource           | Recht     | wofür                                                     |
| ------------------- | --------- | --------------------------------------------------------- |
| Customers           | Schreiben | Spender:in finden oder anlegen                            |
| PaymentIntents      | Schreiben | Einzelspende anlegen, Herkunft an Abo-Zahlungen eintragen |
| PaymentMethods      | Lesen     | Zahlungsart anzeigen, Herkunft von Mandaten bestimmen     |
| Mandates            | Lesen     | Hinweis bei beendeten SEPA-Mandaten                       |
| Charges and Refunds | Schreiben | Dauerspenden: Quittung auslösen (`receipt_email`)         |
| Subscriptions       | Schreiben | Dauerspenden: anlegen, Betrag ändern, kündigen            |
| Prices, Products    | Schreiben | Dauerspenden: der Preis entsteht zusammen mit dem Abo     |
| Invoices            | Lesen     | Dauerspenden: erste Rechnung und Zahlungsstatus           |
| Customer portal     | Schreiben | Dauerspenden: Zahlungsart ändern und Belege im Portal     |

Der Schlüssel `rk_…` kommt in `STRIPE_SECRET_KEY`. „Charges and Refunds“ erlaubt technisch auch
Erstattungen. Stripe bietet das nicht getrennt an, der Dienst erstattet nichts.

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
invoice.paid
invoice.payment_failed
customer.subscription.deleted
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
  oder auf einem anderen Replica kann ein Duplikat durchrutschen. Das bleibt folgenlos: Trägt eine
  Abbuchung schon eine Quittungsadresse, fasst der Dienst sie nicht erneut an. Das Anlegen der Zahlung
  ist über den `Idempotency-Key` der App abgesichert.
- **Dauerspenden:** Nach `invoice.paid` trägt er an der Abbuchung die E-Mail-Adresse, den
  Verwendungszweck und die Herkunft ein (siehe 2.4). Schlägt das fehl, antwortet er mit `500` und
  Stripe stellt das Event erneut zu.
- **Hinweise für den Kassenwart** schreibt er als `warn` ins Log, für das ganze Konto (auch
  DonorBox), mit Herkunft „app“ oder „andere“:

  - `Zahlung erstattet` (`charge.refunded`)
  - `Rückbuchung/Widerspruch eingegangen` (`charge.dispute.created`), im Dashboard prüfen
  - `SEPA-Mandat nicht mehr gültig` (`mandate.updated`, nur wiederverwendbare Mandate)
  - `Lastschrift einer Einzelspende gescheitert` (`payment_intent.payment_failed` bei SEPA)
  - `Abbuchung einer Dauerspende fehlgeschlagen` (`invoice.payment_failed`), Stripe versucht es erneut

  Den eigentlichen Alarm liefern Stripes E-Mail-Benachrichtigungen an den Vorstand.

Lokal braucht es keinen Dashboard-Endpoint:

```bash
stripe listen --forward-to localhost:3000/donations/v1/stripe-webhook
```

`stripe listen --print-secret` liefert das passende `whsec_…`. Kommen die Events in einer anderen
API-Version als der gepinnten, lehnt der Dienst sie ab. Dann einen Dashboard-Endpoint im
Testmodus verwenden.

### 2.4 Quittungen

**Einzelspende:** Gibt die Spender:in eine E-Mail-Adresse an, setzt der Dienst `receipt_email` am
PaymentIntent.

**Dauerspende:** Die Zahlungen legt Stripe selbst an, ohne Quittungsadresse. Der Dienst trägt sie nach
jeder Abbuchung an der Charge nach, daraufhin verschickt Stripe die Quittung. Ohne funktionierenden
Webhook gibt es also keine Quittungen für Dauerspenden.

- **Live:** Stripe verschickt die Quittung dann unabhängig von der kontoweiten Einstellung für
  E-Mail-Quittungen. Diese Einstellung bleibt deshalb unverändert (sie gilt auch für DonorBox).
- **SEPA:** Die Quittung kommt erst, wenn die Lastschrift erfolgreich ist, also nach einigen Tagen.
- **Testmodus:** Stripe verschickt keine automatischen Quittungen. Zum Ansehen im Dashboard an der
  Zahlung „Beleg senden“ wählen.
- **Ohne E-Mail-Adresse** gibt es keine Quittung, auch nicht bei SEPA. Das Log vermerkt es.

Text, Logo und Farben der Quittung kommen aus dem Branding des Kontos. Ist „Erfolgreiche Zahlungen“ in
den E-Mail-Einstellungen des Kontos an, verschickt Stripe für Dauerspenden zusätzlich eigene Belege.
Vor dem Start prüfen, sonst kommen zwei Mails.

### 2.5 Radar

Hauptschutz gegen Card-Testing ist Stripe Radar, das Rate-Limit des Dienstes ergänzt ihn nur.

### 2.6 Dauerspenden

- **Produkt** „Monatliche Spende an DEMOCRACY“ anlegen (ohne Preis, den legt der Dienst je Abo an). Der
  Name steht auf der Quittung. Die ID `prod_…` kommt in `STRIPE_DONATION_PRODUCT_ID`.
- **Kundenportal:** eine eigene Konfiguration für die App anlegen (Zahlungsart ändern, Rechnungen,
  kündigen zum Periodenende, kein Tarifwechsel). Die ID `bpc_…` kommt in
  `STRIPE_PORTAL_CONFIGURATION_ID`. Die Standardkonfiguration teilt sich das Konto mit DonorBox.
- **Login-Link** im Kundenportal aktivieren und in `STRIPE_PORTAL_LOGIN_URL` eintragen. Darüber verwalten
  Spender:innen ihre Dauerspende nach einem Gerätewechsel. Derselbe Link gehört auf die Website.
- **Billing → Abos und E-Mails:** Was nach mehreren fehlgeschlagenen Abbuchungen passiert, gilt
  kontoweit, also auch für DonorBox.

## 3. Abschalten

| Ziel                            | Vorgehen                                                                                                                                                                                               | Wirkung                                                                                                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spenden vorübergehend aussetzen | `DONATIONS_ENABLED=false` setzen, Pods neu starten                                                                                                                                                     | `GET /config` meldet `enabled: false` und keinen Publishable Key. Die App zeigt nur die Bankverbindung. Neue Spenden bekommen `503 donations_disabled`. Der Webhook läuft weiter, und bestehende Dauerspenden lassen sich weiter verwalten und kündigen. |
| Nur Dauerspenden aussetzen      | `DONATION_MONTHLY_ENABLED=false` setzen, Pods neu starten                                                                                                                                              | `GET /config` meldet `monthlyEnabled: false`, die App bietet nur Einzelspenden an. Bestehende Dauerspenden laufen weiter und bleiben kündbar.                                                                                                            |
| Dienst ganz stoppen             | `kubectl scale deployment/donations-depl --replicas=0`; hält nur bis zum nächsten Deploy der Stage. Dauerhaft im infrastructure-Repo: production-Component `overlays/production/donations` ausschalten | Die App erreicht den Dienst nicht und bietet keine In-App-Spende an. Laufende Dauerspenden bucht Stripe weiter ab, kündigen geht dann nur über den Login-Link. Stripe wiederholt Webhooks bis zu drei Tage lang.                                         |
| Schlüssel kompromittiert        | Schlüssel im Stripe-Dashboard rollen, Secret tauschen, Pods neu starten                                                                                                                                | Alte Schlüssel sind sofort ungültig.                                                                                                                                                                                                                     |
| Webhook stilllegen              | Endpoint im Dashboard deaktivieren                                                                                                                                                                     | Keine Kassenwart-Hinweise mehr im Log und keine Quittungen für Dauerspenden. Zahlungen funktionieren weiter.                                                                                                                                             |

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

Legt über den laufenden Dienst echte Spenden im Testmodus an (Karte und SEPA, einmalig und monatlich),
bestätigt sie wie die App, verwaltet und kündigt sie und spielt die Ergebnisse als signierte Webhooks
zurück. Der Dienst nutzt dabei seinen eingeschränkten Schlüssel, der Lauf prüft also auch die Rechte aus
2.2. Mit einem Live-Schlüssel bricht er sofort ab.

```bash
STRIPE_SECRET_KEY=rk_test_… STRIPE_PUBLISHABLE_KEY=pk_test_… \
STRIPE_PAYMENT_METHOD_CONFIGURATION_ID=pmc_… STRIPE_DONATION_PRODUCT_ID=prod_… \
STRIPE_PORTAL_CONFIGURATION_ID=bpc_… pnpm --filter donations test:e2e
```

Der Test „Folgemonat“ dreht eine Stripe-Testuhr vor und läuft nur, wenn zusätzlich
`E2E_STRIPE_SECRET_KEY` gesetzt ist: ein Testschlüssel, der Customers, Subscriptions und Test Clocks
schreiben darf.

Die Testzahlungen bleiben im Stripe-Testmodus sichtbar (E-Mail `e2e-spende@example.org`).

## 5. API

Basis `/donations/v1`, JSON, Beträge in ganzen Cent (EUR). Fehler haben die Form
`{ "error": { "code", "message" } }`, die Meldung ist deutsch und darf in der App stehen.

| Endpunkt                       | Zweck                                                                                                                              | Header              |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `GET /config`                  | Öffentliche Konfiguration für die App                                                                                              | –                   |
| `POST /one-time`               | Einzelspende: PaymentIntent anlegen                                                                                                | Idempotency-Key     |
| `POST /monthly`                | Dauerspende: Customer und Subscription anlegen                                                                                     | DonorKey, Idem.-Key |
| `GET /monthly`                 | Stand der Dauerspende                                                                                                              | DonorKey            |
| `PATCH /monthly`               | Betrag ab der nächsten Abbuchung ändern                                                                                            | DonorKey, Idem.-Key |
| `DELETE /monthly`              | Kündigen: zum Ende des bezahlten Monats, unbezahlte sofort                                                                         | DonorKey            |
| `POST /monthly/portal-session` | Link ins Stripe-Kundenportal                                                                                                       | DonorKey            |
| `GET /monthly/portal-return`   | Rücksprung aus dem Portal: Weiterleitung auf `democracy://donate/manage` (der „Zurück“-Link des Portals folgt keinen App-Schemata) | –                   |
| `POST /stripe-webhook`         | Nur für Stripe                                                                                                                     | Stripe-Signature    |

### Dauerspenden ohne Datenbank

Die App erzeugt einen geheimen Spender-Schlüssel (32 Zufallsbytes) und behält ihn zusammen mit der
Abo-Nummer im Schlüsselbund des Geräts. Sie schickt beides mit:

```
Authorization: DonorKey <base64url, 43 Zeichen>
Donation-Subscription: sub_…
```

Bei Stripe liegt nur der SHA-256-Hash des Schlüssels, in den Metadaten des Abos (`key_hash`). Der Dienst
holt das Abo bei jedem Aufruf dort und vergleicht den Hash. Passt er nicht, antwortet er mit
`404 not_found`, genau wie bei einer unbekannten Abo-Nummer.

- Beim Anlegen schickt die App die zuletzt bekannte Abo-Nummer mit. Läuft diese Dauerspende noch, kommt
  `409 subscription_exists`, ebenso wenn beim selben Customer eine andere mit demselben Schlüssel läuft.
  Eine unbezahlte wird ersetzt, eine gekündigte endet, sobald die neue steht.
- Ist die erste Zahlung einer unbezahlten Dauerspende schon unterwegs (Lastschrift `processing`), wird
  sie weder ersetzt noch beendet: `409 payment_in_progress`. Sonst ginge die Zahlung an ein totes Abo.
- `expectedChargedAmountCents` (der in der App angezeigte Gesamtbetrag) ist bei `POST /one-time`,
  `POST /monthly` und `PATCH /monthly` Pflicht. Weicht der Betrag nach den aktuellen Gebührensätzen ab,
  kommt `409 amount_changed`, bevor Stripe etwas anlegt.
- Die Sperre gilt je Gerät. Wer auf zwei Geräten spendet, hat zwei Dauerspenden.
- Ist der Schlüssel verloren (Gerätewechsel), bleibt der Login-Link des Kundenportals.
- Ein bestehender Customer wird nie über die E-Mail-Adresse übernommen. Die Adresse ist unbestätigt, und
  der Schlüssel öffnet das Kundenportal.
