/** @file Rebuild the tool register and show each server's latest policy and availability. */
import { OAuthEventType } from '@opencrane/events-connections/oauth';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';
import { ToolDiscoveryEventType } from '@opencrane/events-tools-catalogue';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { ToolReviewEventType } from '@opencrane/events-tools-catalogue/review';
import { GatewayEventType } from '@opencrane/events-tools-gateway';
import { ToolRegistrationEventType } from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { createPublicationRecords, applyPublicationRecord } from './publication-status.ts';
import { emptyToolPolicy, applyToolPolicy, isToolPolicyAvailable } from './tool-policy.ts';
import { toolPolicySchema } from '@opencrane/protocol/integrations';
import { HostedImageEventType } from '@opencrane/events-tools-images';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { ToolPolicy } from '@opencrane/protocol/integrations';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import type { SharedStateKind } from '@opencrane/protocol-status/types';
import type { Query } from './db.ts';
import type { McpCatalogueRow } from './mcp-catalogue.types.ts';
import type { Projection } from './runner.ts';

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
const policyOnlyEvents = new Set<string>([
  HostedImageEventType.CheckRequested, HostedImageEventType.Checked, ToolDiscoveryEventType.Checked,
  ToolDiscoveryEventType.HostedStartObserved,
  ToolReviewEventType.Reviewed, ToolAdmissionEventType.DispatchAdmitted,
  OAuthEventType.ConfigurationRecorded,
  GatewayEventType.MemberObserved,
]);
type PolicyTool = ToolPolicy['tools'][number];
type SavedToolMode = PolicyTool['mode'];

interface McpCatalogueTables {
  catalogue: string;
  toolModes: string;
  publications: string;
}

