/** @file Describe how callers ask for one approval or a list of approval cards. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ApprovalConversationSnapshot } from '@opencrane/tools-approval-withdrawal/types';
import type { DecisionConversationReader } from '@opencrane/models-decisions-conversation';

/** Choose how one approval is read and whether the read may save an expiry or cancellation. */
export interface ApprovalReadOptions extends ApprovalConversationSnapshot {
  /** Return the ending event instead of saving it, so the caller can check access first. */
  deferInvalidation?: boolean;
  /** Time used to decide whether the request has expired. */
  now?: Date;
  /** Moment at which reading must stop. */
  deadline?: number;
  /** Read only the turn's events instead of the whole conversation. */
  conversationHistory?: DecisionConversationReader | undefined;
}

/** Choose which approval cards a member sees in a conversation. */
export interface ApprovalCardsOptions extends ApprovalReadOptions {
  /** Events already loaded by the caller, from which the requests are found. */
  approvalRows: StoredEvent[];
  /** Leave out other people's requests, for example in a shared child conversation. */
  requesterOnly?: boolean;
  /** Show an ended request as ended without saving that change. */
  readOnly?: boolean;
}
