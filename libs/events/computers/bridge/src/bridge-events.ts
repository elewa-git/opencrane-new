/** @file Register Computer lifecycle, desktop access and reports from running turns. */
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import { ComputerReportType } from '@opencrane/events-conversations-reports';
import { event } from '@opencrane/events-definitions';
import {
  computerClaimed,
  computerClaimedDataSchema,
  computerLost,
  computerLostDataSchema,
  computerReady,
  computerReadyDataSchema,
  computerResumed,
  computerResumedDataSchema,
  computerRetired,
  computerRetiredDataSchema,
  computerSuspended,
  computerSuspendedDataSchema,
} from '@opencrane/events-computers/lifecycle';
import {
  takeoverEndedDataSchema,
  takeoverStartedDataSchema,
} from '@opencrane/events-computers/takeover';
import {
  computerViewDataSchema,
  computerViewRefusedDataSchema,
  computerViewStoppedDataSchema,
} from '@opencrane/events-computers-viewing/views';
import { agentMessageCompletedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { computerTurnClosedDataSchema, computerTurnStartedDataSchema }
  from '@opencrane/events-computers-turns';
import {
  TakeoverEvent,
  takeoverStartedLeaseDataSchema,
  takeoverEndedWithProofDataSchema,
} from '@opencrane/events-computers-control/control';

/** Keep Computer claims, restarts, retirement and changes of control in catalogue order. */
export const computerEvents = [
  event(
    computerClaimed,
    'computer',
    'The server committed a computer claim and token id for reconciliation.',
    computerClaimedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', sandboxUid: 'sandbox-uid-1', generation: 1, tokenId: 'token:1' },
  ),
  event(
    computerReady,
    'computer',
    'The reconciler observed a ready Pod and delivered its committed credential.',
    computerReadyDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', generation: 1 },
  ),
  event(
    computerSuspended,
    'computer',
    'The server committed suspension intent for an idle computer.',
    computerSuspendedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1' },
  ),
  event(
    computerResumed,
    'computer',
    'The server committed resume intent and a rotated computer token id.',
    computerResumedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', generation: 1, tokenId: 'token:2' },
  ),
  event(
    computerLost,
    'computer',
    "The computer's Pod disappeared unexpectedly.",
    computerLostDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1' },
  ),
  event(
    computerRetired,
    'computer',
    'The computer was retired and its snapshots are due for deletion.',
    computerRetiredDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1' },
  ),
  event(
    TakeoverEvent.Started,
    'computer',
    'A person started a live-view takeover of a computer.',
    takeoverStartedDataSchema.or(takeoverStartedLeaseDataSchema),
    { assistantId: 'asst_1', computerId: 'computer_1', requestedBy: 'mem_1' },
  ),
  event(
    TakeoverEvent.Ended,
    'computer',
    'A live-view takeover ended and control returned to the agent.',
    takeoverEndedDataSchema.or(takeoverEndedWithProofDataSchema),
    { assistantId: 'asst_1', computerId: 'computer_1', endedBy: 'mem_1' },
  ),
];

/** Keep desktop leases and reports from running turns in the conversation catalogue. */
export const bridgeEvents = [
  event(
    ConversationEventType.TurnStopRequested,
    'conversation',
    'A member or spending stop requested interruption; retain earlier recorded text.',
    agentTurnStopRequestedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', requestedBy: 'mem_1' },
  ),


  event('computer.view_refused', 'view', 'The proxy refused desktop admission without releasing pixels.', computerViewRefusedDataSchema,
    { attemptId: 'view_1', conversationId: 'conv_1', reason: 'admission' }),
  event('computer.view_started', 'view', 'An authorised person opened a bounded read-only desktop session.', computerViewDataSchema,
    { sessionId: 'view_1', conversationId: 'conv_1', computerId: 'computer_1', assistantId: 'asst_1', memberId: 'mem_1', generation: 1, expiresAt: '2026-10-03T12:02:00Z' }),
  event('computer.view_stopped', 'view', 'The proxy stopped a desktop session.', computerViewStoppedDataSchema,
    { sessionId: 'view_1', conversationId: 'conv_1', computerId: 'computer_1', assistantId: 'asst_1', memberId: 'mem_1', generation: 1, expiresAt: '2026-10-03T12:02:00Z', reason: 'access_changed' }),
  event(ComputerTurnEventType.Started, 'computer',
    'The server admitted a turn and fenced idle suspension.', computerTurnStartedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', conversationId: 'conv_1', turnId: 'turn_1', threadId: 'thread_1', requesterId: 'mem_1', task: 'chat_turn' }),
  event(ComputerTurnEventType.Closed, 'computer',
    'The server permanently closed a turn and released its suspend fence.',
    computerTurnClosedDataSchema,
    { assistantId: 'asst_1', computerId: 'computer_1', conversationId: 'conv_1', turnId: 'turn_1', threadId: 'thread_1', requesterId: 'mem_1', task: 'chat_turn', status: 'completed' }),
  event(ComputerReportType.MessageDelta, 'conversation', 'The bridge reported streamed assistant text.', agentMessageCompletedDataSchema,
    { conversationId: 'conv_1', turnId: 'turn_1', messageId: 'msg_1', utterance: 'Hello', contentType: 'text' }),
  event(
    ComputerReportType.MessageCompleted,
    'conversation',
    'The bridge reported a completed assistant message.',
    agentMessageCompletedDataSchema,
    {
      conversationId: 'conv_1',
      turnId: 'turn_1',
      messageId: 'msg_1',
      utterance: 'Hello',
      contentType: 'text',
    },
  ),
] as const;
