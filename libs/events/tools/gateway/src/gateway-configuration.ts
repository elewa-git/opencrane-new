/** @file Check the routes a gateway should load and what the running process confirms. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { digestSchema, id } from '@opencrane/events-fields';
import { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';

const rendererVersion = '1';
const maximumMembers = 1000;
const loaded = 'loaded';
const integer = z.int();
const positiveInteger = integer.positive();
const reviewMetadata = { policyRevision: true, reviewedBy: true } as const;
const reviewFields = mcpServerReviewedDataSchema.omit(reviewMetadata);

/** Keep the reviewed tool settings with the revision that authorised publication. */
export const gatewayEntrySchema = reviewFields.extend({ reviewRevision: positiveInteger });

const memberSchema = z.strictObject({
  entry: gatewayEntrySchema,
  changeRef: id,
  sourceSequence: positiveInteger,
  fragmentDigest: digestSchema,
});
const members = z.array(memberSchema);

/** Check the complete set of routes before a worker prepares the gateway file. */
export const gatewayConfigurationSchema = z.strictObject({
  changeRef: id,
  generation: positiveInteger,
  rendererVersion: z.literal(rendererVersion),
  members: members.max(maximumMembers),
  recordDigest: digestSchema,
});

const digestLength = 64;
const changeRef = 'publication-1';
const requested = {
  changeRef,
  generation: 1,
  rendererVersion,
  members: [],
  recordDigest: 'a'.repeat(digestLength),
} satisfies z.infer<typeof gatewayConfigurationSchema>;

/** Register a request to prepare routes for one generation of the gateway. */
export const gatewayConfigurationEvent = event(
  'gateway.configuration_requested', 'gateway',
  'A complete set of reviewed tool entries was saved for gateway preparation.',
  gatewayConfigurationSchema,
  requested,
);

/** Check which process confirmed the exact saved record and rendered configuration. */
export const gatewayObservationSchema = z.strictObject({
  generation: positiveInteger,
  recordDigest: digestSchema,
  configDigest: digestSchema,
  processRef: z.uuid(),
  outcome: z.literal(loaded),
  observedAt: z.iso.datetime(),
});

const processRef = '00000000-0000-4000-8000-000000000001';
const observedAt = '2026-10-14T00:00:00.000Z';
const observed = {
  generation: 1,
  recordDigest: 'a'.repeat(digestLength),
  configDigest: 'b'.repeat(digestLength),
  processRef,
  outcome: loaded,
  observedAt,
} satisfies z.infer<typeof gatewayObservationSchema>;

/** Register the confirmation received from a running gateway. */
export const gatewayObservationEvent = event(
  'gateway.configuration_observed', 'gateway',
  'The running gateway returned the exact saved configuration identity.',
  gatewayObservationSchema,
  observed,
);

/** Tie a tool server receipt to its reviewed entry and the process that loaded it. */
export const mcpConfigurationObservationSchema = z.strictObject({
  serverId: id,
  changeRef: id,
  reviewRevision: positiveInteger,
  fragmentDigest: digestSchema,
  sourceSequence: positiveInteger,
  generation: positiveInteger,
  recordDigest: digestSchema,
  configDigest: digestSchema,
  processRef: z.uuid(),
  observedAt: z.iso.datetime(),
});

const receipt = {
  serverId: 'alpha',
  changeRef,
  reviewRevision: 3,
  fragmentDigest: 'a'.repeat(digestLength),
  sourceSequence: 4,
  generation: 1,
  recordDigest: 'b'.repeat(digestLength),
  configDigest: 'c'.repeat(digestLength),
  processRef,
  observedAt,
};

/** Register the confirmation for one publication on its tool server stream. */
export const mcpConfigurationObservationEvent = event(
  'mcp.configuration_observed', 'mcp',
  'The running gateway confirmed the configuration for this publication request.',
  mcpConfigurationObservationSchema,
  receipt,
);
