/** @file Check discovery and inspection records during tool installation, replay and display. */
import { z } from 'zod';

import { centsSchema, digestSchema, id, reasonCodeSchema } from '@opencrane/events-fields';
import { hostedImagePlatformSchema } from '@opencrane/events-tools-registration/platform';

import { accountModeSchema } from './modes.ts';

/** Name the discovery results used to decide whether a catalogue still has a current review. */
export const ToolDiscoveryEventType = {
  /** Identify the hosted workload that must supply the next catalogue. */
  HostedStartObserved: 'mcp.hosted_start_observed',
  /** Record the tools found when the server reported its first catalogue. */
  Discovered: 'mcp.server_discovered',
  /** Record a changed catalogue and invalidate the previous review. */
  ToolsChanged: 'mcp.tools_changed',
  /** Record an inspection that found no changes or could not confirm the catalogue. */
  Checked: 'mcp.catalogue_checked',
} as const;

/** Tell readers whether the inspection could confirm the previous catalogue digest. */
export const ToolInspectionOutcome = {
  /** Confirm that the previous digest still describes the available tools. */
  Unchanged: 'unchanged',
  /** Report why inspection could not confirm the tools. Never extend the previous expiry. */
  Failed: 'failed',
} as const;

/** Require a fresh inspection within five minutes of the first discovery request. */
export const maxCatalogueLifetimeMs = 300_000;

/** Limit each explanation that a reviewer sees before choosing a tool. */
const maxReviewLength = 500;
/** Limit the number of arguments shown to the person checking a request. */
const maxReviewFields = 20;
const text = z.string();
const flag = z.boolean();
const trimmedText = text.trim();
const nonemptyText = trimmedText.min(1);
const reviewText = nonemptyText.max(maxReviewLength);

// List every argument the tool can receive so a reviewer can see the full request.
const fieldName = text.regex(/^[a-zA-Z][\w-]{0,63}$/u);
const fieldNames = z.array(fieldName);
const requiredFields = fieldNames.min(1);
const toolReviewSchema = z.strictObject({
  action: reviewText,
  consequence: reviewText,
  targetArgument: id,
  fields: requiredFields.max(maxReviewFields),
  stepUp: flag.default(false),
});

const catalogueDates = {
  checkedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
};

/** Discoveries saved before expiry tracking omit both dates. */
interface CatalogueDates {
  /** Date when the first discovery request started. */
  checkedAt?: string | undefined;
  /** Time when another inspection becomes necessary. */
  expiresAt?: string | undefined;
}

/** Accept legacy undated records or a complete inspection window of at most five minutes. */
function validCatalogueDates(value: CatalogueDates)
{
  if (value.checkedAt === undefined && value.expiresAt === undefined)
    return true;
  if (!value.checkedAt || !value.expiresAt)
    return false;
  const age = Date.parse(value.expiresAt) - Date.parse(value.checkedAt);
  return age >= 0 && age <= maxCatalogueLifetimeMs;
}

const confirmedCatalogue = z.strictObject({
  serverId: id,
  outcome: z.literal(ToolInspectionOutcome.Unchanged),
  schemaDigest: digestSchema,
  ...catalogueDates,
});
const failedInspection = z.strictObject({
  serverId: id,
  outcome: z.literal(ToolInspectionOutcome.Failed),
  checkedAt: catalogueDates.checkedAt,
  reason: reasonCodeSchema,
});

/** Record whether the catalogue stayed unchanged or inspection failed with a reason code. */
export const mcpCatalogueCheckedDataSchema = z.discriminatedUnion('outcome', [
  confirmedCatalogue.refine(validCatalogueDates),
  failedInspection,
]);

const integer = z.int();

/** Identify the exact container and workload generation that returned this catalogue. */
export const mcpHostedRunSchema = z.strictObject({
  imageDigest: digestSchema, platform: hostedImagePlatformSchema,
  podUid: id, workloadSpecDigest: digestSchema, runGeneration: integer.positive(),
});

type HostedRun = z.infer<typeof mcpHostedRunSchema>;

/** Match a checked catalogue to its admitted workload even if the database reordered fields. */
export function sameHostedRun(saved: HostedRun | undefined, current: HostedRun): boolean
{
  return saved !== undefined
    && saved.imageDigest === current.imageDigest
    && saved.platform === current.platform
    && saved.podUid === current.podUid
    && saved.workloadSpecDigest === current.workloadSpecDigest
    && saved.runGeneration === current.runGeneration;
}

/** Bind a hosted run to its server and the expiry of its admission. */
export const mcpHostedStartObservedSchema = mcpHostedRunSchema.extend({
  serverId: id, admissionExpiresAt: z.iso.datetime(),
});

const maxReportedTools = 1_000;
const maxDefinitionLength = 32_768;
const maxDiscoveryLength = 65_536;
const maxToolCostCents = 0;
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
const entry = z.strictObject({
  name: id,
  revision: digestSchema,
  reviewed: flag,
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

/** Compare the previous and new catalogue digests without requiring a copy of the tools. */
export const mcpToolsChangedDataSchema = z.strictObject({
  serverId: id,
  previousSchemaDigest: digestSchema,
  newSchemaDigest: digestSchema,
  catalogue: mcpServerDiscoveredDataSchema.optional(),
});
