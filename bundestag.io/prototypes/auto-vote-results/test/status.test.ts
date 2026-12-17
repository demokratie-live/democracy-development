import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitStatusLine, classify, itemsFor, collectStatusItems, type StatusItem } from '../src/status.ts';

const item = (text: string, procedureIds: string[] = []): StatusItem => ({
  text,
  session: 1,
  date: '2025-06-26',
  top: 'TOP 1',
  procedureIds,
});

test('Statuszeile in Entscheidungen zerlegen, "Reden zu Protokoll" entfernen', () => {
  assert.deepEqual(
    splitStatusLine(
      'Reden zu Protokoll: Gesetzentwurf 21/100 (Beschlussempfehlung 21/200: Gesetzentwurf annehmen) angenommen Entschließungsantrag 21/300 abgelehnt',
    ),
    [
      'Gesetzentwurf 21/100 (Beschlussempfehlung 21/200: Gesetzentwurf annehmen) angenommen',
      'Entschließungsantrag 21/300 abgelehnt',
    ],
  );
});

test('Beschlussempfehlung "ablehnen" angenommen: Antrag abgelehnt', () => {
  const d = classify(item('Beschlussempfehlung 21/200 Buchstabe c (Antrag 21/100 ablehnen) angenommen'));
  assert.equal(d.art, 'SACH');
  assert.equal(d.votedOn, 'BE');
  assert.equal(d.beNumber, '21/200');
  assert.equal(d.buchstabe, 'c');
  assert.equal(d.recommendation, 'ABLEHNEN');
  assert.equal(d.outcome, 'ANGENOMMEN');
  assert.equal(d.mainOutcome, 'ABGELEHNT');
});

test('Abstimmung über den Gesetzentwurf selbst', () => {
  const d = classify(item('Gesetzentwurf 21/100 (Beschlussempfehlung 21/200: Gesetzentwurf annehmen) angenommen'));
  assert.equal(d.art, 'SACH');
  assert.equal(d.votedOn, 'MAIN');
  assert.equal(d.mainOutcome, 'ANGENOMMEN');
});

test('Überweisung, Erledigung und namentliche Abstimmung sind keine Sachabstimmung', () => {
  assert.equal(classify(item('Überweisung 21/100 beschlossen')).art, 'UEBERWEISUNG');
  assert.equal(
    classify(item('Beschlussempfehlung 21/200 (Antrag 21/100 für erledigt erklären) angenommen')).art,
    'ERLEDIGT',
  );
  assert.equal(classify(item('Gesetzentwurf 21/100 in namentlicher Abstimmung angenommen')).art, 'NAMENTLICH');
});

test('Änderungsanträge "zu" einer Vorlage gehören nicht zum Vorgang', () => {
  const items = [
    item('Änderungsantrag 21/500 zu 21/100 abgelehnt'),
    item('Entschließungsantrag 21/501 zu 21/100 abgelehnt'),
    item('Gesetzentwurf 21/100 angenommen'),
    item('Überweisung beschlossen', ['330036']),
  ];
  assert.deepEqual(
    itemsFor(items, '330036', ['21/100']).map((x) => x.text),
    ['Gesetzentwurf 21/100 angenommen', 'Überweisung beschlossen'],
  );
});

test('Statuszeilen aus WP 19/20 mit HTML-Links: Nummer der Beschlussempfehlung bleibt lesbar', () => {
  const [it] = collectStatusItems([
    {
      sessions: [
        {
          date: '2022-12-01T00:00:00.000Z',
          session: '73',
          tops: [
            {
              top: 'TOP 11',
              topic: [{ procedureIds: ['293229'] }],
              status: [
                {
                  line: 'Beschlussempfehlung <a href="https://dserver.bundestag.de/btd/20/047/2004727.pdf" title="Drucksache 20/4727">20/4727</a> Buchstabe c (Antrag <a href="https://dserver.bundestag.de/btd/20/043/2004314.pdf">20/4314</a> ablehnen) angenommen',
                },
              ],
            },
          ],
        },
      ],
    },
  ]);
  assert.equal(it.text, 'Beschlussempfehlung 20/4727 Buchstabe c (Antrag 20/4314 ablehnen) angenommen');
  assert.equal(it.session, 73);
  assert.equal(it.date, '2022-12-01');
  assert.equal(classify(it).beNumber, '20/4727');
});
