/**
 * @file Match a signed turn pass to the turn, Computer and requester saved when it was issued.
 *
 * Callers read the records first. These checks then refuse a pass whose turn has ended or whose
 * Computer has changed.
 */
import { z } from 'zod';
import { readEventFields } from '@opencrane/events-envelope/fields';
import { sessionConfiguration } from '@opencrane/events-conversations-session';
import type { StoredEvent } from '@opencrane/event-store/contract';

type SignedTurn = {
  thread: string;
  conversation: string;
  requester: string;
  task: string;
  providerId?: string | undefined;
  bindingSequence?: number | undefined;
  model: string;
  sharingClass?: 'shared_only' | undefined;
};

// Older starts may omit the model. Compare just the fields bound to this token,
// leaving unrelated saved details to their own readers.
const recordedTurn = z.object({
  threadId: z.string(),
  conversationId: z.string(),
  requesterId: z.string(),
  task: z.string(),
  providerId: z.string().optional(),
  bindingSequence: z.number().optional(),
  sharingClass: z.literal('shared_only').optional(),
  model: z.string().optional(),
});

const inactiveTurnMessage = 'Turn is not active';

/** Match signed turn details to the original server record before granting a call. */
export function requireRecordedActiveTurn(turnToken: SignedTurn,
  turn: StoredEvent | undefined, firstClose: Pick<StoredEvent, 'sequence'> | undefined)
{
  if (!turn || firstClose || turn.event.source !== 'opencrane-server')
    throw new Error(inactiveTurnMessage);

  const recorded = readEventFields(turn.event, recordedTurn);
  if (!recorded.success ||
      recorded.data.threadId !== turnToken.thread ||
      recorded.data.conversationId !== turnToken.conversation ||
      recorded.data.requesterId !== turnToken.requester ||
      recorded.data.task !== turnToken.task ||
      recorded.data.providerId !== turnToken.providerId ||
      recorded.data.bindingSequence !== turnToken.bindingSequence ||
      recorded.data.sharingClass !== turnToken.sharingClass ||
      (recorded.data.model !== undefined && recorded.data.model !== turnToken.model))
    throw new Error(inactiveTurnMessage);

  return turn;
}

/** Accept only a delegation chain that begins with the recorded requester. */
export function requireTurnDelegation(turnToken: {
  task: string;
  delegation: string[];
  requester: string;
}) {
  const native = turnToken.task === 'native_descendant';
  if ((native && turnToken.delegation.length < 2) ||
      (!native && turnToken.delegation.length !== 1)) {
    throw new Error('Delegation refused');
  }
  if (turnToken.delegation[0] !== turnToken.requester) throw new Error('Delegation refused');
}

/** Reject a computer replacement between issuing and checking the pass. */
export function requireCurrentComputer(computer: StoredEvent | undefined, sequence: number) {
  // Check the same ready event that supplied the pass. Refuse a change between the two reads.
  if (computer?.event.type !== 'computer.ready' || computer.sequence !== sequence) {
    throw new Error('Computer changed');
  }
}

/** Prevent a shared turn from using tools attached to a personal session. */
export function requireSharedTurnTools(sharingClass: 'shared_only' | undefined) {
  const sessionInput = { conversation: {}, sharingClass, memoryEnabled: false };
  const configuration = sessionConfiguration(sessionInput);
  if (configuration.sharingClass !== undefined) {
    throw new Error('Shared turns have no tools');
  }
}
