/** @file Stop one running routine and observe which private thread the Computer interrupts. */

import { routineEvent as record } from './history/routine-event.ts';
import { expect, vi } from 'vitest';
import { assistantProcessor } from '../../../src/chat/turns/bridge-poll.ts';
import { createLogger } from '@opencrane/observability';
import { conversationId, selection, SenderIdentity, SenderTurn } from './sender-identity.ts';
import { routineAsk } from '../routine-ask.ts';
import { stopRoutineAfterApproval } from '../../../src/routines/restrictions/routine-approval-stop.ts';
import { pauseRoutineAfterRemoval } from '../../../src/routines/restrictions/routine-access-pause.ts';
import { pauseRoutineAsAdmin } from '../../../src/routines/management/routine-admin-pause.ts';
import { pauseRoutine } from '../../../src/routines/management/routine-pause.ts';
import { retireRoutine } from '../../../src/routines/management/routine-retire.ts';
import { requestRoutineStop } from '../../../src/routines/management/routine-stop.ts';
import { memberAuthorisation } from '@opencrane/authz/members';
import { event } from '@opencrane/event-store/testing';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import { history } from '@opencrane/event-store/event-history';
import { joinedMember } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { nats, binding, preparedComputer, forbidden, apply } from './sender-fixture.ts';

/** Exercise every reason a saved run may have to stop. */
const Prohibition = {
  Stop: 'Stop',
  Pause: 'Pause',
  Retire: 'Retire',
  Access: 'Access',
  Denied: 'Denied',
  Expired: 'Expired',
  Admin: 'Admin',
} as const;

/** Run a separate chat on the same Computer to check that Stop targets only one thread. */
const Neighbour = {
  Session: 'agent_session',
  Content: 'text',
  Execution: 'restricted',
} as const;

/** A stopped run has one terminal record even if cleanup is retried. */
const routineFinished = 'routine.run_finished';
const interrupted = 'interrupted';

export async function saveProhibition(
  kind: (typeof Prohibition)[keyof typeof Prohibition],
)
{
  const request = { routineId: 'orders', changeId: 'orders:bridge-stop',
    expectedPosition: await nats.store.head('routine-orders'),
    expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
  if (kind === Prohibition.Denied || kind === Prohibition.Expired) {
    const cause = await routineAsk(nats.store, kind);
    const { changeId: _change, ...expected } = request;
    return stopRoutineAfterApproval(nats.store, 'test',
      { ...expected, occurrenceId: 'occurrence', cause });
  }
  if (kind === Prohibition.Access) {
    const removed = event('removed-alice', 'member-alice', 'member.removed');
    await nats.seed([removed]);
    const { changeId: _change, ...expected } = request;
    const cause = { eventId: removed.id, position: await nats.store.head(removed.subject) };
    return pauseRoutineAfterRemoval(nats.store, 'test',
      { ...expected, occurrenceId: 'occurrence', cause });
  }
  if (kind === Prohibition.Admin) {
    await apply([joinedMember('admin')]);
    const receipt = await pauseRoutineAsAdmin(nats.store, binding, 'admin', request);
    const auth = memberAuthorisation(binding, nats.store);
    const access = await auth.conversation('admin', conversationId, 'read');
    const mayRead = expect(access.allowed);
    mayRead.toBe(false);
    return receipt;
  }
  if (kind === Prohibition.Stop) {
    return requestRoutineStop(nats.store, binding, 'alice', { ...request, occurrenceId: 'occurrence' });
  }
  const command = kind === Prohibition.Pause ? pauseRoutine : retireRoutine;
  return command(nats.store, binding, 'alice', request);
}

export async function pollRoutine()
{
  const link = await preparedComputer.wake();
  function connected()
  {
    return link;
  }
  function connectionId()
  {
    return 1;
  }
  const options = { silo: 'test', store: nats.store, db: undefined! };
  const logger = createLogger('routine-stop-test', { level: 'silent' });
  const connections = {
    refused: new Set<string>(), connection: forbidden, connectionId, connected,
  };
  const processor = assistantProcessor(options, preparedComputer.tokens, connections, logger);
  const sessions = [{ conversationId, assistantId: 'sales-assistant', createdBy: 'alice',
    mode: Neighbour.Session, createdAt: new Date().toISOString(), assistantKind: SenderIdentity.TeamAssistant }];
  await Promise.all(processor.pollRoutines(sessions));
}

export function interruptedOnce()
{
  const interruptions = expect(preparedComputer.interruptedThreads);
  interruptions.toEqual([selection.threadId]);
}

export async function runningNeighbour(link: Awaited<ReturnType<typeof preparedComputer.wake>>)
{
  await apply([joinedMember('bob')]);

  const encrypted = ({ utterance: 'Private routine instructions' });
  await nats.seed([
    record('neighbour-chat', 'conversation-neighbour-chat', 'conversation.created',
      { conversationId: 'neighbour-chat', assistantId: 'sales-assistant', createdBy: 'bob',
        payingGroupId: 'billing', mode: Neighbour.Session }),
    record('neighbour', 'conversation-neighbour-chat', 'message.posted',
      { conversationId: 'neighbour-chat', authorId: 'bob', authorKind: SenderIdentity.Human,
        contentType: Neighbour.Content, ...encrypted }),
    record('neighbour-start', 'computer-sales-assistant', SenderTurn.Started,
      { conversationId: 'neighbour-chat', turnId: 'neighbour', requesterId: 'bob',
        payingGroupId: 'billing', assistantId: 'sales-assistant', computerId: SenderIdentity.Computer,
        threadId: 'native-thread-2', task: 'chat_turn', executionMode: Neighbour.Execution }),
  ]);
  const frame = { type: SenderTurn.Frame, id: 'neighbour', conversationId: 'neighbour-chat',
    requesterId: 'bob', assistantId: 'sales-assistant', executionMode: Neighbour.Execution,
    text: 'Private routine instructions', token: 'preparing', expiresAt: Date.now() + 60_000 };
  link.socket.send(JSON.stringify(frame));
  function running()
  {
    const starts = expect(preparedComputer.starts);
    starts.toBe(2);
  }
  await vi.waitFor(running, { timeout: 5000 });
}

export async function expectInterruptedRoutine()
{
  const rows = await history(nats.store, 'routine-orders', 'test');
  let state: RoutineState | undefined;
  let finishes = 0;
  for (const row of rows) {
    state = foldRoutine(state, row.event);
    if (row.event.type === routineFinished) {
      finishes++;
    }
  }
  const finishCount = expect(finishes);
  finishCount.toBe(1);
  const activeRun = expect(state?.activeRun);
  activeRun.toBeNull();
  const lastRun = expect(state?.lastRun);
  lastRun.toMatchObject({ occurrenceId: 'occurrence', outcome: interrupted });
  const mayExecute = expect(state?.executionAvailable);
  mayExecute.toBe(false);
}
