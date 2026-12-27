/** @file Check whether a saved review matches the configuration loaded by the gateway. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { mcpPublicationIntentDataSchema } from '@opencrane/events-tools-catalogue/publication';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

/** Check what Server has confirmed about the latest publication. */
export const PublicationResult = {
  /** Server confirmed the publication and returned the matching evidence. */
  Ready: 'ready',
  /** Wait for the reviewed tools to become available. */
  Applying: 'applying',
  /** Check the original change before assuming publication succeeded. */
  Unknown: 'unknown',
  /** Calls remain paused until an administrator finishes the review. */
  Disabled: 'disabled',
} as const;

const text = z.string();
const digest = text.regex(/^[a-f0-9]{64}$/u);
const integer = z.int();
const evidence = z.object({
  status: z.string(),
  changeRef: recordIdSchema,
  generation: integer.positive(),
  fragmentDigest: digest,
  recordDigest: digest,
  configDigest: digest,
  requestedAt: z.iso.datetime(),
  observedAt: z.iso.datetime(),
});

const readySchema = evidence.extend({ status: z.literal(PublicationResult.Ready) });
const pendingSchema = z.object({
  status: z.enum([PublicationResult.Applying, PublicationResult.Unknown]),
  changeRef: recordIdSchema,
});
const disabledSchema = z.object({ status: z.literal(PublicationResult.Disabled) });

/** Distinguish a pending publication from one with complete gateway evidence. */
export const toolPublicationStatusSchema = z.discriminatedUnion('status', [
  readySchema, pendingSchema, disabledSchema,
]);

/** A publication names the review the person saw and the stream position they read. */
export const toolPublicationCommandSchema = mcpPublicationIntentDataSchema.pick({
  commandId: true, expectedSequence: true, reviewRevision: true,
});

/** Require evidence that the current published settings have taken effect. */
export function isReadyPublication(
  raw: z.input<typeof evidence>, policy: ToolPolicy | undefined, requireIntent = false,
): boolean
{
  const parsed = readySchema.safeParse(raw);
  if (!parsed.success || !policy?.expiresAt)
  {
    return false;
  }
  const status = parsed.data;
  const now = Date.now();
  if (Date.parse(policy.expiresAt) <= now)
  {
    return false;
  }
  const observedAt = Date.parse(status.observedAt);
  if (observedAt > now || Date.parse(status.requestedAt) > observedAt)
  {
    return false;
  }
  if (policy.publication)
  {
    const matchesIntent = policy.publication.commandId === status.changeRef &&
      policy.publication.fragmentDigest === status.fragmentDigest &&
      policy.publication.reviewRevision === policy.reviewRevision;
    if (!matchesIntent)
    {
      return false;
    }
    return !requireIntent || matchesObservation(policy, status);
  }
  return !requireIntent;
}

/** Check that the configuration receipt describes this publication. */
function matchesObservation(policy: ToolPolicy, status: z.infer<typeof readySchema>): boolean
{
  const receipt = policy.configurationObservation;
  if (!receipt || !policy.publication)
  {
    return false;
  }
  const sameReview = receipt.serverId === policy.serverId &&
    receipt.changeRef === status.changeRef && receipt.reviewRevision === policy.reviewRevision &&
    receipt.fragmentDigest === status.fragmentDigest;
  const sameGeneration = receipt.generation === status.generation &&
    receipt.recordDigest === status.recordDigest && receipt.configDigest === status.configDigest &&
    receipt.observedAt === status.observedAt;
  return sameReview && sameGeneration &&
    receipt.sourceSequence > policy.publication.expectedSequence &&
    receipt.sourceSequence <= policy.sequence;
}
