/** @file Share the limits and permission checks for preview, load and release. */

import { grantStream } from '@opencrane/authz/members';
import { memoryPolicyServerId } from '@opencrane/events/memory-server-id';
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import type { Scope } from '@opencrane/memory/access/types';
import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';

/** Bound a single initial delivery step. The shorter write check starts after history reads. */
export const initialMemoryStepMs = 10_000;

/** Refuse to start or resume a turn through a preview or a load receipt. */
export const disabledDispatch = 'disabled';

/** Distinguish an unavailable permission service from a denied request. */
export const permissionUnavailable = 'unavailable';

/** Follow catalogue changes that can revoke access to the built-in Memory tools. */
export const memoryCatalogue = `mcp-${memoryPolicyServerId}`;

/** Identify the grant needed to read facts from the selected collection. */
export const readFacts = 'memory_read';

/** Watch both the original tool grant and access to the selected facts before releasing text. */
export function deliverySubjects(binding: ThreadIdentity, scope: Scope)
{
  const toolGrant = grantStream(AssistantGrantResource.ToolServer, memoryPolicyServerId);
  const factGrant = grantStream(readFacts, scope.scopeId);
  return [
    `member-${binding.requester}`,
    `assistant-${binding.assistant}`,
    memoryCatalogue,
    toolGrant,
    factGrant,
  ];
}
