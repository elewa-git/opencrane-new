/** @file Check which assistants may use a member’s selected personal tool account. */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import { AssistantEventType, assistantCreatedDataSchema } from '@opencrane/events-agents';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { ConnectionOwner } from '@opencrane/events-connections/identifiers';
import { ProfileAction, type connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';

import type { PersonalKeyConsent } from './personal-key-consent.types.ts';

const maximumCachedAssistants = 64;

/** Start with no evidence of who owns this assistant. */
function emptyAssistantCreation(): StoredEvent[]
{
  return [];
}

/** Keep the first creation record so a later entry cannot replace the original owner. */
function addAssistantCreation(rows: StoredEvent[], row: StoredEvent): void
{
  if (rows.length === 0 && row.event.type === AssistantEventType.Created)
    rows.push(row);
}

/** Give each caller a copy of the recorded creation without exposing the cached array. */
function copyAssistantCreation(rows: StoredEvent[]): StoredEvent[]
{
  return rows.slice();
}

const assistantCreation: SummaryKind<StoredEvent[]> = {
  name: 'personal-key-assistant-creation',
  keep: maximumCachedAssistants,
  empty: emptyAssistantCreation,
  add: addAssistantCreation,
};

/** Read the first creation event within the caller's deadline for older account choices. */
export function readPersonalKeyAssistant(
  store: EventStore,
  silo: string,
  assistantId: string,
  deadline: number,
): Promise<StoredEvent[]>
{
  const subject = `assistant-${assistantId}`;
  return readStreamSummary(store, silo, subject, assistantCreation, deadline, copyAssistantCreation);
}

/** Check an explicit list first. Older choices allow only the owner's personal assistant. */
export function assistantMayUsePersonalKey(
  choice: PersonalKeyConsent,
  assistantId: string,
  rows: StoredEvent[],
): boolean
{
  if (choice.allowedAssistantIds !== undefined)
    return choice.allowedAssistantIds.includes(assistantId);

  for (const row of rows) {
    if (row.event.type !== AssistantEventType.Created)
      continue;

    const created = assistantCreatedDataSchema.safeParse(row.event.data);
    if (!created.success)
      return false;
    if (created.data.assistantId !== assistantId)
      return false;
    if (created.data.kind !== AssistantKind.Personal)
      return false;
    return created.data.ownerId === choice.userId;
  }
  return false;
}

/** Keep the member’s explicit list, including an empty one, when saving a personal selection. */
export function savedAssistantConsent(
  choice: z.infer<typeof connectionSelectedDataSchema> | null,
): Pick<PersonalKeyConsent, 'allowedAssistantIds'>
{
  if (choice?.action !== ProfileAction.Select)
    return {};
  if (choice.ownerKind === ConnectionOwner.Company)
    return {};
  if (choice.allowedAssistantIds === undefined)
    return {};
  return { allowedAssistantIds: choice.allowedAssistantIds };
}
