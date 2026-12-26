/** @file Rebuild the tool account a member explicitly chose or cleared. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import {
  ProfileAction,
  ProfileEventType,
  connectionSelectedDataSchema,
} from '@opencrane/events-connections/profiles';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';

import type { Selection } from './personal.types.ts';

/** Keep a member’s choice on the same stream for each tool server. */
export function selectionSubject(userId: string, serverId: string)
{
  return `connection-selection-${userId}-${serverId}`;
}

/** Match the saved command to its member, tool server and original silo. */
export function validSelectionIdentity(row: StoredEvent, selected: Selection)
{
  const event = row.event;
  const subject = selectionSubject(selected.userId, selected.serverId);
  return event.type === ProfileEventType.Selected &&
    event.subject === subject &&
    event.source === EventSource.Server &&
    event.principal?.kind === PrincipalKind.Human &&
    event.principal.id === selected.userId &&
    event.id === digest([event.silo, subject, event.commandId]) &&
    (selected.action !== ProfileAction.Select ||
      selected.ownerKind !== ConnectionOwner.Company ||
      selected.siloId === event.silo);
}

/** Rebuild only the explicit choice. Current profile and access checks happen separately. */
export function foldConnectionSelection(rows: StoredEvent[])
{
  let sequence = 0;
  let selected: Selection | null = null;
  for (const row of rows)
  {
    const parsed = connectionSelectedDataSchema.safeParse(row.event.data);
    selected = null;
    if (parsed.success &&
        validSelectionIdentity(row, parsed.data) &&
        row.event.silo === rows[0]?.event.silo &&
        row.event.subject === rows[0]?.event.subject &&
        parsed.data.expectedSequence === sequence &&
        row.sequence > sequence &&
        parsed.data.action === ProfileAction.Select)
    {
      selected = parsed.data;
    }
    sequence = Math.max(sequence, row.sequence);
  }
  return { sequence, selected };
}
