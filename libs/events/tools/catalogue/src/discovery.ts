/** @file Check discovery and inspection records during tool installation, replay and display. */
import { z } from 'zod';

import { centsSchema, digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';
import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';

import { accountModeSchema } from './modes.ts';

/** Name the discovery results used to decide whether a catalogue still has a current review. */
export const ToolDiscoveryEventType = {
  /** Record the tools found when the server reported its first catalogue. */
  Discovered: 'mcp.server_discovered',
  /** Record a changed catalogue and invalidate the previous review. */
  ToolsChanged: 'mcp.tools_changed',
  /** Record an inspection that found no changes or could not confirm the catalogue. */
  Checked: 'mcp.catalogue_checked',
} as const;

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
/** Discoveries saved before expiry tracking omit both dates. */
interface CatalogueDates {
  /** Date when the first discovery request started. */
  checkedAt?: string | undefined;
  /** Time when another inspection becomes necessary. */
  expiresAt?: string | undefined;
}

/** Accept legacy undated records or a complete inspection window of at most five minutes. */
function validCatalogueDates(value: CatalogueDates) {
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

const integer = z.int();

/** Identify the exact container and workload generation that returned this catalogue. */
export const mcpHostedRunSchema = z.strictObject({
  imageDigest: digestSchema, platform: hostedImagePlatformSchema,
  podUid: id, workloadSpecDigest: digestSchema, runGeneration: integer.positive(),
});
/** Bind a hosted run to its server and the expiry of its admission. */
export const mcpHostedStartObservedSchema = mcpHostedRunSchema.extend({
  serverId: id, admissionExpiresAt: z.iso.datetime(),
});

const maxReportedTools = 1_000;
const maxDefinitionLength = 32_768;
const maxDiscoveryLength = 65_536;
const maxToolCostCents = 0;
const text = z.string();
const serverInfo = z.strictObject({ name: id, version: id });
const discoveryResult = text.max(maxDiscoveryLength);
const rejectedName = text.regex(/^[a-zA-Z0-9_.-]{1,128}$/u);
const rejectedTool = z.strictObject({
  name: rejectedName.optional(),
  revision: digestSchema,
  reason: reasonCodeSchema,
});
const rejectedTools = z.array(rejectedTool);
const rejectedList = rejectedTools.max(maxReportedTools);

const toolCost = centsSchema.max(maxToolCostCents);
const definition = text.max(maxDefinitionLength);
const flag = z.boolean();
const entry = z.strictObject({
  name: id,
  revision: digestSchema,
  reviewed: z.boolean(),
  readOnly: flag.optional(),
  destructive: flag.optional(),
  costCents: toolCost.optional(),
  review: toolReviewSchema.optional(),
  definition: definition.optional(),
});
const entries = z.array(entry);
const toolList = entries.max(maxReportedTools);

const discoveredCatalogue = z.strictObject({
  serverId: id,
  toolCount: integer.nonnegative(),
  schemaDigest: digestSchema,
  serverInfo: serverInfo.optional(),
  checkedAt: catalogueDates.checkedAt.optional(),
  expiresAt: catalogueDates.expiresAt.optional(),
  discoverResult: discoveryResult.optional(),
  rejectedTools: rejectedList.optional(),
  connectionId: id.optional(),
  accountMode: accountModeSchema.optional(),
  hostedRun: mcpHostedRunSchema.optional(),
  tools: toolList.optional(),
});

/** Validate the reported tools and rejected entries before a caller checks their revisions. */
export const mcpServerDiscoveredDataSchema = discoveredCatalogue.refine(validCatalogueDates);

// A registered MCP server's tool list or schemas changed (found by a drift
// check). The computer's own tools are a different event: toolset.changed.
/** Compare the previous and new catalogue digests without requiring a copy of the tools. */
export const mcpToolsChangedDataSchema = z
  .object({ serverId: id, previousSchemaDigest: digestSchema, newSchemaDigest: digestSchema,
    catalogue: mcpServerDiscoveredDataSchema.optional() })
  .strict();
