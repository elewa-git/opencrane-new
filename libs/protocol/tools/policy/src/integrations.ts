/** @file Check the reviewed tool modes and the policy Server returns after a save. */
import { z } from 'zod';

import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import {
  ToolMode,
  accountModeSchema,
  toolModeSchema,
} from '@opencrane/events-tools-catalogue/modes';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import { mcpConfigurationObservationSchema } from '@opencrane/events-tools-gateway';
import { appendStatusSchema } from '@opencrane/protocol-record-receipts/progress';
import type { ToolPolicy } from './integrations.types.ts';

const text = z.string();
const nullableId = text.nullable();
const optionalId = nullableId.default(null);
const flag = z.boolean();
const optionalFlag = flag.optional();
const integer = z.int();
const revision = integer.positive();
const sequence = integer.nonnegative();
const firstPolicyRevision = 0;
const maximumIdentityToolLength = 128;
const nonEmptyName = text.min(1);
const identityToolName = nonEmptyName.max(maximumIdentityToolLength);
const optionalCatalogue = mcpServerDiscoveredDataSchema.nullable();
const catalogue = optionalCatalogue.default(null);
const timestamp = z.iso.datetime();
const optionalTimestamp = timestamp.nullable();
const catalogueTime = optionalTimestamp.default(null);

const freeOfCharge = z.literal(0);
const suggestedMode = z.enum([ToolMode.Allow, ToolMode.Ask]);
const policyTool = z.object({
  name: text,
  revision: text,
  reviewed: flag,
  readOnly: flag,
  costCents: freeOfCharge.optional(),
  mode: toolModeSchema,
  suggestion: suggestedMode,
});

/** Read a server policy with its saved choices and the narrower suggestions shown at review. */
export const toolPolicySchema = z.object({
  silo: optionalId,
  serverId: optionalId,
  connectionId: nullableId,
  accountMode: accountModeSchema.nullable(),
  identityTool: identityToolName.optional(),
  startupReviewRequired: optionalFlag,
  rejected: optionalFlag,
  published: flag,
  driftHeld: optionalFlag,
  reviewRevision: revision.optional(),
  publication: mcpPublicationIntentDataSchema.optional(),
  publicationRevision: revision.optional(),
  hostedRun: mcpServerDiscoveredDataSchema.shape.hostedRun.optional(),
  admissionExpiresAt: timestamp.optional(),
  configurationObservation: mcpConfigurationObservationSchema.optional(),
  sequence,
  policyRevision: sequence.default(firstPolicyRevision),
  catalogue,
  previousCatalogue: catalogue,
  checkedAt: catalogueTime,
  expiresAt: catalogueTime,
  tools: z.array(policyTool),
});

const policyObject = z.custom<object>(z.util.isObject);

/** Read the reply status without trusting the nested policy before its own check. */
export const toolPolicyReplySchema = z.object({
  status: text,
  policy: policyObject.optional(),
});

const missingPolicy = 'The save reply did not include a policy';

/** An appended tool choice must include a complete saved policy. */
export function readSavedToolPolicy(rawReply: z.input<typeof toolPolicyReplySchema>): ToolPolicy
{
  if (!rawReply?.policy || !appendStatusSchema.safeParse(rawReply.status).success)
    throw new Error(missingPolicy);
  return toolPolicySchema.parse(rawReply.policy);
}