const live = { catalogue: 'mcp_catalogue', toolModes: 'mcp_tool_modes',
  publications: 'mcp_publication_records' } satisfies McpCatalogueTables;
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
        throw new Error('Invalid MCP event data');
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
      if (event.type === ToolRegistrationEventType.Registered) {
        await db.query(`INSERT INTO ${tables.catalogue} (silo, server_id, source_kind, locator, catalogue_ref, server_name, server_version, tool_count, lifecycle, changed_at, position, policy) VALUES ($1, $2, $3, $4, $5, NULL, NULL, NULL, 'registered', $6, $7, $8)
        ON CONFLICT (silo, server_id) DO UPDATE SET source_kind = $3, locator = $4,
        catalogue_ref = $5, server_name = NULL, server_version = NULL,
        tool_count = NULL, policy = $8, lifecycle = 'registered', changed_at = $6, position = $7`,
        [event.silo, serverId, field(data, 'kind'), field(data, 'locator'), optionalField(data, 'catalogueRef'),
          event.time, position, JSON.stringify(policy)]);
        return;
      }
      if (!existing.rows.length)
        throw new Error('MCP event requires a registered server');
      await db.query(`UPDATE ${tables.catalogue} SET policy = $3 WHERE silo = $1 AND server_id = $2`, [event.silo, serverId, JSON.stringify(policy)]);
      if (policyOnlyEvents.has(event.type))
        return;
      if (event.type === ToolReviewEventType.ModeSet) {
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
      server_version = COALESCE($6, server_version), changed_at = $7, position = $8, rejection_reason = $9
      WHERE silo = $1 AND server_id = $2`,
      [event.silo, serverId, lifecycle, details.count, details.name, details.version,
        event.time, position, reason]);
    },
  };
}

/** Keep a server in discovery until its reviewed publication is available. */
function catalogueLifecycle(type: string, published: boolean)
{
  if (type === ToolReviewEventType.Published && !published)
    return 'discovered';
  return type.slice('mcp.'.length).replace('server_', '');
}

/** Apply saved tool changes to the live register. */
export const mcpCatalogue = mcpCatalogueProjection('mcp catalogue', live);
/** Rebuild the same register in separate tables for verification. */
export const replayMcpCatalogue = mcpCatalogueProjection('mcp catalogue-replay', replayMcpCatalogueTables);

/** Build a readable label from the registration ID until discovery supplies a name. */
function words(serverId: string): string {
  const value = serverId.replace(/^mcp[-_]/u, '').replaceAll(/[-_]+/gu, ' ');
  return value.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

/** Identify a catalogue entry, remote host or pinned image without exposing a private URL. */
function source(row: McpCatalogueRow): IntegrationRow['source'] {
  if (row.catalogue_ref !== null) {
    return { kind: 'catalogue', label: 'Catalogue', detail: row.catalogue_ref };
  }
  if (row.source_kind === ToolServerSource.Remote) {
    return { kind: 'remote_url', label: 'Remote URL', detail: new URL(row.locator).host };
  }
  const [image = row.locator, digest = ''] = row.locator.split('@sha256:');
  return { kind: 'package', label: 'Package', detail: `${image}@sha256:${digest.slice(0, 12)}…` };
}

/** Describe the last recorded change when no more specific refusal is available. */
function status(lifecycle: string, changedAt: string): IntegrationRow['status'] {
  const time = new Date(changedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
  const values: Record<string, [SharedStateKind, string, string, boolean?]> = {
    registered: ['checking', 'Applying / checking', 'Validating server…'],
    discovered: ['needs_input', 'Needs input', 'Pending review'],
    rejected: ['failed', 'Failed', 'Validation failed; review before trying again'],
    published: ['ready', 'Ready', `Published ${time}`],
    unpublished: ['disabled', 'Disabled', `Unpublished ${time}`],
    tools_changed: ['needs_input', 'Needs input', 'Pending review · tools changed'],
  };
  const [kind, label, detail, safeToRetry] = values[lifecycle] ?? ['unknown', 'Outcome unknown', 'Check the server status'];
  return { kind, label, detail, ...(safeToRetry !== undefined && { safeToRetry }) };
}

/**
 * Show when a published server needs another review and distinguish a sign-in request from a
 * refusal to list tools.
 */
function catalogueRowStatus(row: McpCatalogueRow): IntegrationRow['status'] {
  const policy = toolPolicySchema.safeParse(row.policy);
  if (policy.success && policy.data.startupReviewRequired === true &&
      row.lifecycle === 'published') {
    return status('discovered', row.changed_at);
  }
  if (row.source_kind === ToolServerSource.Remote && row.lifecycle === 'rejected') {
    switch (row.rejection_reason) {
      case 'discovery_sign_in':
        return { kind: 'needs_input', label: 'Needs input',
          detail: 'The server requires sign-in before listing tools. Discovery runs without an account.' };
      case 'discovery_denied':
        return { kind: 'failed', label: 'Access denied',
          detail: 'The server denied access to its tool list. Check access with the provider.' };
      case 'connection_required':
        return { kind: 'needs_input', label: 'Needs input',
          detail: 'The server needs sign-in or more access before it can list tools.' };
      case null:
      case undefined:
        break;
    }
  }
  return status(row.lifecycle, row.changed_at);
}

/** Use the recorded mode, even when it differs from the review suggestion. */
function savedMode(tool: PolicyTool): SavedToolMode
{
  return tool.mode;
}

/** Include calls that need approval when counting tools a member can request. */
function permitsRequest(mode: SavedToolMode): boolean
{
  return mode === ToolMode.Allow || mode === ToolMode.Ask;
}

/** Fall back to saved mode rows when the server has no complete list of policy tools. */
function recordedModes(row: McpCatalogueRow, policy: ToolPolicy | null): SavedToolMode[]
{
  if (policy && policy.tools.length > 0) {
    return policy.tools.map(savedMode);
  }
  return row.modes ?? [];
}

const imageDigestLength = 64;
const visibleDigestLength = 12;

/** Show a hosted image digest when the server has supplied no version. */
function serverVersion(row: McpCatalogueRow): string
{
  if (row.server_version !== null && row.server_version !== undefined) {
    return row.server_version;
  }
  if (row.source_kind === ToolServerSource.Hosted) {
    const start = -imageDigestLength;
    const prefix = row.locator.slice(start, start + visibleDigestLength);
    return `Digest ${prefix}`;
  }
  return 'Version not provided';
}

/** Limit the count of available tools to the total reported by the server. */
function registerEntry(row: McpCatalogueRow): IntegrationRow
{
  const total = row.tool_count === null ? null : Number(row.tool_count);
  const checked = toolPolicySchema.safeParse(row.policy);
  const policy = checked.success ? checked.data : null;
  const modes = recordedModes(row, policy);
  const available = modes.filter(permitsRequest);
  const allowed = available.length;
  return {
    serverId: row.server_id,
    name: row.server_name ?? words(row.server_id),
    source: source(row),
    version: serverVersion(row),
    accountModel: 'Not provided',
    toolsAllowed: total === null ? allowed : Math.min(allowed, total),
    toolsTotal: total,
    status: catalogueStatus(row, policy),
  };
}

/** Return entries in register order with the saved access choices applied. */
export function mapMcpCatalogueRows(rows: McpCatalogueRow[]): IntegrationRow[]
{
  return rows.map(registerEntry);
}

/** Show availability only when the latest review and catalogue still permit use. */
function catalogueStatus(row: McpCatalogueRow, policy: ToolPolicy | null): IntegrationRow['status'] {
  // Keep the saved startup result visible when tool discovery is blocked.
  if (policy?.startupReviewRequired === true) {
    return catalogueRowStatus(row);
  }
  // Derive readiness from the same saved policy the bridge reads.
  // Receipt events need not rewrite the earlier registration and discovery facts.
  const available = policy !== null && isToolPolicyAvailable(policy);
  if (available) {
    return status('published', row.changed_at);
  }
  const missingDates = row.tool_count !== null && !policy?.checkedAt;
  const wasPublished = row.lifecycle === 'published' || policy?.published === true;
  const stalePublication = wasPublished && !available;
  if (missingDates || stalePublication) {
    return { kind: 'disabled', label: 'Unavailable', detail: 'No fresh tool catalogue check' };
  }
  return catalogueRowStatus(row);
}
