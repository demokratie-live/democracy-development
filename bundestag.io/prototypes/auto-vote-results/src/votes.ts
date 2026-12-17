// Regelbasiertes Lesen der Fraktionsstimmen aus dem Protokolltext (ohne KI).

export type Party = 'Union' | 'SPD' | 'AfD' | 'Grüne' | 'Linke' | 'FDP' | 'BSW';
export type Vote = 'YES' | 'NO' | 'ABSTINATION';

/** Fraktionen und Gruppen je Zeitraum (Sitze nur grob, für die Mehrheitsprüfung) */
type Config = { parties: Party[]; seats: Partial<Record<Party, number>>; coalition: Party[] };
const CONFIGS: { from: string; cfg: Config }[] = [
  {
    from: '2017-10-24',
    cfg: {
      parties: ['Union', 'SPD', 'AfD', 'FDP', 'Linke', 'Grüne'],
      seats: { Union: 246, SPD: 152, AfD: 91, FDP: 80, Linke: 69, Grüne: 67 },
      coalition: ['Union', 'SPD'],
    },
  },
  {
    from: '2021-10-26',
    cfg: {
      parties: ['SPD', 'Union', 'Grüne', 'FDP', 'AfD', 'Linke'],
      seats: { SPD: 206, Union: 197, Grüne: 118, FDP: 92, AfD: 78, Linke: 39 },
      coalition: ['SPD', 'Grüne', 'FDP'],
    },
  },
  {
    from: '2024-02-02',
    cfg: {
      parties: ['SPD', 'Union', 'Grüne', 'FDP', 'AfD', 'Linke', 'BSW'],
      seats: { SPD: 207, Union: 196, Grüne: 117, FDP: 91, AfD: 77, Linke: 28, BSW: 10 },
      coalition: ['SPD', 'Grüne', 'FDP'],
    },
  },
  {
    from: '2024-11-07',
    cfg: {
      parties: ['SPD', 'Union', 'Grüne', 'FDP', 'AfD', 'Linke', 'BSW'],
      seats: { SPD: 207, Union: 196, Grüne: 117, FDP: 90, AfD: 76, Linke: 28, BSW: 10 },
      coalition: ['SPD', 'Grüne'],
    },
  },
  {
    from: '2025-03-25',
    cfg: {
      parties: ['Union', 'AfD', 'SPD', 'Grüne', 'Linke'],
      seats: { Union: 208, AfD: 151, SPD: 120, Grüne: 85, Linke: 64 },
      coalition: ['Union', 'SPD'],
    },
  },
];
export let CFG: Config = CONFIGS[CONFIGS.length - 1].cfg;
export const useDate = (date: string) => {
  CFG = [...CONFIGS].reverse().find((c) => date >= c.from)!.cfg;
};
export const parties = () => CFG.parties;

export const normalize = (s: string) =>
  s
    // Zwischenrufe und Beifall: "[(Beifall bei der SPD)]", "[(Thomas Lutze [DIE LINKE]: Zustimmung!)]"
    .replace(/\[\([\s\S]*?\)\]/g, ' ')
    .replace(/­/g, '')
    .replace(/ /g, ' ')
    .replace(/([a-zäöüß])- (?=[a-zäöüß])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

/** Abstimmungseinheiten: ein Aufruf mit Fragen und Antworten, bis zum Ergebnissatz oder zum nächsten Aufruf */
export type Unit = { text: string; docs: string[]; inherited: boolean; ctx: string };

const CALL_START =
  /^(?:Tagesordnungspunkt|Zusatzpunkt|Wir kommen (?:jetzt |nun |damit |als Nächstes )?zur (?:Abstimmung|dritten Beratung|Schlussabstimmung)|Abstimmung über|Wir stimmen|Ich rufe|Dritte Beratung|Unter Buchstabe|(?:Schließlich|Weiter|Ferner|Außerdem|Des Weiteren) empfiehlt|Der Ausschuss [^.]{0,160}empfiehlt|Wir setzen die Abstimmung|Hierzu liegt|Wir stimmen zuerst)/;
const VOTE_WORDS =
  /Wer stimmt|zustimm|Gegenstimmen|Gegenprobe|Enthaltung|enthält sich|enthalten|dagegen|Handzeichen|erheben/;
const hasVote = (xs: string[]) => {
  const j = xs.join(' ');
  return /\s[–—-]\s/.test(j) && VOTE_WORDS.test(j);
};
const RESULT_SENTENCE = /\b(angenommen|abgelehnt)\b|\bso beschlossen\b/;

export const splitUnits = (text: string): Unit[] => {
  const t = normalize(text);
  const ss = t.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ„(])/);
  const chunks: string[] = [];
  let cur: string[] = [];
  for (const s of ss) {
    if (CALL_START.test(s) && hasVote(cur)) {
      chunks.push(cur.join(' '));
      cur = [];
    }
    cur.push(s);
    if (RESULT_SENTENCE.test(s) && !/empfiehlt|abzulehnen|anzunehmen/.test(s)) {
      chunks.push(cur.join(' '));
      cur = [];
    }
  }
  if (cur.length) chunks.push(cur.join(' '));
  const units: Unit[] = chunks
    .filter((c) => hasVote([c]) || /mit den Stimmen/.test(c))
    .map((c) => ({
      text: c.trim(),
      docs: [...c.matchAll(/\b\d{2}\/\d{1,5}\b/g)].map((x) => x[0]),
      inherited: false,
      ctx: '',
    }));
  // Einheiten ohne Drucksache (z. B. "Dritte Beratung und Schlussabstimmung") gehören zur vorigen
  for (let i = 1; i < units.length; i++)
    if (units[i].docs.length === 0) {
      units[i].docs = units[i - 1].docs;
      units[i].inherited = true;
      units[i].ctx = units[i - 1].ctx || units[i - 1].text;
    }
  return units;
};

