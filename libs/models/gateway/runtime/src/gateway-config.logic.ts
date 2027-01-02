/**
 * @file
 * Write the Agent Gateway routes that send every request through a permission check.
 *
 * The gateway may contact a provider or tool only after Models has allowed that exact request. The
 * same routes are built at startup and after the tool catalogue changes.
 */
import { memoryPolicyServerId, memoryPolicyConnectionId } from '@opencrane/events-memory-recall/server';
import { DecisionPath } from '@opencrane/models-decisions-turn-claims/paths';
import { computerTokenAudience } from '@opencrane/auth-tokens';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { toolPermitHeader } from '@opencrane/tools-dispatch/route';
import { providerGatewayRoutes } from '@opencrane/models-gateway-routes/providers';
import { personalResponsesPath, responsesPath } from '@opencrane/models-routing';
import { egressGatewayRoutes } from '@opencrane/models-gateway-routes/egress';

import type { GatewayEndpoints, GatewayRoutes, McpRoute } from './gateway.types.ts';

const historyPreparationWait = { http: { requestTimeout: '15s' } };

// Every other header, including authorization and x-turn-token, is deliberately dropped.
const MCP_UPSTREAM_HEADERS = [
  '"content-type":"application/json"',
  '"accept":"application/json"',
  '"mcp-protocol-version":request.headers["mcp-protocol-version"]',
  '"mcp-method":request.headers["mcp-method"]',
  '"mcp-name":request.headers["mcp-name"]',
  '"x-request-id":request.headers["x-request-id"]',
];

// Send all tool-name header values, because agentgateway's HTTP check otherwise
// sends only the first one and hides duplicates from the decision service.
const MCP_DECISION_TOOL_NAME = 'default(request.headers.join()["mcp-name"], "")';

// The model provider receives no caller headers or turn token after authz checks the request.
const MODEL_UPSTREAM_HEADERS = [
  '"content-type":"application/json"',
  '"accept":"text/event-stream"',
  '"x-request-id":request.headers["x-request-id"]',
];

/** Keep computer and turn passes on this host at startup and after a catalogue change. */
export function loopbackListener(value: string) {
  const endpoint = URL.parse(value);
  if (!endpoint || endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' ||
      endpoint.port === '' || endpoint.username !== '' || endpoint.password !== '' ||
      endpoint.pathname !== '/' || endpoint.search !== '' || endpoint.hash !== '') {
    throw new Error('Gateway configuration refused');
  }
  return endpoint;
}

/** Require the computer pass before asking Models to check the turn and its permissions. */
function computerAuth(decisionUrl: string, issuer: string)
{
  return { mode: 'strict', preserveToken: true, issuer, audiences: [computerTokenAudience],
    location: { header: { name: 'authorization', prefix: 'Bearer ' } },
    jwks: { url: decisionUrl + '/jwks.json' } };
}

/** Send only the authenticated request to Models. No company key or external backend applies. */
function personalModelRoute(decision: URL, issuer: string) {
  const headers = [
    '"content-type":"application/json"',
    '"accept":"text/event-stream"',
    '"authorization":"Bearer " + jwt.rawToken.unredacted()',
    '"x-turn-token":request.headers.join()["x-turn-token"]',
    '"session-id":request.headers.join()["session-id"]',
  ];
  return {
    name: 'personal-model', gateways: 'default',
    matches: [{ path: { exact: personalResponsesPath }, method: 'POST' }],
    policies: {
      jwtAuth: computerAuth(decision.origin, issuer),
      transformations: { request: { replace: '{' + headers.join(', ') + '}' } },
      urlRewrite: { path: { full: responsesPath } },
    },
    backends: [{ host: decision.host }],
  };
}

