/** @file Check discovery and inspection records during tool installation, replay and display. */
import { z } from 'zod';

import { centsSchema, digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';

// Reviewed, credential-free tools declare every safe argument; unknown fields cannot be hidden.
const reviewText = z.string().trim().min(1).max(500);
const toolReviewSchema = z.object({
  action: reviewText, consequence: reviewText, targetArgument: id,
  fields: z.array(z.string().regex(/^[a-zA-Z][\w-]{0,63}$/u)).min(1).max(20),
  stepUp: z.boolean().default(false),
}).strict();

const catalogueDates = {
  checkedAt: z.iso.datetime(), expiresAt: z.iso.datetime(),
};
/** Accept legacy undated records or a complete inspection window of at most five minutes. */
function validCatalogueDates(value: { checkedAt?: string | undefined; expiresAt?: string | undefined }) {
  if (value.checkedAt === undefined && value.expiresAt === undefined) return true;
  if (!value.checkedAt || !value.expiresAt) return false;
  const age = Date.parse(value.expiresAt) - Date.parse(value.checkedAt);
  return age >= 0 && age <= 300_000;
}

/** Record whether the catalogue stayed unchanged or inspection failed with a reason code. */
export const mcpCatalogueCheckedDataSchema = z.discriminatedUnion('outcome', [
  z.object({ serverId: id, outcome: z.literal('unchanged'), schemaDigest: digestSchema,
    ...catalogueDates }).strict().refine(validCatalogueDates),
  z.object({ serverId: id, outcome: z.literal('failed'), checkedAt: z.iso.datetime(),
    reason: reasonCodeSchema }).strict(),
]);

/** Identify the exact container and workload generation that returned this catalogue. */
export const mcpHostedRunSchema = z.strictObject({
  imageDigest: digestSchema, platform: z.enum(['linux/amd64', 'linux/arm64']),
  podUid: id, workloadSpecDigest: digestSchema, runGeneration: z.int().positive(),
});
/** Bind a hosted run to its server and the expiry of its admission. */
export const mcpHostedStartObservedSchema = mcpHostedRunSchema.extend({
  serverId: id, admissionExpiresAt: z.iso.datetime(),
});

/** Validate the reported tools and rejected entries before a caller checks their revisions. */
export const mcpServerDiscoveredDataSchema = z
  .object({
    serverId: id,
    toolCount: z.int().nonnegative(),
    schemaDigest: digestSchema,
    serverInfo: z.object({ name: id, version: id }).strict().optional(),
    checkedAt: catalogueDates.checkedAt.optional(),
    expiresAt: catalogueDates.expiresAt.optional(),
    discoverResult: z.string().max(65536).optional(),
    rejectedTools: z.array(z.object({ name: z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/u).optional(),
      revision: digestSchema, reason: reasonCodeSchema }).strict()).max(1000).optional(),
    connectionId: id.optional(),
    accountMode: z.enum(['none', 'personal', 'company']).optional(),
    hostedRun: mcpHostedRunSchema.optional(),
    tools: z.array(z.object({ name: id, revision: digestSchema, reviewed: z.boolean(),
      readOnly: z.boolean().optional(), destructive: z.boolean().optional(), costCents: centsSchema.max(0).optional(), review: toolReviewSchema.optional(), definition: z.string().max(32768).optional() }).strict()).max(1000).optional(),
  })
  .strict().refine(validCatalogueDates);

// A registered MCP server's tool list or schemas changed (found by a drift
// check). The computer's own tools are a different event: toolset.changed.
/** Compare the previous and new catalogue digests without requiring a copy of the tools. */
export const mcpToolsChangedDataSchema = z
  .object({ serverId: id, previousSchemaDigest: digestSchema, newSchemaDigest: digestSchema,
    catalogue: mcpServerDiscoveredDataSchema.optional() })
  .strict();
