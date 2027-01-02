/**
 * @file Turn saved register rows into the entries shown to administrators.
 *
 * Availability is worked out when the rows are read, because a review or check can expire without
 * a new event.
 */
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import {
  catalogueSource, fallbackServerName, serverVersion,
} from '@opencrane/projections-tools-catalogue/source';
import {
  CatalogueStage, catalogueRowStatus, catalogueStageStatus, unavailableCatalogueStatus,
} from '@opencrane/projections-tools-catalogue/status';
import type { McpCatalogueRow } from '@opencrane/projections-tools-catalogue/types';
import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { IntegrationRow } from '@opencrane/protocol-tools-register/types';
import { isToolPolicyAvailable } from '@opencrane/projections-tools-policy';

/** Describe one tool within a saved policy. */
type PolicyTool = ToolPolicy['tools'][number];

/** Name the access choice saved for a tool. */
type SavedToolMode = PolicyTool['mode'];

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
  if (policy && policy.tools.length > 0)
  {
    return policy.tools.map(savedMode);
  }
  return row.modes ?? [];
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
    name: row.server_name ?? fallbackServerName(row.server_id),
    source: catalogueSource(row),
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
function catalogueStatus(row: McpCatalogueRow, policy: ToolPolicy | null): IntegrationRow['status']
{
  // A blocked startup can leave a previous publication in the saved row.
  if (policy?.startupReviewRequired === true)
  {
    if (row.lifecycle === CatalogueStage.Published)
      return catalogueStageStatus(CatalogueStage.Discovered, row.changed_at);
    return catalogueRowStatus(row);
  }
  // Derive readiness from the same saved policy the bridge reads.
  // Receipt events need not rewrite the earlier registration and discovery facts.
  const available = policy !== null && isToolPolicyAvailable(policy);
  if (available)
  {
    return catalogueStageStatus(CatalogueStage.Published, row.changed_at);
  }
  const missingDates = row.tool_count !== null && !policy?.checkedAt;
  const wasPublished = row.lifecycle === CatalogueStage.Published || policy?.published === true;
  if (missingDates || wasPublished)
  {
    return unavailableCatalogueStatus();
  }
  return catalogueRowStatus(row);
}
