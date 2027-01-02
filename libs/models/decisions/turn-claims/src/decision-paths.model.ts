/** @file Share the private permission routes between Agent Gateway and Approver. */

import { memoryPolicyConnectionId, memoryPolicyServerId } from '@opencrane/events-memory-recall/server';

/** Keep private tool requests under the route recognised by both services. */
const toolPrefix = '/authorize/mcp/';

/** Name the routes the private listener must recognise before checking a request. */
export const DecisionPath = {
  /** Check a model request made before managed providers were enabled. */
  Model: '/authorize',
  /** Require a managed provider binding for this model request. */
  Managed: '/authorize/models/managed',
  /** Check a tool server and its connection before creating a permit. */
  Tool: toolPrefix,
  /** Sign the result of a permitted Memory read. */
  Memory: `${toolPrefix}${memoryPolicyServerId}/${memoryPolicyConnectionId}`,
} as const;
