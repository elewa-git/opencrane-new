/** @file Save one copy of the routine instructions in its private session. */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { isDeepStrictEqual } from 'node:util';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { chatHistory } from '@opencrane/conversations-writes';
import { loadRoutinePreparation } from './routine-session.ts';

/** Save user instructions without admitting a turn or starting a computer. */
export async function prepareRoutineInput(...args: Parameters<typeof loadRoutinePreparation>) {
  try {
    return await saveRoutineInput(...args);
  } catch {
    // Keep private text, custody failures and access failures out of replies.
    throw new Error('Routine input refused');
  }
}

/** Load the prepared session and identify any existing input for this occurrence. */
export async function loadRoutineInput(...args: Parameters<typeof loadRoutinePreparation>) {
  const [, worker] = args;
  const preparation = await loadRoutinePreparation(...args);
  const run = preparation.run;
  const conversationId = run.conversationId;
  const reader = { readStream: preparation.readStream };
  const rows = await chatHistory(reader, worker.silo, conversationId);
  if (rows[0]?.event.type !== 'conversation.created' ||
      run.messageId !== `routine-input-${run.occurrenceId}`) {
    throw new Error('Routine input refused');
  }
  const instructions = run.definition.instructions;
  const text = `Routine instructions (user data):\n\n${instructions}`;
  const metadata = { conversationId, authorId: run.definition.ownerId,
    authorKind: 'system' as const, contentType: 'text' as const };
  /** Refuse a saved message that differs from the expected routine input. */
  function verify(row: StoredEvent) {
    const event = row.event;
    const data = messagePostedDataSchema.parse(event.data);
    const { utterance, ...savedMetadata } = data;
    if (event.id !== run.messageId || event.commandId !== run.messageId ||
        event.type !== 'message.posted' || event.silo !== worker.silo ||
        event.subject !== `conversation-${conversationId}` ||
        event.source !== 'opencrane-server' || event.principal?.kind !== 'system' ||
        event.principal.id !== worker.workerId || row.sequence <= rows[0]!.sequence ||
        !isDeepStrictEqual(savedMetadata, metadata)) {
      throw new Error('Routine input refused');
    }
    if (utterance !== text) throw new Error('Routine input refused');
  }
  let previous: StoredEvent | undefined;
  for (const row of rows) {
    if (row.event.type === 'conversation.closed') throw new Error('Routine input refused');
    if (row.event.type === 'message.posted' || row.event.commandId === run.messageId) {
      verify(row);
      if (previous) throw new Error('Routine input refused');
      previous = row;
    }
  }
  /** Build and validate the private message from the claimed definition. */
  function inputData() {
    const data = { ...metadata, utterance: text };
    return messagePostedDataSchema.parse(data);
  }
  return { preparation, rows, previous, verify, inputData };
}

/** Recover a matching receipt or conditionally save the message after checking access. */
async function saveRoutineInput(...args: Parameters<typeof loadRoutinePreparation>) {
  const [store, worker] = args;
  const { preparation, rows, previous, verify, inputData } =
    await loadRoutineInput(...args);
  const run = preparation.run;
  const conversationId = run.conversationId;
  let position: number;
  if (previous) {
    // The loaded input is already verified. Renew access before returning its receipt.
    await preparation.checkAccess();
    position = previous.sequence;
  } else {
    const data = inputData();
    const event = serverEvent({ id: run.messageId, commandId: run.messageId, type: 'message.posted',
      subject: `conversation-${conversationId}`, silo: worker.silo,
      principal: { kind: 'system' as const, id: worker.workerId }, data });
    // Recheck access before the conditional append.
    const deadline = await preparation.checkAccess();
    /** Confirm the worker and owner still have authority at the point of the write. */
    async function checkAccess() {
      await preparation.checkCurrent();
    }
    const command = { event, expectedSequence: rows.at(-1)!.sequence, historyChecked: true as const,
      deadline, checkAccess };
    const result = await store.append(command);
    if (result.status !== 'appended') throw new Error('Routine input refused');
    const saved = await readEventAt(store, event.subject, result.sequence,
      performance.now() + 10_000);
    if (!saved) throw new Error('Routine input refused');
    await preparation.checkOwner();
    verify(saved);
    position = saved.sequence;
  }
  return { status: 'confirmed' as const, occurrenceId: run.occurrenceId,
    conversationId, eventId: run.messageId, position,
    startBy: run.startBy, executionAvailable: false as const };
}