const DEVIANT =
  /\b(?:einzelne[rn]?|einige[rn]?|mehrere[rn]?|wenige[rn]?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|\d+|ein(?:e|er|en)?)\s+(?:Abgeordnete[rn]?|Kolleginnen|Kollegen|Kollegin|Kollege|Mitglieder|Stimmen)\b|\bStimmen? aus der\b|aus der [\wäöüÄÖÜ\/ -]{0,40}?(?:Fraktion|Union|SPD|AfD|Linken?|Grünen) (?:\w+ )?Stimmen|übrigen Stimmen|\bTeile?n? der\b|\bMehrheit der\b|überwiegend|große[rn]? Teil/i;
const FRAKTIONSLOS = /(?:ein(?:e|er|en)?|zwei|drei|\d+|die)?\s*fraktionslose[rn]?\s*(?:Abgeordnete[rn]?|Kolleg\w*)?/gi;

const partiesIn = (answer: string, assigned: Set<Party>): { parties: Set<Party>; deviants: boolean } => {
  const a = answer.replace(FRAKTIONSLOS, ' ');
  const deviants = DEVIANT.test(a);
  const found = new Set<Party>();
  if (
    /ganze Haus|gesamte Haus|alle Fraktionen(?! außer)|einstimmig|das Haus\b|^\s*(?:Das sind )?alle\s*[.!]?\s*$/i.test(
      a,
    )
  )
    return { parties: new Set(CFG.parties), deviants };
  if (/Koalition/i.test(a)) CFG.coalition.forEach((p) => found.add(p));
  if (/Ampel/i.test(a))
    (['SPD', 'Grüne', 'FDP'] as Party[]).filter((p) => CFG.parties.includes(p)).forEach((p) => found.add(p));
  if (/CDU\/CSU|\bUnion/.test(a)) found.add('Union');
  if (/SPD|Sozialdemokrat/.test(a)) found.add('SPD');
  if (/AfD/.test(a)) found.add('AfD');
  if (/Grünen|Bündnis 90|Grüne/.test(a)) found.add('Grüne');
  if (/Linke|LINKE/.test(a)) found.add('Linke');
  if (/FDP|Freie[n]? Demokraten/.test(a) && CFG.parties.includes('FDP')) found.add('FDP');
  if (/BSW|Wagenknecht/.test(a) && CFG.parties.includes('BSW')) found.add('BSW');
  if (
    /(?:alle|die|der|des) (?:anderen|übrigen|restlichen)|Rest des Hauses|übrigen? Hauses|übrige Haus|restlichen Hauses/i.test(
      a,
    )
  )
    CFG.parties.filter((p) => !assigned.has(p)).forEach((p) => found.add(p));
  if (/Opposition/i.test(a) && found.size === 0)
    CFG.parties.filter((p) => !CFG.coalition.includes(p)).forEach((p) => found.add(p));
  return { parties: found, deviants };
};

