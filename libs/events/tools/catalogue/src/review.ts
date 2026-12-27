/** @file Check saved reviews of a tool server and the rules selected for each tool. */
import { z } from 'zod';

import { digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';

import { accountModeSchema, toolModeSchema } from './modes.ts';

/** Identify the administrator's decisions about a specific revision of a tool catalogue. */
export const ToolReviewEventType = {
  /** Record the definitions and choices the administrator inspected. */
  Reviewed: 'mcp.server_reviewed',
  /** Update one tool's mode for the reviewed connection and revision. */
  ModeSet: 'mcp.tool_mode_set',
  /** Request publication of the reviewed choices. Gateway still has to confirm them. */
  Published: 'mcp.server_published',
  /** Withdraw the published server and close approvals for that revision. */
  Unpublished: 'mcp.server_unpublished',
} as const;

const maxIdentityToolLength = 128;
const maxReviewedTools = 1_000;
const identityTool = id.max(maxIdentityToolLength);
const integer = z.int();

const reviewedTool = z.strictObject({
  name: id,
  revision: digestSchema,
  reviewDigest: digestSchema,
  mode: toolModeSchema,
});
const reviewedTools = z.array(reviewedTool);

/** Record the reviewed catalogue, account choice and mode for each inspected tool. */
export const mcpServerReviewedDataSchema = z.strictObject({
  serverId: id,
  catalogueDigest: digestSchema,
  connectionId: id,
  accountMode: accountModeSchema,
  identityTool: identityTool.optional(),
  policyRevision: integer.nonnegative(),
  reviewedBy: id,
  tools: reviewedTools.max(maxReviewedTools),
});

/** Require a reason code when a reviewer rejects the server. */
export const mcpServerRejectedDataSchema = z.strictObject({
  serverId: id,
  reason: reasonCodeSchema,
});

/** Keep the selected mode and accept older records without a connection or tool revision. */
export const mcpToolModeSetDataSchema = z.strictObject({
  serverId: id,
  toolName: id,
  connectionId: id.optional(),
  toolRevision: digestSchema.optional(),
  mode: toolModeSchema,
  setBy: id,
});
