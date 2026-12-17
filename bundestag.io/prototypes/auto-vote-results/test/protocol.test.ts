import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProtocol, findExcerpts, findFinalVote } from '../src/protocol.ts';

// stark gekürztes Protokoll im Aufbau der Bundestags-XML
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<dbtplenarprotokoll wahlperiode="21" sitzung-nr="7" sitzung-datum="26.06.2025">
<sitzungsverlauf>
<tagesordnungspunkt top-id="Tagesordnungspunkt 3">
<p klasse="T_NaS">Zweite und dritte Beratung des Gesetzentwurfs auf Drucksache 21/100</p>
<rede id="ID1"><p klasse="redner"><redner><name>Max Muster (AfD):</name></redner></p>
<p klasse="J_1">Wir lehnen den Gesetzentwurf auf Drucksache 21/100 ab.</p></rede>
<name>Präsidentin Julia Klöckner:</name>
<p klasse="J_1">Wir kommen zur Abstimmung über den Gesetzentwurf auf Drucksache 21/100. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, um das Handzeichen. – Das sind die Koalitionsfraktionen. Wer stimmt dagegen? – Die AfD. Wer enthält sich? – Grüne und Linke. Der Gesetzentwurf ist in zweiter Beratung angenommen.</p>
<kommentar>(Beifall bei der CDU/CSU)</kommentar>
<p klasse="J_1">Wir kommen zum Änderungsantrag auf Drucksache 21/150. Wer stimmt dafür? – Die AfD. Wer stimmt dagegen? – Alle übrigen. Der Änderungsantrag ist abgelehnt.</p>
<rede id="ID2"><p klasse="redner"><redner><name>Erika Beispiel (Linke):</name></redner></p>
<p klasse="J_1">Erklärung zur Abstimmung.</p></rede>
<name>Präsidentin Julia Klöckner:</name>
<p klasse="J_1">Dritte Beratung und Schlussabstimmung. Ich bitte diejenigen, die dem Gesetzentwurf zustimmen wollen, sich zu erheben. – Das sind die Koalitionsfraktionen. Wer stimmt dagegen? – Die AfD. Wer enthält sich? – Grüne und Linke. Der Gesetzentwurf ist angenommen.</p>
</tagesordnungspunkt>
</sitzungsverlauf>
</dbtplenarprotokoll>`;

test('Protokoll zerlegen: Präsidium, Redner, Kommentare', () => {
  const p = parseProtocol(XML);
  assert.equal(p.wp, 21);
  assert.equal(p.nr, 7);
  assert.equal(p.date, '2025-06-26');
  assert.equal(p.preliminary, false);
  const votes = p.paras.filter((x) => x.speaker === 'praesidium' && x.kind === 'p');
  assert.equal(votes.length, 3);
  assert.ok(p.paras.some((x) => x.kind === 'kommentar' && x.text === '(Beifall bei der CDU/CSU)'));
  // Redebeiträge zählen nicht als Treffer, auch wenn die Drucksache genannt wird
  assert.ok(p.paras.some((x) => x.speaker === 'redner' && /21\/100/.test(x.text)));
});

test('Ausschnitt um die Abstimmung, Schlussabstimmung hinter der Erklärung finden', () => {
  const p = parseProtocol(XML);
  const ex = findExcerpts(p, ['21/100']);
  assert.ok(ex.length >= 1);
  assert.ok(ex.some((e) => /in zweiter Beratung angenommen/.test(e.text)));
  assert.ok(!ex.some((e) => /Dritte Beratung/.test(e.text)));
  const last = ex[ex.length - 1];
  const fin = findFinalVote(p, last.end, ['21/100']);
  assert.match(fin ?? '', /^Dritte Beratung und Schlussabstimmung/);
  assert.match(fin ?? '', /Der Gesetzentwurf ist angenommen\.$/);
});

test('keine Schlussabstimmung übernehmen, wenn vorher eine fremde Drucksache aufgerufen wird', () => {
  const xml = XML.replace(
    '<p klasse="J_1">Dritte Beratung',
    '<p klasse="J_1">Wir kommen zur Abstimmung über den Antrag auf Drucksache 21/999.</p><p klasse="J_1">Dritte Beratung',
  );
  const p = parseProtocol(xml);
  const ex = findExcerpts(p, ['21/100']);
  assert.equal(findFinalVote(p, ex[0].end, ['21/100']), undefined);
});
