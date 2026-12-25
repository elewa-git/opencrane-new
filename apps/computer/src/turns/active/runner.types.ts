/** @file Describe how a Computer tracks active turns and their Server grants. */

import type { ApprovalFrame } from '@opencrane/protocol-tools-call-status/frames';
import type { JsonObject } from '../../json/message.types.ts';
import type { RecallPending } from '../../private/recall/receipts.types.ts';
import type { approvalHolds } from '../approval-holds.ts';
import type { Turn } from '../input/turn-frame.types.ts';
import type { PrivateSession } from '../threads/routine-threads.types.ts';

/** Server authorisation for one request, including its expiry and optional initial input. */
export interface Grant
{
  /** Bind the turn to the credential approved by Server. */
  token: string;
  /** Time in milliseconds since the Unix epoch when the credential expires. */
  expiresAt: number;
  /** Select the approved model or use the task default when absent. */
  model?: string | undefined;
  /** Supply the private exchanges for the session's input checks. */
  context?: JsonObject | undefined;
  /** Carry the prepared text for an authorised Memory turn. */
  initialInput?: string | undefined;
}

/** Resolve a pending report with the approved grant or the reason access failed. */
export type SettleGrant = (grant: Grant | Error) => void;

/** Work still owned by this bridge, indexed by the identifiers on incoming messages. */
export interface TurnRunnerState
{
  /** Find a turn by conversation before a Codex thread is available. */
  preparing: Map<string, Turn>;
  /** Look up running work by thread when Codex sends a notification. */
  running: Map<string, Turn>;
  /** Remember stopped turn ids while asynchronous work finishes. */
  cancelled: Set<string>;
  /** Find the native turn id needed to interrupt a thread. */
  codexTurns: Map<string, string>;
  /** Resolve the pending grant for an acknowledged report sequence. */
  waiting: Map<number, SettleGrant>;
  /** Keep each private process with the turn that owns it. */
  sessions: Map<string, PrivateSession>;
  /** Remember tool refusals until the turn has ended. */
  refusedTools: Set<string>;
}

/** Tell Server which turn is paused without including the private tool arguments. */
type ApprovalWaiting = {
  /** Keep this temporary notice separate from a request to settle an approval. */
  type: typeof ApprovalFrame.Waiting;
  /** Identify the held request on this Computer. */
  approvalId: string;
  /** Identify the conversation that owns the request. */
  conversationId: string;
  /** Identify the running turn that needs an answer. */
  turnId: string;
};

/** A live request for approval or Recall discovery. Neither notice grants access. */
export type TurnSignal = ApprovalWaiting | RecallPending;

type ApprovalHolds = ReturnType<typeof approvalHolds>;

/** Attach live controls when a bridge can forward signals and hold tool requests. */
export interface TurnControls
{
  /** Forward a temporary request through the current connection without journalling it. */
  signal?: (value: TurnSignal) => void;
  /** Release a held request when the thread ends or the caller stops the turn. */
  approvals?: Pick<ApprovalHolds, 'endThread'>
    & Partial<Pick<ApprovalHolds, 'stop' | 'size'>> | undefined;
}
