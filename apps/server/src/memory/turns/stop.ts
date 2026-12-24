/** @file Send Stop only when the saved withdrawal matches a live turn on this computer. */
import { memoryContextRecordedEventSchema } from '@opencrane/events/memory-context';
import { confirmedBinding, identityFields, type Binding } from '@opencrane/memory-recall/stop';
import { WebSocket } from 'ws';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import type { ActiveTurn, Options, StopCandidate } from './stop.types.ts';

/** Send Stop only over the live connection for this computer generation and turn. */
function matches(active: ActiveTurn, silo: string, saved: Binding) {
  if (active.silo !== silo || active.socket.readyState !== WebSocket.OPEN) return false;
  for (const field of identityFields) {
    if (active.binding[field] !== saved[field]) return false;
  }
  return true;
}

// Consume saved withdrawal only. Detection and subscriptions belong to the caller.
/** Clear the affected reply after Recall confirms the saved withdrawal. */
export async function stopInvalidatedMemory<Payload>(
  options: Options, input: StopCandidate<Payload>)
  : Promise<'sent' | 'ignored' | 'unavailable'> {
  const parsed = memoryContextRecordedEventSchema.safeParse(input);
  if (!parsed.success || parsed.data.silo !== options.silo ||
      parsed.data.data.action !== 'invalidated') {
    return 'ignored';
  }
  const candidate = parsed.data;
  try {
    // Require the exact saved event; a copied id or changed binding is not evidence.
    // Withdrawal needs no permission from the person whose authority has ended.
    const chat = await readChatFacts(options.store, options.silo,
      candidate.data.conversationId, candidate.data.turnId);
    const saved = confirmedBinding(chat, candidate);
    if (!saved) return 'ignored';
    await options.refresh?.();
    const active = options.current(saved);
    if (!active || !matches(active, options.silo, saved)) return 'ignored';
    // Retain the terminal refusal unless this connection still owes private buffer clearance.
    // An exact saved invalidation remains withdrawal evidence after completion.
    if ((chat.memoryContext?.status !== 'invalidated' || chat.turnEnded ||
        chat.conversationClosed) && !active.pendingClearance) return 'ignored';
    // Send without yielding after checking the live binding. Saved invalidation
    // already refuses dispatch and renewal while the computer clears its buffers.
    // Allow resending after uncertain delivery; the computer shares work for duplicate Stops.
    const frame = { type: 'stop', conversationId: saved.conversationId,
      turnId: saved.turnId, threadId: saved.threadId };
    active.socket.send(JSON.stringify(frame));
    return 'sent';
  } catch {
    // Keep history and transport errors out of the result. Retrying grants nothing.
    return 'unavailable';
  }
}
