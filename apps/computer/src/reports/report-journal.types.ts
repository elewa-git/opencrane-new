/** @file Describe the checked fields the Computer can save and replay to Server. */

import type { BridgeFailureReason } from '@opencrane/events-conversations-reports/failure-reasons';
import type { CommandActivityLabel } from '@opencrane/events-conversations-reports/command-labels';
import type {
  NativeRequestKind, NativeRequestOutcome,
} from '@opencrane/events-conversations-reports/native';
import type {
  nativeTurnCompleted, sharedOnly, TurnExecutionMode, TurnStatus,
} from '@opencrane/events-conversations-turns/fields';
import type { Artifact } from '../files/metadata/files.types.ts';
import type { ComputerSessionFacts } from '../turns/input/turn-frame.types.ts';

/** A turn event and the fields Server needs to process its result. */
export interface BridgeReport {
  /** Kind of assistant that performed the work. */
  assistantKind?: ComputerSessionFacts['assistantKind'];
  /** Files ready to transfer and reasons for any omissions. */
  artifacts?: Artifact[];
  /** Position in the computer's report journal. */
  sequence: number;
  /** Earlier report position for the same conversation when available. */
  previousSequence?: number;
  /** Conversation to update. */
  conversationId: string;
  /** Assistant turn that produced this event. */
  turnId: string;
  /** Assistant responsible for the event. */
  assistantId: string;
  /** Person who initiated the turn when supplied. */
  requesterId?: string;
  /** Kind of turn or activity event. */
  type: string;
  /** Tool invocation associated with this report. */
  callId?: string;
  /** Request identifier assigned by Codex. */
  nativeRequestId?: string;
  /** Category of native request that the bridge answered. */
  requestKind?: typeof NativeRequestKind[keyof typeof NativeRequestKind];
  /** Whether the native request was declined or unsupported. */
  outcome?: typeof NativeRequestOutcome[keyof typeof NativeRequestOutcome];
  /** Server key reported by Codex. */
  serverName?: string;
  /** Registered tool server for this call. */
  serverId?: string;
  /** Tool named in the request. */
  toolName?: string;
  /** Completion status of the reported operation. */
  status?: typeof TurnStatus.Completed | typeof TurnStatus.Failed;
  /** Elapsed operation time in milliseconds. */
  durationMs?: number;
  /** Digest identifying the command without sending its contents. */
  commandDigest?: string;
  /** Process exit code when available. */
  exitCode?: number;
  /** Safe description of the command activity. */
  activityLabel?: CommandActivityLabel;
  /** Reviewed text that can accompany the command label. */
  preview?: string;
  /** Codex thread assigned to this turn. */
  threadId?: string;
  /** Message that initiated an unattended turn. */
  messageId?: string;
  /** Root message shared by the routine's work. */
  rootId?: string;
  /** Delivery attempt that started this routine. */
  senderAttemptId?: string;
  /** Reply content permitted in this report. */
  text?: string;
  /** Restrictions applied to this turn's execution. */
  executionMode?: typeof TurnExecutionMode[keyof typeof TurnExecutionMode];
  /** Whether the conversation accepts only shared input. */
  sharingClass?: typeof sharedOnly;
  /** Safe explanation for an unsuccessful turn. */
  reason?: BridgeFailureReason;
  /** Evidence of a matching native terminal notification. */
  nativeTermination?: typeof nativeTurnCompleted;
  /** Whether reply text must stay in process memory rather than on disk. */
  memoryOnly?: boolean;
}
