/** @file Record the exact initial Memory input consumed by a restricted Computer turn. */

import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';
import type { Turn } from '../../../src/turns/input/turn-frame.types.ts';
import { initialMemoryInput } from '../../../src/turns/input/turn-input.ts';
import { restrictedExecution } from '../bridge-examples.ts';

const chatTurn = 'chat_turn';
const credentialExpiry = 9_999_999_999_999;
const nativeTurn: Turn = {
  executionMode: restrictedExecution,
  id: 'turn', conversationId: 'conversation', assistantId: 'assistant', requesterId: 'alice',
  threadId: 'thread', text: 'Answer this', token: 'test-token', expiresAt: credentialExpiry,
  taskKind: chatTurn, omittedAttachments: 0,
};
const transcript = { exchanges: [], omittedExchanges: 0 };

/** Count only inputs that match this turn, thread and requester and pass the Computer checks. */
export function memoryDelivery(identity: ThreadIdentity)
{
  const frames: Turn[] = [];
  function receive(block: string)
  {
    const frame = initialMemoryInput(nativeTurn, transcript, block, identity);
    frames.push(frame);
  }

  return { frames, receive };
}
