/** @file Describe the history needed to decide whether tool approval still applies. */
import type { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';

/** Keep the saved conversation and the position covered by that read together. */
export type ApprovalConversationSnapshot = {
  /** Supply saved changes in the order in which they occurred. */
  conversationRows?: StoredEvent[] | undefined;
  /** Record the position covered by the read, even when it returned no rows. */
  conversationPosition?: number | undefined;
};

/** Bind one approval to a request, its saved position and a time limit for access checks. */
export type ApprovalInvalidationRead = {
  /** Identify the tool call and the turn for which consent was requested. */
  request: z.infer<typeof toolApprovalRequestedDataSchema>;
  /** Identify the tool call and the turn for which consent was requested. */
  /** Use the position of the request to find later changes to access. */
  requestPosition: number;
  /** Finish all permission checks before this deadline. */
  deadline: number;
  /** Use the same conversation read for the start and end of the turn. */
  snapshot: ApprovalConversationSnapshot;
};
