/** @file Describe the Memory request being checked and the facts read before the check. */
import type { decisionActivity } from '@opencrane/models-decisions-activity';
import type { savedMemoryPolicy } from '@opencrane/tools-mcp-policy';

/** Hold the parsed Memory request, or just the details needed to check its permission. */
export type MemoryPermission = Parameters<typeof savedMemoryPolicy>[2];

/** Hold the history read before the access check, so the check itself stays short. */
export type PreparedMemoryReads = {
  /** Give the turn's conversation and computer, with a check for later changes. */
  activity: Awaited<ReturnType<typeof decisionActivity>>;
  /** Tell whether the permission service has applied a saved event. */
  applied: (eventId: string) => Promise<boolean>;
};
