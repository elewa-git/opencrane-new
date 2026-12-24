/** @file Define the settings and live computer reply used to check saved approvals. */
import type { EventStore } from '@opencrane/event-store';
import type { Query } from '@opencrane/projections';

/** Describe a call the original computer confirms it still holds. */
export interface RetainedCall {
  /** Identify the original approval being checked. */
  approvalId: string;
  /** Match the turn that started the call. */
  turnId: string;
  /** Keep the provider’s reference to this particular attempt. */
  callId: string;
  /** Match the chat in which the member approved the call. */
  conversationId: string;
  /** Require the same computer that first held the request. */
  computerId: string;
  /** Reject the reply if the computer has restarted. */
  generation: number;
  /** Name the tool service selected for this call. */
  serverId: string;
  /** Match the selected account on that service. */
  connectionId: string;
  /** Match the exact tool the member agreed to run. */
  toolName: string;
  /** Limit how long this reply can establish that the call is waiting. */
  expiresAt: string;
}

/** Ask the original computer whether it still holds this assistant's call. */
export type ReadRetainedCall = (approvalId: string, assistantId: string,
    computerId: string) => Promise<RetainedCall | undefined>;

/** Read requests and check for a waiting call without taking the rest of the chat settings. */
export type ApprovalRequestOptions = {
  /** Restrict approval records to this installation. */
  silo: string;
  /** Read the events that establish whether the approval is still valid. */
  store: EventStore;
  /** Find the saved requests in the audit index. */
  db: Query;
  /** Ask the computer for fresh evidence before offering a retry. */
  retainedCall?: ReadRetainedCall;
};
