/** @file Check that a saved approval still covers this turn, member and tool. */
import type { z } from 'zod';

import { closesDecisionTurn, turnIdSchema } from '@opencrane/conversations-turns';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import type { toolApprovalRequestedDataSchema } from '@opencrane/events';
import { ConversationEventType } from '@opencrane/events/chat-event-type';
import type { EventEnvelope } from '@opencrane/events/envelope';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { ApprovalCancelReason } from '@opencrane/events-tools-approvals';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';

import { approvalGrantRevoked, approvalPolicyChange, approvalTakenOver }
  from './approval-cancellation.ts';

/** Keep the saved conversation and the position covered by that read together. */
export type ApprovalConversationSnapshot = {
  conversationRows?: StoredEvent[] | undefined;
  conversationPosition?: number | undefined;
};

/** Bind one approval to a request, its saved position and a time limit for access checks. */
export type ApprovalInvalidationRead = {
  request: z.infer<typeof toolApprovalRequestedDataSchema>;
  requestPosition: number;
  deadline: number;
  snapshot: ApprovalConversationSnapshot;
};

const supersedingEvents: readonly string[] = [
  ConversationEventType.Closed,
  ConversationEventType.MessagePosted,
  ComputerReportType.TurnStarted,
];

/** Withdraw consent when the conversation moves on or the original turn ends. */
export function invalidatesApproval(event: EventEnvelope, turnId: string)
{
  if (supersedingEvents.includes(event.type))
    return true;

  return closesDecisionTurn(event, turnId);
}

/**
 * Check for a takeover, a superseded request or revoked access before using a permit.
 * Refuse the check if the caller cannot supply the conversation history.
 */
export async function approvalInvalidation(store: EventStore, silo: string,
  read: ApprovalInvalidationRead)
{
  const { request, requestPosition, deadline, snapshot } = read;
  if (await approvalTakenOver(store, silo, request, requestPosition, deadline))
  {
    const cancelReason = ApprovalCancelReason.Takeover;
    return { closed: true, conversationPosition: 0, cancelReason } as const;
  }
  const rows = snapshot.conversationRows;
  if (!rows)
  {
    throw new Error('Approval conversation history unavailable');
  }
  /** Locate the start that binds this request to its turn. */
  function startsBoundTurn(row: StoredEvent)
  {
    if (row.event.type !== ComputerReportType.TurnStarted)
    {
      return false;
    }
    const fields = turnIdSchema.parse(row.event.data);
    return fields.turnId === request.turnId;
  }
  /** Test changes saved after that start against the original approval. */
  function invalidatesBoundApproval(row: StoredEvent)
  {
    return invalidatesApproval(row.event, request.turnId);
  }
  const start = rows.findIndex(startsBoundTurn);
  const later = rows.slice(start + 1);
  const conversationPosition = snapshot.conversationPosition ?? rows.at(-1)?.sequence ?? 0;
  if (start < 0)
  {
    return { closed: true, conversationPosition };
  }
  const invalidating = later.find(invalidatesBoundApproval);
  if (invalidating)
  {
    const cancelReason = turnCancellationReason(invalidating.event.type);
    return { closed: true, conversationPosition, cancelReason };
  }
  if (await approvalGrantRevoked(store, silo, request, requestPosition, deadline))
  {
    const cancelReason = ApprovalCancelReason.GrantRevoked;
    return { closed: true, conversationPosition, cancelReason } as const;
  }
  const policy = await approvalPolicyChange(store, silo, request, deadline);
  return { ...policy, conversationPosition };
}

/** Explain the first change that made the original approval stale. */
function turnCancellationReason(type: string): ApprovalCard['cancelReason']
{
  if (type === ConversationEventType.Closed)
  {
    return ApprovalCancelReason.ConversationClosed;
  }
  if (type === ConversationEventType.MessagePosted)
  {
    return ApprovalCancelReason.NewMessage;
  }
  if (type === ComputerReportType.TurnStarted)
  {
    return ApprovalCancelReason.NewTurn;
  }
  if (type === ConversationEventType.TurnStopRequested)
  {
    return ApprovalCancelReason.TurnStopped;
  }
  return ApprovalCancelReason.TurnEnded;
}
