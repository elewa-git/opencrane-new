/** @file Save each server's latest policy and stage in the tool register as events are replayed. */
import { OAuthEventType } from '@opencrane/events-connections/oauth';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';
import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { GatewayEventType } from '@opencrane/events-tools-gateway';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { CatalogueStage } from '@opencrane/projections-tools-catalogue/status';
import type { McpCatalogueRow } from '@opencrane/projections-tools-catalogue/types';
import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';
import { emptyToolPolicy, applyToolPolicy } from '@opencrane/projections-tools-policy';

import { createPublicationRecords, applyPublicationRecord } from './publication-status.ts';
import type { McpCatalogueTables } from './models/mcp-catalogue-tables.model.ts';

/** Give the same message for any event that the register cannot use. */
const invalidEvent = 'Invalid MCP event data';

/** List the events that can change a server’s saved policy. */
const eventTypes = new Set<string>([
  HostedImageEventType.CheckRequested, HostedImageEventType.Checked, GatewayEventType.MemberObserved,
  ToolAdmissionEventType.DispatchAdmitted, ToolDiscoveryEventType.Checked,
  ToolDiscoveryEventType.HostedStartObserved,
  ToolRegistrationEventType.Registered,
  ToolDiscoveryEventType.Discovered, ToolRegistrationEventType.Rejected, ToolReviewEventType.Reviewed,
  ToolReviewEventType.Published, ToolReviewEventType.Unpublished, ToolReviewEventType.ModeSet,
  ToolDiscoveryEventType.ToolsChanged,
  OAuthEventType.ConfigurationRecorded,
]);

/** List the events that change the policy but not the details shown in the register. */
const policyOnlyEvents = new Set<string>([
  HostedImageEventType.CheckRequested, HostedImageEventType.Checked, ToolDiscoveryEventType.Checked,
  ToolDiscoveryEventType.HostedStartObserved,
  ToolReviewEventType.Reviewed, ToolAdmissionEventType.DispatchAdmitted,
  OAuthEventType.ConfigurationRecorded,
  GatewayEventType.MemberObserved,
]);

/** Name the tables that the register reads. */
const live = {
  catalogue: 'mcp_catalogue',
  toolModes: 'mcp_tool_modes',
  publications: 'mcp_publication_records',
} satisfies McpCatalogueTables;

/** Keep the rebuild separate from the tables serving live catalogue requests. */
export const replayMcpCatalogueTables = {
  catalogue: 'mcp_catalogue_replay',
  toolModes: 'mcp_tool_modes_replay',
  publications: 'mcp_publication_records_replay',
} satisfies McpCatalogueTables;

/** Read a required registration or tool field after the event schema has accepted the data. */
function field(data: EventPayload, name: string): string
{
  const value = data[name];
  if (typeof value !== 'string')
    throw new Error(`Missing MCP ${name}`);
  return value;
}

/** Store an absent catalogue reference or rejection reason as a null database column. */
function optionalField(data: EventPayload, name: string): string | null
{
  const value = data[name];
  if (value === undefined)
    return null;
  if (typeof value !== 'string')
    throw new Error(`Invalid MCP ${name}`);
  return value;
}

/** Keep the previous server name and version when only the tool list has changed. */
function catalogueDetails(type: string, policy: ToolPolicy)
{
  const catalogue = policy.catalogue;
  const discovered = type === ToolDiscoveryEventType.Discovered;
  const info = discovered ? catalogue?.serverInfo : undefined;
  return {
    count: catalogue?.toolCount ?? null,
    name: info?.name ?? null,
    version: info?.version ?? null,
  };
}

/** Keep the publication records, catalogue and mode choices together when preparing a rebuild. */
async function createCatalogueTables(db: Query, tables: McpCatalogueTables)
{
  await createPublicationRecords(db, tables.publications);
  await db.query(`CREATE TABLE IF NOT EXISTS ${tables.catalogue} (
      silo TEXT NOT NULL, server_id TEXT NOT NULL, source_kind TEXT NOT NULL,
      locator TEXT NOT NULL, catalogue_ref TEXT, server_name TEXT, server_version TEXT,
      tool_count INTEGER, lifecycle TEXT NOT NULL,
      changed_at TEXT NOT NULL, position BIGINT NOT NULL,
      PRIMARY KEY (silo, server_id))`);
  await db.query(`ALTER TABLE ${tables.catalogue} ADD COLUMN IF NOT EXISTS policy JSONB`);
  await db.query(`ALTER TABLE ${tables.catalogue} ADD COLUMN IF NOT EXISTS rejection_reason TEXT`);
  await db.query(`CREATE TABLE IF NOT EXISTS ${tables.toolModes} (
      silo TEXT NOT NULL, server_id TEXT NOT NULL, tool_name TEXT NOT NULL, mode TEXT NOT NULL,
      PRIMARY KEY (silo, server_id, tool_name))`);
}