const CUE: [Vote, RegExp][] = [
  ['ABSTINATION', /enthalt|enthält|Enthaltung/i],
  ['NO', /dagegen|Gegenprobe|Gegenstimme|Neinstimme|\bgegen (?:die|den|diese[nrsm]?|das)\b|ablehn|mit Nein/i],
  ['YES', /dafür|zustimm|stimmt [^?.]{0,80}\bzu\b|\bfür (?:die|den|diese[nrsm]?|das)\b|annehmen|mit Ja/i],
];
const cueOf = (s: string) => CUE.find(([, re]) => re.test(s))?.[0];
const isVoteQuestion = (s: string) =>
  !!cueOf(s) &&
  (/[?!]\s*$/.test(s) ||
    /\bbitte\b|erheben|Handzeichen|diejenigen|\bdie, die\b|möchte|mögen|wollen|\bwill\b|Enthaltungen|Gegenstimmen|Gegenprobe|Neinstimmen/i.test(
      s,
    ));
// auch "nimmt an der Abstimmung nicht teil", "nehmen an dieser Abstimmung nicht teil"
const ABSENT =
  /nicht anwesend|nicht teilgenommen|Nichtteilnahme|(?:nimmt|nehmen)\b[^.?!]{0,40}?\bnicht teil\b|nicht an der Abstimmung/i;
