/** @file Turn a saved catalogue into gateway routes after checking its digest and permissions. */
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256Hex } from '@opencrane/events-digest';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { gatewayConfigurationSchema } from '@opencrane/events-tools-gateway';
import type { McpRoute } from '@opencrane/models-gateway-runtime/types';
import {
  gatewayConfig,
  loopbackListener,
  mcpRoute,
} from '@opencrane/models-gateway-runtime/gateway-config';
import { publicationDigest } from '@opencrane/tools-review/publication';

import type { GatewayRenderSettings } from './gateway-delivery.types.ts';

type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;
type Entry = Configuration['members'][number]['entry'];

const highestPort = 65_535;
const DECISION_HEADERS = {
  generation: 'x-opencrane-gateway-generation',
  recordDigest: 'x-opencrane-record-digest',
  serverId: 'x-opencrane-server-id',
  connectionId: 'x-opencrane-connection-id',
  reviewRevision: 'x-opencrane-review-revision',
};
const TOOL_NAME = /^[a-zA-Z0-9_.-]{1,128}$/u;

/** Keep private route settings out of the refusal. */
function refused(): never
{
  // Keep rejected values out of errors, including schema validation details.
  throw new Error('Gateway configuration refused');
}

/** Accept only a TCP port that a running gateway can use for a listener. */
export function gatewayPort(port: number)
{
  if (!Number.isInteger(port) || port < 1 || port > highestPort) {
    refused();
  }
  return port;
}

/** Check the publication ports and optional relay before building the shared model routes. */
function validSettings(settings: GatewayRenderSettings)
{
  gatewayPort(settings.port);
  gatewayPort(settings.readinessPort);
  if (settings.egressDecisionUrl !== undefined) {
    loopbackListener(settings.egressDecisionUrl);
  }
}

/** Refuse conflicting server identities, paths or names before adding a route. */
function reserveRoute(route: Pick<Entry, 'serverId' | 'connectionId'>,
  servers: Set<string>, paths: Set<string>, names: Set<string>)
{
  if (!recordIdPattern.test(route.serverId) || !recordIdPattern.test(route.connectionId)) {
    refused();
  }
  const path = `/mcp/${route.serverId}/${route.connectionId}`;
  const name = `mcp-${route.serverId}-${route.connectionId}`;
  if (servers.has(route.serverId) || paths.has(path) || names.has(name)) {
    refused();
  }
  servers.add(route.serverId);
  paths.add(path);
  names.add(name);
}

/** Limit calls to the enabled tool names in this review. */
function toolRule(entry: Entry)
{
  const names = new Set<string>();
  const enabled: string[] = [];
  for (const tool of entry.tools) {
    if (!TOOL_NAME.test(tool.name) || names.has(tool.name)) {
      refused();
    }
    names.add(tool.name);
    if (tool.mode !== ToolMode.Block) {
      enabled.push(tool.name);
    }
  }
  if (enabled.length === 0) {
    return 'false';
  }
  // Compare joined values so repeated headers cannot hide behind their first value.
  return 'request.method == "POST" && ' +
    'default(request.headers.join()["mcp-method"], "") == "tools/call" && ' +
    'default(request.headers.join()["mcp-name"], "") in ' + JSON.stringify(enabled);
}

/** Bind the decision request to the saved generation and reviewed tool server. */
function reviewedRoute(entry: Entry, record: Configuration, settings: GatewayRenderSettings)
{
  const target = { serverId: entry.serverId, connectionId: entry.connectionId, upstream: '' };
  const route = mcpRoute(target, settings);
  const http = route.policies.extAuthz.protocol.http;
  const constants = {
    [DECISION_HEADERS.generation]: JSON.stringify(String(record.generation)),
    [DECISION_HEADERS.recordDigest]: JSON.stringify(record.recordDigest),
    [DECISION_HEADERS.serverId]: JSON.stringify(entry.serverId),
    [DECISION_HEADERS.connectionId]: JSON.stringify(entry.connectionId),
    [DECISION_HEADERS.reviewRevision]: JSON.stringify(String(entry.reviewRevision)),
  };
  // Override caller values in the authorisation request, before any outbound replacement.
  http.addRequestHeaders = { ...http.addRequestHeaders, ...constants };
  const policies = { ...route.policies, authorization: { rules: [toolRule(entry)] } };
  return { ...route, policies };
}

/** Keep the checked routes with their digest until delivery adds its process-specific reply. */
export function prepareGatewayRoutes(
  input: EventPayload, settings: GatewayRenderSettings,
)
{
  const parsed = gatewayConfigurationSchema.safeParse(input);
  if (!parsed.success) {
    return refused();
  }
  const record = parsed.data;
  const { recordDigest, ...saved } = record;
  if (publicationDigest(saved) !== recordDigest) {
    refused();
  }
  validSettings(settings);
  const servers = new Set<string>();
  const paths = new Set<string>();
  const names = new Set<string>();
  if (settings.memoryRoute) {
    reserveRoute(settings.memoryRoute, servers, paths, names);
  }
  const routes: ReturnType<typeof reviewedRoute>[] = [];
  for (const member of record.members) {
    const entry = member.entry;
    const supported = entry.accountMode === ToolAccountMode.None ||
      entry.accountMode === ToolAccountMode.Personal;
    if (!supported || publicationDigest(entry) !== member.fragmentDigest) {
      refused();
    }
    reserveRoute(entry, servers, paths, names);
    routes.push(reviewedRoute(entry, record, settings));
  }
  const memoryRoutes: McpRoute[] = [];
  if (settings.memoryRoute) {
    memoryRoutes.push(settings.memoryRoute);
  }
  const startup = { ...settings, mcpRoutes: memoryRoutes };
  const config = gatewayConfig(startup);
  config.routes.push(...routes);
  const configBytes = Buffer.from(JSON.stringify(config), 'utf8');
  const configDigest = sha256Hex(configBytes);
  return { config, configBytes, configDigest };
}

/** Produce repeatable bytes for the saved list without publishing the mutable route objects. */
export function renderGatewayConfiguration(input: EventPayload, settings: GatewayRenderSettings)
{
  const { configBytes, configDigest } = prepareGatewayRoutes(input, settings);
  return { configBytes, configDigest };
}