/** Record event facts for the live register or for a separate replay. */
function mcpCatalogueProjection(name: string, tables: McpCatalogueTables): Projection
{
  return {
    name,
    /** Prepare tables for both older registrations and newer policies. */
    async create(db)
    {
      await createCatalogueTables(db, tables);
    },
    /** Remove only the projection tables selected for this rebuild. */
    async drop(db)
    {
      await db.query(`DROP TABLE IF EXISTS ${tables.publications}`);
      await db.query(`DROP TABLE IF EXISTS ${tables.toolModes}`);
      await db.query(`DROP TABLE IF EXISTS ${tables.catalogue}`);
    },
    /** Record publication changes and update the affected catalogue entry during replay. */
    async apply(db, event, position)
    {
      await applyPublicationRecord(db, tables.publications, event, position);
      if (!eventTypes.has(event.type))
        return;
      const definition = getEventDefinition(event.type);
      if (!definition)
        throw new Error(invalidEvent);
      const data = definition.dataSchema.parse(event.data);
      const serverId = field(data, 'serverId');
      if (event.subject !== `mcp-${serverId}`)
        throw new Error('MCP subject mismatch');
      const existing = await db.query<Pick<McpCatalogueRow, 'server_id' | 'policy'>>(
        `SELECT server_id, policy FROM ${tables.catalogue} WHERE silo = $1 AND server_id = $2`,
        [event.silo, serverId]);
      const savedPolicy = existing.rows[0]?.policy;
      const current = savedPolicy ? toolPolicySchema.parse(savedPolicy) : emptyToolPolicy();
      const policy = applyToolPolicy(current, event, position);
      if (event.type === ToolRegistrationEventType.Registered)
      {
        await db.query(`INSERT INTO ${tables.catalogue}
        (silo, server_id, source_kind, locator, catalogue_ref, server_name, server_version,
        tool_count, lifecycle, changed_at, position, policy)
        VALUES ($1, $2, $3, $4, $5, NULL, NULL, NULL, $6, $7, $8, $9)
        ON CONFLICT (silo, server_id) DO UPDATE SET source_kind = $3, locator = $4,
        catalogue_ref = $5, server_name = NULL, server_version = NULL,
        tool_count = NULL, lifecycle = $6, changed_at = $7, position = $8, policy = $9`,
        [event.silo, serverId, field(data, 'kind'), field(data, 'locator'),
          optionalField(data, 'catalogueRef'), CatalogueStage.Registered,
          event.time, position, JSON.stringify(policy)]);
        return;
      }
      if (!existing.rows.length)
        throw new Error('MCP event requires a registered server');
      await db.query(`UPDATE ${tables.catalogue} SET policy = $3 WHERE silo = $1 AND server_id = $2`,
        [event.silo, serverId, JSON.stringify(policy)]);
      if (policyOnlyEvents.has(event.type))
        return;
      if (event.type === ToolReviewEventType.ModeSet)
      {
        await db.query(`INSERT INTO ${tables.toolModes} VALUES ($1, $2, $3, $4)
        ON CONFLICT (silo, server_id, tool_name) DO UPDATE SET mode = $4`,
        [event.silo, serverId, field(data, 'toolName'), field(data, 'mode')]);
        return;
      }
      const lifecycle = catalogueLifecycle(event.type, policy.published);
      const details = catalogueDetails(event.type, policy);
      const reason = optionalField(data, 'reason');
      await db.query(`UPDATE ${tables.catalogue} SET lifecycle = $3,
      tool_count = COALESCE($4, tool_count), server_name = COALESCE($5, server_name),
      server_version = COALESCE($6, server_version), changed_at = $7,
      position = $8, rejection_reason = $9
      WHERE silo = $1 AND server_id = $2`,
      [event.silo, serverId, lifecycle, details.count, details.name, details.version,
        event.time, position, reason]);
    },
  };
}

/** Keep a server in discovery until its reviewed publication is available. */
function catalogueLifecycle(type: string, published: boolean)
{
  switch (type)
  {
    case ToolDiscoveryEventType.Discovered:
      return CatalogueStage.Discovered;
    case ToolDiscoveryEventType.ToolsChanged:
      return CatalogueStage.ToolsChanged;
    case ToolRegistrationEventType.Rejected:
      return CatalogueStage.Rejected;
    case ToolReviewEventType.Published:
      return published ? CatalogueStage.Published : CatalogueStage.Discovered;
    case ToolReviewEventType.Unpublished:
      return CatalogueStage.Unpublished;
    default:
      throw new Error(invalidEvent);
  }
}

/** Apply saved tool changes to the live register. */
export const mcpCatalogue = mcpCatalogueProjection('mcp catalogue', live);

/** Rebuild the same register in separate tables for verification. */
export const replayMcpCatalogue = mcpCatalogueProjection(
  'mcp catalogue-replay', replayMcpCatalogueTables,
);
