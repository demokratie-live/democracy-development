import React, { useState } from 'react';
import { CheckCircle2, CircleAlert, Loader2 } from 'lucide-react';

import { axiosClient } from '../../lib/axios';
import { errorMessage } from '../../lib/errorMessage';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

export type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'invalid'; problems: string[] }
  | { kind: 'failed'; message: string };

/**
 * Posts to a save route (the vote results by default) and keeps the outcome visible until the
 * next attempt. `save` resolves to whether it worked.
 */
export const useSave = (path = '/api/procedures/save') => {
  const [state, setState] = useState<SaveState>({ kind: 'idle' });

  const save = async (payload: Record<string, unknown>) => {
    setState({ kind: 'saving' });
    try {
      await axiosClient.post(path, payload);
      setState({ kind: 'saved' });
      return true;
    } catch (err) {
      console.error('Error:', err);
      setState({ kind: 'failed', message: errorMessage(err) });
      return false;
    }
  };

  const invalid = (problems: string[]) => setState({ kind: 'invalid', problems });

  return { state, save, invalid };
};

export const SaveStatus: React.FC<{ state: SaveState }> = ({ state }) => {
  switch (state.kind) {
    case 'saving':
      return (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 aria-hidden className="size-4 animate-spin" />
          Vorgang wird gespeichert!
        </p>
      );
    case 'saved':
      return (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-green-700">
          <CheckCircle2 aria-hidden className="size-4" />
          Vorgang wurde gespeichert!
        </p>
      );
    case 'invalid':
      return (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Speichern fehlgeschlagen! Überprüfe deine Eingaben.</AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-4">
              {state.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      );
    case 'failed':
      return (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Ein Fehler ist vorgefallen</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      );
    default:
      return null;
  }
};
