import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SaveStatus, useSave } from './SaveStatus';

const POLL_URL = 'https://www.bundestag.de/parlament/plenum/abstimmung/abstimmung?id=';

type Props = {
  procedureId: string;
  /** id of the poll on bundestag.de assigned by hand, if any */
  webId?: string | null;
  setAt?: string | null;
  /** when the import last took the result from the poll */
  importedAt?: string | null;
  /** called after a successful change, e.g. to load the procedure again */
  onChange?: () => void;
};

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null;

/**
 * Assigns a named poll of bundestag.de by its id, for votes the import did not recognise.
 * The procedure then counts as a named vote and the import takes the result from that poll,
 * without ever replacing it by another one.
 */
export const NamedPollAssignment: React.FC<Props> = ({ procedureId, webId, setAt, importedAt, onChange }) => {
  const [value, setValue] = useState(webId ?? '');
  const { state, save } = useSave('/api/procedures/named-poll');
  useEffect(() => setValue(webId ?? ''), [webId]);

  const submit = async (next: string | null) => {
    if (await save({ procedureId, webId: next })) {
      onChange?.();
    }
  };

  const since = formatDate(setAt);
  const imported = formatDate(importedAt);

  const remove = () => {
    const question = importedAt
      ? `Zuordnung zu Abstimmung ${webId} entfernen? Die daraus übernommenen Stimmen werden mit entfernt.`
      : `Zuordnung zu Abstimmung ${webId} entfernen?`;
    if (window.confirm(question)) submit(null);
  };

  return (
    <section aria-labelledby="named-poll-heading" className="mt-8 border-t pt-6">
      <h2 id="named-poll-heading" className="mb-2 text-lg font-semibold">
        Namentliche Abstimmung zuordnen
      </h2>
      {webId ? (
        <p className="mb-4 text-sm">
          Zugeordnet:{' '}
          <a
            href={`${POLL_URL}${webId}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            Abstimmung {webId} auf bundestag.de
            <ExternalLink aria-hidden className="size-3.5" />
          </a>
          {since && <span className="text-muted-foreground"> (von Hand, am {since})</span>}.{' '}
          {imported
            ? `Ergebnis übernommen am ${imported}.`
            : 'Das Ergebnis kommt mit dem nächsten Import der namentlichen Abstimmungen.'}{' '}
          Der Import ordnet dem Vorgang keine andere Abstimmung zu.
        </p>
      ) : (
        <p className="mb-4 text-sm text-muted-foreground">
          Wurde eine namentliche Abstimmung nicht erkannt? Trag ihre ID von bundestag.de ein (die Zahl aus
          …/abstimmung?id=1048) oder füg die Adresse ein. Der Vorgang gilt dann als namentlich abgestimmt, das Ergebnis
          kommt mit dem nächsten Import der namentlichen Abstimmungen.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(value.trim() || null);
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="w-full max-w-md">
          <label htmlFor="namedPollWebId" className="mb-1 block text-sm font-medium">
            ID oder Adresse der Abstimmung
          </label>
          <Input
            id="namedPollWebId"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="z. B. 1048"
            autoComplete="off"
          />
        </div>
        <Button type="submit" disabled={state.kind === 'saving' || !value.trim() || value.trim() === webId}>
          Zuordnen
        </Button>
        {webId && (
          <Button type="button" variant="outline" disabled={state.kind === 'saving'} onClick={remove}>
            Zuordnung entfernen
          </Button>
        )}
      </form>
      <div className="mt-3">
        <SaveStatus state={state} />
      </div>
    </section>
  );
};
