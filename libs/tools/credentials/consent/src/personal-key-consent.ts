/** @file Check which assistants may use a member’s selected personal tool account. */
import type { z } from 'zod';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import type { connectionSelectedDataSchema } from '@opencrane/events-connections/profiles';

/** Read the saved choice without handling the key or the account token. */
export interface PersonalKeyConsent {
  /** Identify the member who owns the personal account. */
  userId: string;
  /** Allow only listed assistants. Older choices omit this list and require proof of ownership. */
  allowedAssistantIds?: string[] | undefined;
}

/** Start with no evidence of who owns this assistant. */
function emptyAssistantCreation(): StoredEvent[] {
  return [];
}

/** Keep the first creation record so a later entry cannot replace the original owner. */
function addAssistantCreation(rows: StoredEvent[], row: StoredEvent) {
  if (rows.length === 0 && row.event.type === 'assistant.created') {
    rows.push(row);
  }
}

/** Give each caller a copy of the recorded creation without exposing the cached array. */
function copyAssistantCreation(rows: StoredEvent[]) {
  return rows.slice();
}

const assistantCreation: SummaryKind<StoredEvent[]> = {
  name: 'personal-key-assistant-creation',
  keep: 64,
  empty: emptyAssistantCreation,
  add: addAssistantCreation,
};

/** Keep the first creation event; later settings cannot change legacy key consent. */
export function readPersonalKeyAssistant(store: EventStore, silo: string,
  assistantId: string, deadline: number) {
  return readStreamSummary(store, silo, `assistant-${assistantId}`,
    assistantCreation, deadline, copyAssistantCreation);
}

/** Interpret older choices without changing their saved events. */
export function assistantMayUsePersonalKey(choice: PersonalKeyConsent,
  assistantId: string, rows: StoredEvent[]) {
  if (choice.allowedAssistantIds !== undefined) {
    return choice.allowedAssistantIds.includes(assistantId);
  }
  for (const row of rows) {
    if (row.event.type !== 'assistant.created') {
      continue;
    }
    const created = assistantCreatedDataSchema.safeParse(row.event.data);
    return created.success && created.data.assistantId === assistantId &&
      created.data.kind === 'personal' && created.data.ownerId === choice.userId;
  }
  return false;
}

/** Keep the member’s explicit list, including an empty one, when saving a personal selection. */
export function savedAssistantConsent(choice: z.infer<typeof connectionSelectedDataSchema> | null) {
  if (choice?.action === 'select' && choice.ownerKind !== 'company' &&
      choice.allowedAssistantIds !== undefined) {
    return { allowedAssistantIds: choice.allowedAssistantIds };
  }
  return {};
}
