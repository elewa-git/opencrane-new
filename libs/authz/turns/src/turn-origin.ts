/** @file Check the recorded claim for a turn and catch a later stop before it can spend or send. */

import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import { data } from '@opencrane/events-envelope/fields';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import { RoutineEventType } from '@opencrane/events-routines-records';

import { foldRoutineHistory } from '@opencrane/authz/routine-history';

type Identity = {
  requester: string;
  assistant: string;
  computer: string;
  generation: number;
  conversation: string;
  turn: string;
  thread: string;
};
type History = Pick<EventStore, 'head' | 'readStream'>;
type Run = NonNullable<RoutineState['activeRun']>;
type Origin = NonNullable<ReturnType<typeof readTurnOrigin>>;

const scheduledPrefix = 'routine-session-';
const creationPrefix = 'routine-session-create-';
const session = 'agent_session';
const active = 'active' satisfies RoutineState['status'];

/** Preserve the existing denial when a recorded run is invalid or has been stopped. */
export class TurnOriginRefused extends Error
{
  /** Use a fixed public reason while leaving the underlying failure private. */
  constructor(options?: ErrorOptions)
  {
    super('Routine dispatch refused', options);
  }
}

/** Reserve this conversation prefix for turns that require a recorded claim. */
export function isScheduledTurn(conversation: string): boolean
{
  return conversation.startsWith(scheduledPrefix);
}

/** Match the saved conversation to its original claim and reject a missing or forged marker. */
export function readTurnOrigin(conversation: StoredEvent[], claims: Identity, silo: string)
{
  /** Count duplicate creation records as well as finding the original one. */
  function isCreation(row: StoredEvent)
  {
    return row.event.type === ConversationEventType.Created;
  }

  const creations = conversation.filter(isCreation);
  const created = creations[0];
  if (!created)
    throw new TurnOriginRefused();
  const fields = data(created.event);
  if (!Object.hasOwn(fields, 'routinePreparation')) {
    if (isScheduledTurn(claims.conversation))
      throw new TurnOriginRefused();
    return undefined;
  }
  const saved = conversationCreatedDataSchema.parse(fields);
  if (!('routinePreparation' in saved) || !saved.routinePreparation ||
      creations.length !== 1 || saved.mode !== session)
    throw new TurnOriginRefused();
  const marker = saved.routinePreparation;
  requireCreation(created, claims, silo, marker.occurrenceId);
  if (created.sequence <= marker.claimPosition || saved.createdBy !== claims.requester ||
      saved.assistantId !== claims.assistant || saved.conversationId !== claims.conversation)
    throw new TurnOriginRefused();
  return { marker, payer: saved.payingGroupId, silo };
}

/** Bind the saved conversation to the member and the exact claim in the signed turn. */
function requireCreation(created: StoredEvent, claims: Identity, silo: string, occurrenceId: string)
{
  const expectedId = creationPrefix + occurrenceId;
  const expectedPrincipal = { kind: PrincipalKind.Human, id: claims.requester };
  if (created.event.silo !== silo ||
      created.event.subject !== `conversation-${claims.conversation}` ||
      created.event.source !== EventSource.Server ||
      !isDeepStrictEqual(created.event.principal, expectedPrincipal) ||
      created.event.id !== expectedId || created.event.commandId !== expectedId ||
      claims.conversation !== scheduledPrefix + occurrenceId)
    throw new TurnOriginRefused();
}

/** Reject a missing, stopped, paused or superseded run even before background cleanup. */
function requireRun(state: RoutineState | undefined, occurrenceId: string)
{
  const run = state?.activeRun;
  if (!run || !state.definition || !state.activation || state.status !== active ||
      state.stopRequested || run.occurrenceId !== occurrenceId ||
      state.definition.controlRevision !== run.controlRevision)
    throw new TurnOriginRefused();
  return { run, admission: state.activation.admission };
}

/** Keep one observed position per request and read only newer events at each recheck. */
function followOrigin(store: History, origin: Origin)
{
  const { marker, silo } = origin;
  const subject = `routine-${marker.routineId}`;
  let state: RoutineState | undefined;
  let position = 0;
  let claim: StoredEvent | undefined;
  const completed = new Map<string, Run>();

  /** Stop at the captured end. A regressing or incomplete stream can never grant access. */
  async function readChanges(deadline: number)
  {
    const latest = await store.head(subject, deadline);
    if (latest < position)
      throw new TurnOriginRefused();
    if (latest === position)
      return;
    for await (const row of store.readStream(subject, position + 1, deadline)) {
      if (row.sequence > latest)
        break;
      if (row.sequence <= position || row.event.silo !== silo || row.event.subject !== subject)
        throw new TurnOriginRefused();
      if (position === 0 && row.event.type !== RoutineEventType.Created)
        throw new TurnOriginRefused();
      state = foldRoutineHistory(state, row.event, completed);
      position = row.sequence;
      if (position === marker.claimPosition) {
        if (row.event.id !== marker.claimId || row.event.type !== RoutineEventType.Due)
          throw new TurnOriginRefused();
        claim = row;
      }
    }
    if (position !== latest)
      throw new TurnOriginRefused();
    // A read that exceeded the original allowance deadline remains an outage, never a refusal.
    if (performance.now() >= deadline)
      throw new Error('Budget append unavailable');
  }

  /** Require a valid run every time, including when the latest read returned no new events. */
  async function current(deadline: number)
  {
    await readChanges(deadline);
    const evidence = requireRun(state, marker.occurrenceId);
    return { ...evidence, claim };
  }

  /** Detect an owner change saved while the preceding incremental read was waiting. */
  async function caughtUp(deadline: number)
  {
    const latest = await store.head(subject, deadline);
    return latest === position;
  }

  return { current, caughtUp };
}

/** Return only the allowance reference and the recheck needed before spending or delivery. */
export async function checkTurnOrigin(
  store: History, claims: Identity, origin: Origin, turn: StoredEvent, deadline: number,
)
{
  const { payer } = origin;
  const history = followOrigin(store, origin);
  const { claim, run, admission } = await history.current(deadline);
  if (!claim || !isDeepStrictEqual(claim.event.data, run) ||
      run.conversationId !== claims.conversation || run.turnId !== claims.turn ||
      run.definition.ownerId !== claims.requester || run.definition.assistantId !== claims.assistant ||
      run.definition.payingGroupId !== payer || data(turn.event)['payingGroupId'] !== payer)
    throw new TurnOriginRefused();

  /** Compare the same frozen admission and run through the last observed event. */
  async function confirm(accessDeadline: number): Promise<void>
  {
    do {
      const current = await history.current(accessDeadline);
      if (!isDeepStrictEqual(current.run, run) ||
          !isDeepStrictEqual(current.admission, admission))
        throw new TurnOriginRefused();
    } while (!await history.caughtUp(accessDeadline));
  }

  return { payer, admission, messageId: run.messageId, confirm };
}
