import { z } from 'zod';
import { sessionConfiguration } from '@opencrane/events';
import type { StoredEvent } from '@opencrane/event-store';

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

const eventDataSchema = z.record(z.string(), z.unknown());

/** Match signed turn details to the original server record before granting a call. */
export function requireRecordedActiveTurn(turnToken: SignedTurn,
  turn: StoredEvent | undefined, firstClose: unknown) {
  if (!turn || firstClose || turn.event.source !== 'opencrane-server') {
    throw new Error('Turn is not active');
  }
  const recorded = eventDataSchema.parse(turn.event.data);
  if (recorded['threadId'] !== turnToken.thread ||
      recorded['conversationId'] !== turnToken.conversation ||
      recorded['requesterId'] !== turnToken.requester || recorded['task'] !== turnToken.task ||
      recorded['providerId'] !== turnToken.providerId ||
      recorded['bindingSequence'] !== turnToken.bindingSequence ||
      recorded['sharingClass'] !== turnToken.sharingClass ||
      (recorded['model'] !== undefined && recorded['model'] !== turnToken.model)) {
    throw new Error('Turn is not active');
  }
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
