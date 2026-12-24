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

/** Identify tool details that can be missing even after the member’s grants were checked. */
export const ToolSection = {
  /** The settings for one or more tools could not be read. */
  Policy: 'tool_policy',
  /** The response could not include every tool. */
  Limits: 'tool_limits',
  /** Current use of the tool could not be checked. */
  Availability: 'use_availability',
} as const;
