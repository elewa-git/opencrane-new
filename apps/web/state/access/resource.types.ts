/** @file Identify the kind of resource named by a member, group or assistant grant. */

import { sharedAssistantListSchema } from '@opencrane/protocol-agents-shared';

const assistantGrants = sharedAssistantListSchema.shape.rows.element.shape.grants.unwrap();
const resources = assistantGrants.element.shape.resourceType.enum;

/** Translate recognised resource types while retaining older grants in access reviews. */
export const GrantResource = {
  /** A group may use a model offered by a provider. */
  Model: resources.model,
  /** A tool server appears as an integration in the directory. */
  ToolServer: resources.mcp_server,
  /** An assistant may act for the group named on the grant. */
  Assistant: 'assistant',
} as const;
