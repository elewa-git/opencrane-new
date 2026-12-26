/** @file Validate a Computer command report before adding it to conversation history. */
import { z } from 'zod';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { digestSchema, id } from '@opencrane/events-fields';
import { commandActivityLabels } from '@opencrane/events-conversations-reports/command-labels';

/** Accept only the descriptions the Computer can send in place of command text. */
export const commandActivityLabelSchema = z.enum(commandActivityLabels);
const commandViewSchema = z.object({ preview: storageSafeTextSchema.max(32768) }).strict();

/** Record the command digest and outcome with an optional redacted preview. */
export const agentCommandRanDataSchema = z.object({
  conversationId: id,
  turnId: id,
  commandDigest: digestSchema,
  exitCode: z.int().min(0).max(255),
  activityLabel: commandActivityLabelSchema.optional(),
  view: commandViewSchema.optional(),
}).strict();
