import dayjs from 'dayjs';

// Status, die nur nach einer Abstimmung im Bundestag erreicht werden.
const VOTED_STATUSES = [
  'Angenommen',
  'Abgelehnt',
  'Verabschiedet',
  'Verkündet',
  'Bundesrat hat zugestimmt',
  'Bundesrat hat Einspruch eingelegt',
  'Bundesrat hat Zustimmung versagt',
  'Bundesrat hat Vermittlungsausschuss nicht angerufen',
  'Im Vermittlungsverfahren',
  'Vermittlungsvorschlag liegt vor',
  'Zustimmung versagt',
  'Nicht ausgefertigt',
  'Für nichtig erklärt',
  'Teile des Gesetzes für nichtig erklärt',
  'Für mit dem Grundgesetz unvereinbar erklärt',
];

type ProcedureVoteInfo = {
  completed?: boolean | null;
  voteDate?: string | null;
  currentStatus?: string | null;
  voteResults?: { yes?: number | null; no?: number | null } | null;
};

export function voteDateLabel(procedure: ProcedureVoteInfo): string {
  if (procedure.voteDate && dayjs(procedure.voteDate).isValid()) {
    return dayjs(procedure.voteDate).format('DD.MM.YYYY');
  }
  const hasResult =
    !!procedure.voteResults && ((procedure.voteResults.yes ?? 0) > 0 || (procedure.voteResults.no ?? 0) > 0);
  const status = procedure.currentStatus ?? '';
  if (hasResult || VOTED_STATUSES.some((s) => status.startsWith(s))) {
    return 'abgestimmt';
  }
  // Beendet ohne Abstimmung, z. B. „Erledigt durch Ablauf der Wahlperiode“,
  // „Zurückgezogen“ oder „Für erledigt erklärt“.
  // `list` der Einzelabfrage passt nicht immer zur Liste „Vergangen“
  // (z. B. 281283: IN_VOTE), `completed` schon.
  if (procedure.completed) {
    return 'keine Abstimmung';
  }
  return 'Termin noch offen';
}