const sentences = (s: string) =>
  s
    .split(/(?<=[.?!])\s+(?=[A-ZÄÖÜ„(])/)
    .map((x) => x.trim())
    .filter(Boolean);
const isResult = (s: string) => /\b(angenommen|abgelehnt)\b/.test(s);

export type Parsed = {
  votes: Partial<Record<Party, Vote>>;
  object: 'BE' | 'MAIN' | 'UNKNOWN';
  deviants: boolean;
  /** eine Frage ohne Antwort ("Wer ist dagegen? – Wer enthält sich? –") */
  emptyAnswer: boolean;
  /** eine Fraktion wurde zwei verschiedenen Stimmen zugeordnet */
  conflict: boolean;
  /** Frage/Antwort und Zusammenfassung ("mit den Stimmen der …") widersprechen sich */
  summaryMismatch: boolean;
  source: 'QA' | 'SUMMARY' | 'NONE';
  /** Abstimmung korrigiert oder wiederholt */
  correction: boolean;
  /** eine Fraktion oder Gruppe nahm nicht teil */
  absent: boolean;
  /** Nachträge oder ungewöhnliche Antworten ("Die AfD hatte auch zugestimmt? – Gut.") */
  irregular: boolean;
  resultSentence?: 'ANGENOMMEN' | 'ABGELEHNT';
};

/** "angenommen mit den Stimmen von A gegen die Stimmen von B bei Enthaltung von C", auch "einstimmig angenommen" */
const parseSummary = (t: string): Partial<Record<Party, Vote>> | null => {
  const sent = sentences(t)
    .filter((x) => /\b(angenommen|abgelehnt)\b/.test(x))
    .pop();
  if (!sent) return null;
  const acc = /\bangenommen\b/.test(sent) && !/nicht angenommen/.test(sent);
  if (!/mit den Stimmen/.test(sent)) {
    if (/einstimmig/.test(sent)) {
      // "Bei Enthaltung der Linken ist der Antrag einstimmig angenommen"
      const abst = /nthaltung/.test(sent)
        ? partiesIn(sent.split(/nthaltung/)[1].split(/\b(?:ist|wurde|einstimmig)\b/)[0], new Set()).parties
        : new Set<Party>();
      return Object.fromEntries(
        CFG.parties.map((p) => [p, abst.has(p) ? 'ABSTINATION' : acc ? 'YES' : 'NO']),
      ) as Partial<Record<Party, Vote>>;
    }
    return null;
  }
  const body = sent.replace(/\b(?:nicht )?(?:angenommen|abgelehnt)(?: worden)?\b/g, ' ');
  // Teile in beliebiger Reihenfolge: "gegen die Stimmen der X bei Enthaltung der Y mit den Stimmen der übrigen"
  const parts = body.split(
    /\b(mit den Stimmen|gegen die Stimmen|gegen die Stimme|gegen\b|Gegenstimmen|Ablehnung|(?:Stimm)?[Ee]nthaltung(?:en)?|Zustimmung|Nichtteilnahme|nicht teilgenommen)\b/,
  );
  const segs: { kind: Vote | null; text: string }[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const marker = parts[i];
    const kind: Vote | null = /Nichtteilnahme|nicht teilgenommen/.test(marker)
      ? null
      : /mit den Stimmen/.test(marker)
        ? acc
          ? 'YES'
          : 'NO'
        : /Ablehnung/.test(marker)
          ? 'NO'
          : /gegen|Gegenstimmen/.test(marker)
            ? acc
              ? 'NO'
              : 'YES'
            : /nthaltung/.test(marker)
              ? 'ABSTINATION'
              : 'YES';
    segs.push({ kind, text: parts[i + 1] ?? '' });
  }
  if (!segs.length) return null;
  const votes: Partial<Record<Party, Vote>> = {};
  const rest = (x: string) => /übrigen|anderen|restlichen|Rest des/.test(x);
  // "übrigen" erst zuletzt auflösen
  for (const seg of [...segs.filter((x) => !rest(x.text)), ...segs.filter((x) => rest(x.text))]) {
    // unbekannte Stimmformulierung im Parteienteil: lieber gar nichts
    if (/enthalt|dagegen|zugestimmt|gestimmt/i.test(seg.text)) return null;
    if (seg.kind === null) continue;
    for (const p of partiesIn(seg.text, new Set(Object.keys(votes) as Party[])).parties) {
      if (votes[p] && votes[p] !== seg.kind) return null;
      votes[p] = seg.kind!;
    }
  }
  return votes;
};

/** Fraktionsstimmen einer Einheit, so wie im Protokoll (bezogen auf das, worüber abgestimmt wurde) */
export const parseUnit = (unitText: string): Parsed => {
  const t = normalize(unitText);
  const segments = t.split(/\s[–—-]\s/);
  const votes: Partial<Record<Party, Vote>> = {};
  let deviants = false;
  let emptyAnswer = false;
  let conflict = false;
  let absent = ABSENT.test(t);
  let irregular = false;
  let questions = 0;
  let pending: Vote | undefined; // Art der zuletzt gestellten Frage
  const assign = (kind: Vote, text: string) => {
    const { parties, deviants: dev } = partiesIn(text, new Set(Object.keys(votes) as Party[]));
    deviants ||= dev;
    for (const p of parties) {
      if (votes[p] && votes[p] !== kind) conflict = true;
      votes[p] ??= kind;
    }
    return parties.size;
  };
  segments.forEach((seg, k) => {
    let ss = sentences(seg);
    let question: string | undefined;
    if (k < segments.length - 1 && ss.length) {
      if (isVoteQuestion(ss[ss.length - 1])) question = ss.pop();
      else if (
        ss.length >= 2 &&
        isVoteQuestion(ss[ss.length - 2]) &&
        !cueOf(ss[ss.length - 1]) &&
        /bitte|erheben|Handzeichen|möge/.test(ss[ss.length - 1])
      ) {
        const tail = ss.pop();
        question = `${ss.pop()} ${tail}`;
      }
    }
    if (k > 0 && pending) {
      const answer: string[] = [];
      for (const s of ss) {
        if (isResult(s)) break;
        answer.push(s);
      }
      if (!answer.length) emptyAnswer = true;
      for (const s of answer) {
        if (
          /^\s*(?:Das ist |Das sind )?(?:niemand|keine[rn]?|nicht der Fall)\b|sehe ich nicht|kann ich nicht erkennen/i.test(
            s,
          ) &&
          !/AfD|SPD|Union|CDU|Grün|Linke|Koalition/.test(s)
        )
          continue;
        if (ABSENT.test(s)) {
          absent = true;
          continue;
        }
        // eigener Satz mit eigener Stimme: "Die Grünen enthalten sich."
        const own = /enthalten sich|enthält sich|stimm(?:t|en) dagegen|stimm(?:t|en) dafür|stimm(?:t|en) zu\b/.test(s)
          ? cueOf(s)
          : /^\s*Zustimmung\b/.test(s)
            ? 'YES'
            : /^\s*Ablehnung\b/.test(s)
              ? 'NO'
              : /^\s*(?:Stimm)?[Ee]nthaltung(?:en)? (?:bei|der|von)\b/.test(s)
                ? 'ABSTINATION'
                : undefined;
        if (own) {
          assign(own, s);
          continue;
        }
        // "Das sind die übrigen Fraktionen bei Enthaltung der FDP": Teil nach dem Marker gesondert
        const m = /^(.*?)\b(?:bei|und) ((?:Stimm)?[Ee]nthaltung(?:en)?|Ablehnung|Zustimmung)\b(.*)$/.exec(s);
        if (m) {
          const kind2: Vote = /nthaltung/.test(m[2]) ? 'ABSTINATION' : /Ablehnung/.test(m[2]) ? 'NO' : 'YES';
          assign(kind2, m[3]);
          assign(pending, m[1]);
          continue;
        }
        // Stimmwörter in einer gewöhnlichen Antwort sind ein Nachtrag oder eine Korrektur
        if (/zugestimmt|dafürgestimmt|dagegengestimmt|Gegenstimme|enthalten|nicht gesehen|zur Kenntnis|\?/i.test(s))
          irregular = true;
        assign(pending, s);
      }
    }
    if (question) {
      // eine weitere Frage nach den drei üblichen ist ein Nachfassen
      if (questions >= 3) irregular = true;
      pending = cueOf(question);
      questions++;
    } else if (k < segments.length - 1) {
      if (pending && ss.some((x) => /\?\s*$/.test(x))) irregular = true;
      pending = undefined;
    }
  });
  const qaComplete = CFG.parties.every((p) => votes[p]);
  const summary = parseSummary(t);
  const summaryComplete = !!summary && CFG.parties.every((p) => summary[p]);
  let source: Parsed['source'] = questions && !emptyAnswer ? 'QA' : 'NONE';
  let result = votes;
  let summaryMismatch = false;
  if (summaryComplete && qaComplete && !emptyAnswer)
    summaryMismatch = CFG.parties.some((p) => summary![p] !== votes[p]);
  if ((emptyAnswer || !qaComplete) && summaryComplete) {
    result = summary!;
    source = 'SUMMARY';
  }
  const object =
    /(?:für|gegen) (?:diese|die) Beschlussempfehlung|Beschlussempfehlung (?:ist|wurde)?\s*(?:damit|somit)?\s*(?:ebenfalls )?(?:so )?(?:angenommen|abgelehnt)|der Beschlussempfehlung zustimmen/.test(
      t,
    )
      ? 'BE'
      : /(?:den|dem|diesen|diesem|der) (?:Antrag|Gesetzentwurf|Entwurf)|(?:Antrag|Gesetzentwurf|Gesetz) ist .*(?:angenommen|abgelehnt)/.test(
            t,
          )
        ? 'MAIN'
        : 'UNKNOWN';
  const lastM = [...t.matchAll(/\b(nicht )?(angenommen|abgelehnt)\b/g)].pop();
  const last = lastM ? (lastM[1] && lastM[2] === 'angenommen' ? 'abgelehnt' : lastM[2]) : undefined;
  return {
    votes: result,
    object,
    deviants,
    emptyAnswer: emptyAnswer && source !== 'SUMMARY',
    conflict,
    summaryMismatch,
    source,
    correction: /korrigier|Korrektur|berichtig|wiederholen|noch einmal abstimmen|Abstimmung (?:wird )?wiederholt/i.test(
      t,
    ),
    absent,
    // "-Keine Gegenstimmen. – Enthaltungen? AfD, FDP und Linke.": Frage ohne Gedankenstrich
    irregular:
      irregular ||
      /[?!]\s*(?:Das sind |Das ist )?(?:die )?(?:AfD|SPD|CDU|FDP|Linke|Bündnis|Grüne|Koalition)/.test(t) ||
      /\s-[A-ZÄÖÜ]/.test(t),
    resultSentence: last === 'angenommen' ? 'ANGENOMMEN' : last === 'abgelehnt' ? 'ABGELEHNT' : undefined,
  };
};

export const flip = (votes: Partial<Record<Party, Vote>>) =>
  Object.fromEntries(
    Object.entries(votes).map(([p, v]) => [p, v === 'YES' ? 'NO' : v === 'NO' ? 'YES' : v]),
  ) as Partial<Record<Party, Vote>>;

export const outcomeBySeats = (votes: Partial<Record<Party, Vote>>) => {
  let yes = 0;
  let no = 0;
  for (const [p, v] of Object.entries(votes)) {
    if (v === 'YES') yes += CFG.seats[p as Party] ?? 0;
    if (v === 'NO') no += CFG.seats[p as Party] ?? 0;
  }
  return yes > no ? 'ANGENOMMEN' : 'ABGELEHNT';
};
