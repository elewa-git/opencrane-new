/** @file Check saved reviews of a tool server and the rules selected for each tool. */
import { z } from 'zod';

import { digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';

/** Record the reviewed catalogue, account choice and mode for each inspected tool. */
export const mcpServerReviewedDataSchema = z.object({
  serverId: id, catalogueDigest: digestSchema, connectionId: id,
  accountMode: z.enum(['none', 'personal', 'company']),
  identityTool: z.string().min(1).max(128).optional(),
  policyRevision: z.int().nonnegative(), reviewedBy: id,
  tools: z.array(z.object({ name: id, revision: digestSchema, reviewDigest: digestSchema,
    mode: z.enum(['allow', 'ask', 'block']) }).strict()).max(1000),
}).strict();

/** Require a reason code when a reviewer rejects the server. */
export const mcpServerRejectedDataSchema = z
  .object({ serverId: id, reason: reasonCodeSchema })
  .strict();

/** Keep the selected mode and accept older records without a connection or tool revision. */
export const mcpToolModeSetDataSchema = z
  .object({ serverId: id, toolName: id, connectionId: id.optional(), toolRevision: digestSchema.optional(), mode: z.enum(['allow', 'ask', 'block']), setBy: id })
  .strict();
