/** @file Describe a tool call that waits for its requester to approve it. */
import type { z } from 'zod';
import type { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import type { mcpPolicy } from '@opencrane/tools-mcp-policy';

/** The saved request, including the exact review the member was shown. */
export type Request = z.infer<typeof toolApprovalRequestedDataSchema>;

/** The administrator's rule for the tool and the arguments of this call. */
export type Policy = Awaited<ReturnType<typeof mcpPolicy>> & {
  /** Digest of the route and account, so an approval ends if either is replaced. */
  dispatchBinding?: string;
};

/** Say who asked and in which turn, so an approval cannot be used for another call. */
export type Binding = Pick<Request, 'requesterId' | 'conversationId' | 'turnId' | 'assistantId' | 'serverId' | 'connectionId'>;

/**
 * Check the caller's access again just before a write. It throws when access has changed.
 * The deadline, when present, also limits the write that follows.
 */
export type FreshAuthority = (() => Promise<void>) & {
  /** Moment at which this access check stops being recent enough. */
  deadline?: number;
};
