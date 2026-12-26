/** @file Validate a Computer command report before adding it to conversation history. */
import { z } from 'zod';

import { commandActivityLabels } from '@opencrane/events-conversations-reports/command-labels';
import { digestSchema, id } from '@opencrane/events-fields';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';

const maximumPreviewLength = 32_768;
const minimumExitCode = 0;
const maximumExitCode = 255;
const integer = z.int();
const nonNegativeExitCode = integer.min(minimumExitCode);
const commandViewSchema = z.strictObject({
  preview: storageSafeTextSchema.max(maximumPreviewLength),
});

/** Accept only the descriptions the Computer can send in place of command text. */
export const commandActivityLabelSchema = z.enum(commandActivityLabels);

/** Record the command digest and outcome with an optional redacted preview. */
export const agentCommandRanDataSchema = z.strictObject({
  conversationId: id,
  turnId: id,
  commandDigest: digestSchema,
  exitCode: nonNegativeExitCode.max(maximumExitCode),
  activityLabel: commandActivityLabelSchema.optional(),
  view: commandViewSchema.optional(),
});
