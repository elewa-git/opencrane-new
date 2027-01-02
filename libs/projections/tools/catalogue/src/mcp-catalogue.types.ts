/** @file Describe the columns used to display a saved MCP server in the tool register. */
import type { z } from 'zod';

import type { ToolServerSource } from '@opencrane/events-tools-registration/source';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

/** Read the latest saved facts and the tool modes joined by the register query. */
export type McpCatalogueRow = {
  /** Identify the registered server within this silo. */
  server_id: string;
  /** Distinguish a remote address from an installed image. */
  source_kind: ToolServerSource;
  /** Keep the original address or image reference private when preparing the label. */
  locator: string;
  /** Name the catalogue entry when the administrator chose one. */
  catalogue_ref: string | null;
  /** Use the name from discovery when the server supplied it. */
  server_name: string | null;
  /** Use the version from discovery before falling back to an image digest. */
  server_version: string | null;
  /** Limit the visible count of available tools to the number discovered. */
  tool_count: number | null;
  /** Record the last change to the registration or its publication. */
  lifecycle: string;
  /** Record the time of that change in the event log. */
  changed_at: string;
  /** Keep earlier saved choices available when a policy has no tool list. */
  modes: ToolPolicy['tools'][number]['mode'][] | null;
  /** Check stored JSON with the policy schema before relying on any access choice. */
  policy?: z.core.util.JSONType | ToolPolicy;
  /** Explain a refusal to list tools when discovery recorded a reason. */
  rejection_reason?: string | null;
};
