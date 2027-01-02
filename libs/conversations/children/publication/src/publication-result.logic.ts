/** @file Check that the chosen answer is still the one the side conversation stands by. */
import { sha256Hex as digest } from '@opencrane/events-digest';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { ChildPublicationKind } from '@opencrane/events-conversations-children/publication';

import { messageTurn, sharedStart } from './publication.validators.ts';
import { PublicationFailure, type Binding, type Loaded } from './publication.types.ts';
import { PublicationConflict } from './publication-refusal.logic.ts';

/** Locate the recorded result or publication by its original event ID. */
export function find(rows: StoredEvent[], id: string)
{
  /** Compare identifiers within this conversation only. */
  function matches(row: StoredEvent)
  {
    return row.event.id === id;
  }
  return rows.find(matches);
}

/** Check the selected turn against later completion, loss and failure events. */
export function result(loaded: Loaded, selection: Pick<Binding, 'publicationKind' | 'resultEventId'>)
{
  if (selection.resultEventId === undefined)
    return {};
  const selected = find(loaded.childRows, selection.resultEventId);
  if (!selected || selected.event.type !== ComputerReportType.MessageCompleted ||
      selected.sequence < loaded.access.historyPosition)
  {
    throw new PublicationConflict(PublicationFailure.Stale);
  }
  const fields = messageTurn.parse(selected.event.data);
  let shared = false;
  let completed = false;
  for (const row of loaded.childRows)
  {
    const turn = readEventFields(row.event, messageTurn);
    if (!turn.success || turn.data.turnId !== fields.turnId)
      continue;
    if (row.event.type === ComputerReportType.OutputLost || row.event.type === ComputerReportType.TurnFailed)
    {
      throw new PublicationConflict(PublicationFailure.Stale);
    }
    if (row.event.type === ComputerReportType.TurnCompleted)
      completed = true;
    if (row.event.type === ComputerReportType.TurnStarted)
    {
      const start = readEventFields(row.event, sharedStart);
      shared = start.success;
    }
  }
  const needsCompletion = selection.publicationKind === ChildPublicationKind.Final;
  if (!shared || completed !== needsCompletion)
    throw new PublicationConflict(PublicationFailure.Stale);
  return { resultEventId: selected.event.id, resultPosition: selected.sequence, turnId: fields.turnId };
}

/** Reject an expired review or a change to the text or its source. */
export function currentResult(loaded: Loaded, binding: Binding, text: string)
{
  const selected = result(loaded, binding);
  if (binding.expiresAt <= Date.now() || binding.textDigest !== digest(text) ||
      binding.resultPosition !== selected.resultPosition || binding.turnId !== selected.turnId)
  {
    throw new PublicationConflict(PublicationFailure.Stale);
  }
  return selected;
}
