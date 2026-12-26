/** @file Check the recorded origin and current authority behind a scheduled conversation. */

import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import { conversationCreatedDataSchema } from '@opencrane/events/data';
import type { RoutineState } from '@opencrane/events/routine-fold';
import { data } from '@opencrane/events-envelope/fields';

type Identity = { requester: string; assistant: string; computer: string; generation: number;
  conversation: string; turn: string; thread: string };

/** Preserve a refusal after the owner has stopped a recorded run. */
export class RoutineDispatchRefused extends Error {
  /** Return only the fixed safe refusal to the caller. */
  constructor() {
    super('Routine dispatch refused');
  }
}

/** Require the original preparation marker for a scheduled session and reject substitutions. */
export function preparation(conversation: StoredEvent[], claims: Identity, silo: string) {
  /** Count duplicate creation records as well as finding the original one. */
  function isCreation(row: StoredEvent) {
    return row.event.type === 'conversation.created';
  }
  const creations = conversation.filter(isCreation);
  const created = creations[0];
  if (!created) {
    throw new Error('Routine dispatch refused');
  }
  const fields = data(created.event);
  if (!Object.hasOwn(fields, 'routinePreparation')) {
    if (claims.conversation.startsWith('routine-session-')) {
      throw new Error('Routine dispatch refused');
    }
    return undefined;
  }
  const saved = conversationCreatedDataSchema.parse(fields);
  if (!('routinePreparation' in saved) || !saved.routinePreparation ||
      creations.length !== 1 || saved.mode !== 'agent_session') {
    throw new Error('Routine dispatch refused');
  }
  const marker = saved.routinePreparation;
  requireCreation(created, claims, silo, marker.occurrenceId);
  if (created.sequence <= marker.claimPosition || saved.createdBy !== claims.requester ||
      saved.assistantId !== claims.assistant || saved.conversationId !== claims.conversation) {
    throw new Error('Routine dispatch refused');
  }
  return { marker, payer: saved.payingGroupId };
}

/** Bind the saved conversation to the member and the original claim. */
function requireCreation(created: StoredEvent, claims: Identity, silo: string,
  occurrenceId: string) {
  const expectedId = `routine-session-create-${occurrenceId}`;
  const expectedPrincipal = { kind: 'human', id: claims.requester };
  if (created.event.silo !== silo ||
      created.event.subject !== `conversation-${claims.conversation}` ||
      created.event.source !== 'opencrane-server' ||
      !isDeepStrictEqual(created.event.principal, expectedPrincipal) ||
      created.event.id !== expectedId || created.event.commandId !== expectedId ||
      claims.conversation !== `routine-session-${occurrenceId}`) {
    throw new Error('Routine dispatch refused');
  }
}

/** Reject a missing, stopped, paused or superseded run. */
export function requireRun(state: RoutineState | undefined, occurrenceId: string) {
  const run = state?.activeRun;
  if (!run || !state.definition || !state.activation || state.status !== 'active' ||
      state.stopRequested || run.occurrenceId !== occurrenceId ||
      state.definition.controlRevision !== run.controlRevision) {
    throw new Error('Routine dispatch refused');
  }
  return run;
}
