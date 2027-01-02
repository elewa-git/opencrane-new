/** @file Define the settings and live computer reply used to check saved approvals. */
import type { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import type {
  ActivityReadOptions,
} from '@opencrane/models-decisions-activity/models/turn-activity';
import type { Query } from '@opencrane/projections/db';
import type { waitingSchema } from '@opencrane/protocol-tools-approvals/waiting';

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

/** Scope every history read to one installation and its event store. */
export type ApprovalHistory = {
  /** Restrict approval records to this installation. */
  silo: string;
  /** Read the events that establish whether the approval is still valid. */
  store: EventStore;
};

/** Read requests and check for a waiting call without taking the rest of the chat settings. */
export type ApprovalRequestOptions = ApprovalHistory & {
  /** Find the saved requests in the audit index. */
  db: Query;
  /** Ask the computer for fresh evidence before offering a retry. */
  retainedCall?: ReadRetainedCall;
};

/** Allow a deadline alone or the chat reader that shares that deadline. */
export type ApprovalReadOptions = number | ActivityReadOptions;

/** Compare positions before reading a request, when the tool service may still be unknown. */
export type ApprovalPositions = {
  /** Remember which approval event the bridge has checked. */
  approvalHead: number;
  /** Detect a stop or a replacement of the original computer. */
  computerHead: number;
  /** Notice a later change in the turn or conversation. */
  conversationHead: number;
  /** Notice when the original participant loses access. */
  participationHead: number;
  /** Check the selected tool's policy once the service is known. */
  policyHead: number | undefined;
};

/** Require a policy position once the request has identified the tool service. */
export type CheckedApprovalPositions = ApprovalPositions & {
  /** Keep the event position from before the policy check. */
  policyHead: number;
};

/** Track saved event positions and pending checks for one waiting call. */
export type Waiting = z.infer<typeof waitingSchema> & Partial<CheckedApprovalPositions> & {
  /** Select the service whose policy the bridge should watch. */
  serverId?: string;
  /** Avoid reading individual streams until some event has arrived. */
  overallHead?: number;
  /** Wait until this time in milliseconds before another read. */
  retryAt?: number;
  /** Space failed reads apart by this many milliseconds. */
  retryDelay?: number;
  /** Check expiry at this time even if no event has arrived. */
  expiresAt?: number;
  /** Keep at most one active check for each waiting call. */
  pending?: Promise<void> | undefined;
  /** Avoid sending the same outcome twice on this connection. */
  outcomeSent?: boolean;
};
