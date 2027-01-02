/** @file Confirm a withdrawal against the original turn and save one recoverable receipt. */

import type { z } from 'zod';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import { history } from '@opencrane/event-store/event-history';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { PrincipalKind } from '@opencrane/events-envelope';
import {
  memoryContextRecordedEventSchema, readRecordedContext,
} from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import {
  MemoryContextAction, MemoryContextEventType,
} from '@opencrane/events-memory-context/values';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import { lostMemoryAccess } from './access-loss.ts';
import type { Options, Request } from './models/withdrawal.model.ts';
import {
  canWithdraw, sameTurnHistory, withdrawalCause, withdrawalFor,
} from './withdrawal-evidence.logic.ts';
import { requestSchema } from './withdrawal-request.schema.ts';
import type { Withdrawal } from './models/withdrawal-record.model.ts';

/** Tell the caller whether to clear a reply, keep watching or check saved history again. */
export const WithdrawalReceipt = {
  /** The turn has a saved withdrawal. Use its event id to identify the receipt. */
  Invalidated: MemoryContextAction.Invalidated,
  /** The change did not affect this turn. Advance the watcher to the next event. */
  Unchanged: 'unchanged',
  /** The request did not identify a fact the turn can withdraw. */
  Refused: 'refused',
  /** A concurrent update changed the conversation. Read the recorded turn again. */
  ReloadRequired: 'reload_required',
  /** The caller cannot confirm access or the result of a write. */
  Unavailable: 'unavailable',
} as const;

const serverId = 'server';
const appendTimeoutMs = 2_000;

type Saved = typeof WithdrawalReceipt.Invalidated;
type Outcome = typeof WithdrawalReceipt[keyof typeof WithdrawalReceipt];
type Receipt =
  | { status: Saved; eventId: string; inputGeneration: string }
  | { status: Exclude<Outcome, Saved> };

/** Check the authority for this cause before withdrawing a private turn’s facts. */
async function detectWithdrawal(
  options: Options, withdrawal: Withdrawal, scopeId: string, access: boolean,
)
{
  const { saved, state } = withdrawal;
  if (access) {
    for (const reference of state.references) {
      if (reference.scopeId !== scopeId)
        throw new Error('Personal memory required');
    }
    return { changed: await lostMemoryAccess(options, saved, scopeId), position: 0 };
  }
  const rows = await history(options.store, `scope-${scopeId}`, options.silo,
    performance.now() + 10_000);
  return withdrawalCause(options, rows, withdrawal, scopeId);
}

/** Recover the first receipt or record withdrawal against the unchanged turn. */
async function recordInvalidation(
  options: Options, request: Request, access = false,
): Promise<Receipt>
{
  // Read saved history without requiring the former reader to retain access.
  // This internal command can only withdraw use of an already recorded generation.
  const chat = await readChatFacts(options.store, options.silo,
    request.conversationId, request.turnId);
  const withdrawal = withdrawalFor(chat, request, access);
  const { state, saved, reason, id } = withdrawal;
  const receipt: Receipt = { status: WithdrawalReceipt.Invalidated, eventId: id,
    inputGeneration: saved.inputGeneration };
  const recorded = state.events.get(id);
  if (recorded !== undefined) {
    // Recover the durable result before expiry or unavailable memory history can hide it.
    const recovered = readRecordedContext(recorded);
    if (recovered.data.action !== MemoryContextAction.Invalidated ||
        recovered.data.reason !== reason || recovered.commandId !== id) {
      return { status: WithdrawalReceipt.Refused };
    }
    return receipt;
  }
  if (!canWithdraw(state))
    return { status: WithdrawalReceipt.Refused };
  const scopeId = memoryScopeId(options.silo, MemoryScopeKind.Person, saved.requesterId);
  const cause = await detectWithdrawal(options, withdrawal, scopeId, access);
  if (!cause.changed)
    return { status: WithdrawalReceipt.Unchanged };

  const current = await readChatFacts(options.store, options.silo,
    request.conversationId, request.turnId);
  if (current.turnEnded !== chat.turnEnded ||
      current.conversationClosed !== chat.conversationClosed ||
      !sameTurnHistory(current.memoryContext, state)) {
    return { status: WithdrawalReceipt.ReloadRequired };
  }
  const event = invalidationEvent(options.silo, withdrawal, scopeId, cause.position);
  foldMemoryContext(state, event);
  return appendInvalidation(options, event, current, receipt);
}

/** Keep the original turn and advance the recorded scope position only when needed. */
function invalidationEvent(
  silo: string, withdrawal: Withdrawal, scopeId: string, causePosition: number,
)
{
  const { saved, state, id, reason } = withdrawal;
  const positions = new Map<string, number>();
  for (const position of state.scopePositions) {
    positions.set(position.scopeId, position.position);
  }
  positions.set(scopeId, Math.max(positions.get(scopeId) ?? 0, causePosition));
  const scopePositions: MemoryContextRecord['scopePositions'] = [];
  for (const [savedScope, position] of positions) {
    scopePositions.push({ scopeId: savedScope, position });
  }
  const data: MemoryContextRecord = { ...saved, action: MemoryContextAction.Invalidated,
    reason, scopePositions };
  const input = serverEvent({
    id, commandId: id,
    silo, subject: `conversation-${saved.conversationId}`,
    type: MemoryContextEventType.Recorded,
    principal: { kind: PrincipalKind.System, id: serverId },
    correlation: { conversation: saved.conversationId, turn: saved.turnId }, data });
  return memoryContextRecordedEventSchema.parse(input);
}

/** Append once and reconcile a conversation closure saved on another stream. */
async function appendInvalidation(options: Options,
  event: z.infer<typeof memoryContextRecordedEventSchema>, before: ChatFacts,
  receipt: Receipt): Promise<Receipt>
{
  const command = { event, expectedSequence: before.sequence, historyChecked: true as const,
    deadline: performance.now() + appendTimeoutMs };
  try
  {
    const result = await options.store.append(command);
    if (result.status === AppendStatus.Conflict)
      return { status: WithdrawalReceipt.ReloadRequired };
    if (result.status !== AppendStatus.Appended)
      return { status: WithdrawalReceipt.Unavailable };
    // Reconcile participation closure separately because it uses another stream.
    const current = await readChatFacts(options.store, options.silo,
      event.data.conversationId, event.data.turnId);
    if (current.conversationClosed !== before.conversationClosed ||
        current.turnEnded !== before.turnEnded)
      return { status: WithdrawalReceipt.ReloadRequired };
    return receipt;
  }
  catch
  {
    // Recover uncertain appends from history on a later call; never append twice here.
    return { status: WithdrawalReceipt.Unavailable };
  }
}

/** Verify a change or expiry without requiring the former reader’s permission. */
export async function invalidateMemoryContext(options: Options, input: Request): Promise<Receipt>
{
  try
  {
    const request = requestSchema.parse(input);
    return await recordInvalidation(options, request);
  }
  catch
  {
    return { status: WithdrawalReceipt.Refused };
  }
}

/** Require confirmed permission loss without accepting a caller’s change id. */
export async function invalidateMemoryAccess(options: Options, input: Request): Promise<Receipt>
{
  try
  {
    const request = requestSchema.parse(input);
    if (request.causeId !== undefined)
      return { status: WithdrawalReceipt.Refused };
    return await recordInvalidation(options, request, true);
  }
  catch
  {
    return { status: WithdrawalReceipt.Unavailable };
  }
}