/** Keep the approved body on a dedicated local receiver, away from the permission routes. */
export function mcpRoute(route: McpRoute, settings: GatewayEndpoints)
{
  const { decisionUrl, dispatchUrl, issuer } = settings;
  const approver = loopbackListener(decisionUrl);
  if (!dispatchUrl)
    throw new Error('Gateway configuration refused');
  const receiver = loopbackListener(dispatchUrl);
  if (receiver.port === approver.port)
    throw new Error('Gateway configuration refused');
  const segment = recordIdSchema;
  segment.parse(route.serverId); segment.parse(route.connectionId);
  const target = `${route.serverId}/${route.connectionId}`;
  const path = `/mcp/${target}`;
  const permissionPath = DecisionPath.Tool + target;
  let preparationWait: { http: { requestTimeout: string } } | undefined;
  if (route.serverId === memoryPolicyServerId && route.connectionId === memoryPolicyConnectionId) {
    // Allow time to load recall data before its separate two-second access check.
    preparationWait = historyPreparationWait;
  }
  const responseHeaders = ['x-request-id'];
  const upstreamHeaders = [...MCP_UPSTREAM_HEADERS];
  responseHeaders.push(toolPermitHeader);
  upstreamHeaders.push(`"${toolPermitHeader}":request.headers["${toolPermitHeader}"]`);
  return { name: `mcp-${route.serverId}-${route.connectionId}`, gateways: 'default', matches: [{ path: { exact: path }, method: 'POST' }],
    policies: {
      jwtAuth: computerAuth(decisionUrl, issuer),
      extAuthz: { host: approver.host, policies: preparationWait,
        includeRequestHeaders: ['authorization', 'x-turn-token', 'session-id',
          'mcp-protocol-version', 'mcp-method', 'mcp-name', 'x-opencrane-tool-mode',
          'x-opencrane-approval-id'],
        includeRequestBody: { maxRequestBytes: 1_048_576, allowPartialMessage: false },
        protocol: { http: { path: JSON.stringify(permissionPath),
          addRequestHeaders: { 'mcp-name': MCP_DECISION_TOOL_NAME,
            'x-opencrane-tool-mode':
              'default(request.headers.join()["x-opencrane-tool-mode"], "")',
            'x-opencrane-approval-id':
              'default(request.headers.join()["x-opencrane-approval-id"], "")' },
          includeResponseHeaders: responseHeaders,
          metadata: { toolRequestId: 'response.headers["x-request-id"]' } } },
        failureMode: { denyWithStatus: 503 } },
      transformations: { request: { replace: `{${upstreamHeaders.join(', ')}}` } },
      urlRewrite: { path: { full: `/dispatch${path}` } },
    }, backends: [{ host: receiver.host }] };
}

/** Build one set of authenticated routes for startup and later catalogue changes. */
export function gatewayConfig(settings: GatewayRoutes)
{
  const { port, readinessPort, decisionUrl, keyFile, issuer, upstream, mcpRoutes = [],
    egressDecisionUrl, managedCalls = false } = settings;
  if (!managedCalls && keyFile === undefined) {
    throw new Error('A legacy gateway requires a provider key file');
  }
  const decision = loopbackListener(decisionUrl);
  const modelHeaders = [...MODEL_UPSTREAM_HEADERS];
  const decisionPath = managedCalls ? DecisionPath.Managed : DecisionPath.Model;
  const metadata: Record<string, string> = {
    reservationId: 'response.headers["x-reservation-id"]',
  };
  if (managedCalls) {
    // Read only the decision reply so a caller cannot supply the provider credential.
    metadata['providerCredential'] = 'response.headers["x-provider-key"]';
    modelHeaders.push('"authorization":"Bearer " + extauthz.providerCredential');
  }
  const backendAuth = managedCalls ? {} : { backendAuth: { key: { file: keyFile } } };
  // Let history load before its separate two-second access check starts.
  const modelPreparation = managedCalls ? { policies: historyPreparationWait } : {};
  /** Bind each reviewed tool route to this installation's decision service. */
  function configuredMcpRoute(route: McpRoute) {
    return mcpRoute(route, settings);
  }
  const providerRoutes = providerGatewayRoutes(decisionUrl, issuer, upstream);
  const configuredMcpRoutes = mcpRoutes.map(configuredMcpRoute);
  const egressRoutes = egressGatewayRoutes(egressDecisionUrl, issuer);
  const personal = personalModelRoute(decision, issuer);
  return {
    config: { adminAddr: 'off', statsAddr: 'off', readinessAddr: `127.0.0.1:${readinessPort}` },
    gateways: { default: { port } },
    frontendPolicies: {
      ...(egressDecisionUrl === undefined ? {} : { connect: { mode: 'route' } }),
      accessLog: { add: { reservation: 'extauthz.reservationId',
      inputTokens: 'llm.inputTokens', outputTokens: 'llm.outputTokens',
      cachedInputTokens: 'has(llm.cachedInputTokens) ? llm.cachedInputTokens : uint(0)',
      cacheWriteTokens: 'has(llm.cacheCreationInputTokens) ? llm.cacheCreationInputTokens : uint(0)',
      decisionRequestId: 'response.headers["x-request-id"]',
      toolRequestId: 'extauthz.toolRequestId' } } },
    routes: [...providerRoutes, ...configuredMcpRoutes, ...egressRoutes, personal, {
      name: 'models', gateways: 'default',
      matches: [{ path: { exact: responsesPath }, method: 'POST' }],
      policies: {
        jwtAuth: computerAuth(decisionUrl, issuer),
        extAuthz: { host: decision.host, ...modelPreparation,
          includeRequestHeaders: ['authorization', 'x-turn-token', 'session-id'],
          includeRequestBody: { maxRequestBytes: 1_048_576, allowPartialMessage: false },
          protocol: { http: { path: JSON.stringify(decisionPath),
            includeResponseHeaders: ['x-reservation-id', 'x-request-id'],
            metadata } }, failureMode: { denyWithStatus: 503 } },
        transformations: { request: { replace: `{${modelHeaders.join(', ')}}` } },
      }, backends: [{ ai: { name: 'openai', provider: { openAI: {} }, ...(upstream ? { hostOverride: upstream } : {}) },
        policies: { ...backendAuth, ai: { routes: { [responsesPath]: 'responses' }, overrides: { service_tier: 'default' } } } }],
    }],
  };
}
