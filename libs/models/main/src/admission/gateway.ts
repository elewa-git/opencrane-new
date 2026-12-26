/** @file Configure Agent Gateway and record accepted usage for the budget writer. */
import { sha256Hex } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { toolObservation, toolObservationSchema } from '@opencrane/tools-dispatch/observation';
import type { ToolEventLog } from '../mcp-dispatch.types.ts';
import { recordToolObservation } from '../tool-dispatch.ts';
import { providerGatewayRoutes } from './providers/provider-gateway.ts';
import { personalResponsesPath, responsesPath } from '../selection/routing.ts';
import { egressGatewayRoutes } from './egress-gateway.ts';
import { randomUUID } from 'node:crypto';
import { appendFile, type FileHandle, open, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { connect } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { type BudgetActor } from '../budgets/actor.ts';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import type {
  GatewayChild, GatewayCommand, GatewayEndpoints, GatewayRoutes, GatewaySettings, McpRoute,
  RunningGateway, UsageCursor,
} from './gateway.types.ts';

// These responses can arrive after an upstream request has already run.
const MAYBE_DISPATCHED = new Set([408, 504]);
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
// agentgateway v1.5.0. Checksum source and update steps:
// spikes/s0-2-gateway/scripts/fetch-tools.sh.
const linuxPlatform = 'linux';
const gatewayDigest = {
  linuxAmd64: 'daca5cda76e8c5ab0c1a75912fecf2d6365095403f810db72029c49d14a37e7b',
  darwinArm64: 'da432d35bd696da0564f7b2b6bbc783542b6b9c616d6c0c4d4c3daef9dfa11a1',
};
const fallbackSearchPath = '/usr/bin:/bin';
const stopSignal = 'SIGTERM';

/** Read a numeric log field only when its value is a safe integer. */
function logNumber(line: string, field: string): number | undefined {
  const value = new RegExp(`\\b${field}=(\\d+)(?=\\s|$)`, 'u').exec(line)?.[1];
  const number = value === undefined ? undefined : Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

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
function computerAuth(decisionUrl: string, issuer: string) {
  return { mode: 'strict', preserveToken: true, issuer, audiences: ['agentgateway'],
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
  const path = `/mcp/${route.serverId}/${route.connectionId}`;
  let preparationWait: { http: { requestTimeout: string } } | undefined;
  if (route.serverId === 'memory' && route.connectionId === 'server') {
    // Allow time to load recall data before its separate two-second access check.
    preparationWait = historyPreparationWait;
  }
  const responseHeaders = ['x-request-id'];
  const upstreamHeaders = [...MCP_UPSTREAM_HEADERS];
  responseHeaders.push('x-opencrane-mcp-permit');
  upstreamHeaders.push('"x-opencrane-mcp-permit":request.headers["x-opencrane-mcp-permit"]');
  return { name: `mcp-${route.serverId}-${route.connectionId}`, gateways: 'default', matches: [{ path: { exact: path }, method: 'POST' }],
    policies: {
      jwtAuth: computerAuth(decisionUrl, issuer),
      extAuthz: { host: approver.host, policies: preparationWait,
        includeRequestHeaders: ['authorization', 'x-turn-token', 'session-id',
          'mcp-protocol-version', 'mcp-method', 'mcp-name', 'x-opencrane-tool-mode',
          'x-opencrane-approval-id'],
        includeRequestBody: { maxRequestBytes: 1_048_576, allowPartialMessage: false },
        protocol: { http: { path: JSON.stringify(`/authorize${path}`),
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
  const decisionPath = managedCalls ? '/authorize/models/managed' : '/authorize';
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
const observation = z.union([
  toolObservationSchema,
  z.object({ id: z.uuid(), uncertainReason: z.enum(['missing_usage', 'transport_failure']) }).strict(),
  z.object({ id: z.uuid(), outcome: z.enum(['error', 'unknown']), reason: z.enum(['jwt_failed', 'dispatch_denied', 'observation_missing']) }).strict(),
  z.object({ id: z.uuid(), inputTokens: z.int().nonnegative(), outputTokens: z.int().nonnegative(),
    cachedInputTokens: z.int().nonnegative().optional(), cacheWriteTokens: z.int().nonnegative().optional() }).strict(),
  z.object({ id: z.uuid(), outcome: z.literal('error') }).strict(),
]);

/** Record usage or uncertainty without exposing admission, spending limits or settlement. */
type GatewayUsageWriter = ToolEventLog & Pick<BudgetActor, 'effect' | 'uncertain'>;

/** Give both the polling and shutdown readers only the two reporting operations and the log. */
export function gatewayUsageWriter(actor: BudgetActor): GatewayUsageWriter
{
  /** Forward each observation through the current writer's queue without changing its arguments. */
  function effect(...report: Parameters<GatewayUsageWriter['effect']>)
  {
    return actor.effect(...report);
  }

  /** Leave the offset unchanged if the writer cannot record uncertainty. */
  function uncertain(...report: Parameters<GatewayUsageWriter['uncertain']>)
  {
    return actor.uncertain(...report);
  }

  return { silo: actor.silo, store: actor.store, effect, uncertain };
}

/** Record the gateway observation or report usage to the budget writer. */
async function recordUsageLine(actor: GatewayUsageWriter, line: string) {
  const value = observation.parse(JSON.parse(line));
  if ('toolOutcome' in value) {
    // Keep remote adapter evidence private to the consumed permit's callback.
    await recordToolObservation(actor, value);
  } else if ('reason' in value) {
    const subject = `gateway-${value.id}`;
    const rows = await history(actor.store, subject, actor.silo);
    const eventId = `${value.id}:gateway`;
    /** Avoid saving a second observation when the same line is read again. */
    function alreadyRecorded(row: typeof rows[number]) {
      return row.event.id === eventId;
    }
    if (rows.some(alreadyRecorded)) return;
    const payload = { requestId: value.id, outcome: value.outcome, reason: value.reason };
    const event = envelope(actor.silo, subject, 'gateway.observation_recorded', payload, eventId);
    const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0 };
    const result = await actor.store.append(command);
    if (result.status !== 'appended') throw new Error('Gateway evidence unavailable');
  } else if ('uncertainReason' in value) {
    await actor.uncertain(value.id, value.uncertainReason);
  } else if ('outcome' in value) {
    await actor.effect(value.id, undefined, value.outcome);
  } else {
    const { id, ...usage } = value;
    await actor.effect(id, usage);
  }
}

/** The Gateway creates its report only after the first usage observation. */
const missingFileCode = 'ENOENT';
const missingUsageFile = z.object({ code: z.literal(missingFileCode) });

/** Keep partial reports for the next poll. On shutdown account for every byte. */
export async function ingestUsage(
  actor: GatewayUsageWriter, file: string, cursor: UsageCursor = { offset: 0 }, final = false,
): Promise<void>
{
  let handle: FileHandle;
  try {
    handle = await open(file, 'r');
  } catch (error) {
    const missing = missingUsageFile.safeParse(error);
    if (missing.success && (!final || cursor.offset === 0))
      return;
    throw error;
  }
  try {
    const details = await handle.stat();
    const size = details.size;
    if (size < cursor.offset)
    {
      if (final)
        throw new Error('Gateway usage file was truncated during shutdown');
      cursor.offset = 0;
    }
    const bytes = Buffer.alloc(size - cursor.offset);
    if (!bytes.length) return;
    const result = await handle.read(bytes, 0, bytes.length, cursor.offset);
    const content = bytes.subarray(0, result.bytesRead);
    let start = 0;
    let end = content.indexOf(10, start);
    // Advance past a complete line only after its event has been saved successfully.
    while (end !== -1) {
      const line = content.subarray(start, end).toString('utf8');
      await recordUsageLine(actor, line);
      cursor.offset += end - start + 1;
      start = end + 1;
      end = content.indexOf(10, start);
    }
    if (final && cursor.offset !== size)
      throw new Error('Gateway usage report incomplete at shutdown');
  } finally {
    await handle.close();
  }
}

/** Keep reportable usage and refusals without saving the gateway's raw log line. */
export function gatewayUsage(line: string) {
  // Keep configuration probes out of call usage. They send no model or tool request.
  const configurationCheck = /\broute=default\/configuration(?=\s|$)/u;
  const egressRoute = /\broute=default\/egress(?:-capability)?(?=\s|$)/u;
  if (configurationCheck.test(line) || egressRoute.test(line)) {
    return undefined;
  }
  const tool = toolObservation(line);
  if (tool) return tool;
  const status = logNumber(line, 'http\\.status');
  // Models records provider checks and personal replies without a company reservation.
  // Keep authentication failures that stop at the gateway.
  const providerRoute =
    /\broute=default\/provider-(?:openai|anthropic)-(?:reachability|test)(?=\s|$)/u;
  const personalRoute = /\broute=default\/personal-model(?=\s|$)/u;
  if ((providerRoute.test(line) || personalRoute.test(line)) && status !== 401) {
    return undefined;
  }
  const id = /\breservation="([a-f0-9-]{36})"/u.exec(line)?.[1];
  if (!id) {
    if (status === undefined) return undefined;
    // JWT failures have no decision. Refusals use the decision's response id, never a request header.
    const requestId = status === 401 ? undefined : z.uuid().safeParse(/\bdecisionRequestId="([^"]+)"/u.exec(line)?.[1]).data;
    return refusalObservation(requestId ?? randomUUID(), status);
  }
  const usage = nativeUsage(line, id);
  if (usage) return usage;
  return providerFailureObservation(id, line, status);
}
/** Distinguish a reported rejection from a call whose charge is still unknown. */
function providerFailureObservation(id: string, line: string, status?: number) {
  const maybeDispatched = status !== undefined && MAYBE_DISPATCHED.has(status);
  const hasTransportError = /\berror=/u.test(line);
  // A rejection without usage is treated as zero cost; it does not prove the provider did not run.
  const isDefiniteRejection = status !== undefined && status >= 400 && status < 600 &&
    !maybeDispatched && !hasTransportError;
  if (isDefiniteRejection) return { id, outcome: 'error' as const };
  const transportFailed = hasTransportError || maybeDispatched;
  const uncertainReason = transportFailed ? 'transport_failure' as const : 'missing_usage' as const;
  return { id, uncertainReason };
}
/** Record why a request stopped before the provider returned usage. */
function refusalObservation(id: string, status: number) {
  const outcome = status >= 400 ? 'error' : 'unknown';
  let reason: 'jwt_failed' | 'dispatch_denied' | 'observation_missing';
  if (status === 401) {
    reason = 'jwt_failed';
  } else if (status >= 400) {
    reason = 'dispatch_denied';
  } else {
    reason = 'observation_missing';
  }
  return { id, outcome, reason };
}
/** Collect the token counts reported for this gateway request. */
function nativeUsage(line: string, id: string) {
  const token = z.int().nonnegative();
  const parsed = z.object({ id: z.uuid(), inputTokens: token, outputTokens: token,
    cachedInputTokens: token, cacheWriteTokens: token }).safeParse({ id,
    inputTokens: logNumber(line, 'inputTokens'), outputTokens: logNumber(line, 'outputTokens'),
    cachedInputTokens: line.includes('cachedInputTokens=') ? logNumber(line, 'cachedInputTokens') : 0,
    cacheWriteTokens: line.includes('cacheWriteTokens=') ? logNumber(line, 'cacheWriteTokens') : 0,
  });
  if (!parsed.success || parsed.data.cachedInputTokens + parsed.data.cacheWriteTokens > parsed.data.inputTokens) return undefined;
  return parsed.data;
}

/** Keep private request data out of gateway startup errors. */
function safeGatewayStderr(line: string) {
  const trimmed = line.trim();
  // Expose only known startup failures. Other diagnostics can contain private request data.
  if (/\baddress (?:already )?in use\b/iu.test(trimmed)) {
    if (trimmed.startsWith('Error:')) {
      return 'Error: Address already in use';
    }
    return 'Address already in use';
  }
  if (trimmed === 'Error: readiness server starts' || trimmed === 'Caused by:') {
    return trimmed;
  }
  if (!trimmed) {
    return '';
  }
  return '[gateway detail withheld]';
}

/** Refuse unreviewed executables before writing private routes or handing a command to the app. */
export async function prepareGateway(options: GatewaySettings): Promise<GatewayCommand>
{
  const expected = process.platform === linuxPlatform
    ? gatewayDigest.linuxAmd64
    : gatewayDigest.darwinArm64;
  const binary = await readFile(options.binary);
  if (sha256Hex(binary) !== expected)
    throw new Error('Gateway digest mismatch');
  const config = gatewayConfig(options);
  await writeFile(options.configFile, JSON.stringify(config), { mode: 0o600 });
  const env = { PATH: process.env['PATH'] ?? fallbackSearchPath, RUST_LOG: 'info', NO_COLOR: '1' };
  return {
    binary: options.binary,
    arguments: ['-f', options.configFile],
    options: { env, stdio: ['ignore', 'pipe', 'pipe'] },
  };
}

const diagnosticLineLimit = 10;
const listenerTimeoutMs = 1000;
const readinessAttempts = 100;
const readinessIntervalMs = 50;
const localHost = '127.0.0.1';

/** Readiness can precede the request listener. A TCP probe creates no request audit. */
async function checkGatewayPorts(options: GatewaySettings): Promise<boolean>
{
  const status = await fetch(`http://${localHost}:${options.readinessPort}/healthz/ready`);
  if (!status.ok)
    return false;
  const probe = connect(options.port, localHost);
  /** Release a connection that has not reached the listener within its deadline. */
  function timedOut()
  {
    probe.destroy(new Error('Gateway listener timed out'));
  }
  probe.setTimeout(listenerTimeoutMs, timedOut);
  try
  {
    await once(probe, 'connect');
    return true;
  }
  finally
  {
    probe.destroy();
  }
}

/** Keep only safe diagnostics and usage records from the process output. */
function observeOutput(child: GatewayChild, usageFile: string)
{
  let writes = Promise.resolve();
  let usageFailure: Error | undefined;
  const stderrTail: string[] = [];
  const stderr = createInterface({ input: child.stderr });
  const lines = createInterface({ input: child.stdout });

  /** Retain a short list of safe diagnostics for a startup failure. */
  function recordStderr(line: string)
  {
    stderrTail.push(safeGatewayStderr(line));
    if (stderrTail.length > diagnosticLineLimit)
      stderrTail.shift();
  }

  /** Stop accepting traffic when the budget writer can no longer recover usage. */
  function writeFailed(cause: Error)
  {
    usageFailure ??= new Error('Gateway usage could not be recorded', { cause });
    child.kill(stopSignal);
  }

  /** Serialise validated usage in arrival order. Never persist raw lines or credentials. */
  function recordUsage(line: string)
  {
    const value = gatewayUsage(line);
    if (!value)
      return;
    const parsed = observation.safeParse(value);
    if (!parsed.success)
    {
      usageFailure ??= new Error('Gateway usage was invalid');
      return;
    }
    const record = `${JSON.stringify(parsed.data)}\n`;
    /** Append only when the previous record has finished writing. */
    function appendRecord()
    {
      return appendFile(usageFile, record, { mode: 0o600 });
    }
    const pending = writes.then(appendRecord);
    writes = pending.catch(writeFailed);
  }
  stderr.on('line', recordStderr);
  lines.on('line', recordUsage);

  /** Wait for both pipes to drain. The exit event can precede the final output. */
  async function waitForClose(): Promise<void>
  {
    await once(child, 'close');
  }
  const closed = waitForClose();
  /** Stop the child before releasing its usage log and diagnostic streams. */
  async function stop(signal: NodeJS.Signals = stopSignal)
  {
    if (child.exitCode === null && child.signalCode === null)
      child.kill(signal);
    await closed;
    await writes;
    lines.close();
    stderr.close();
    // A write can fail after the last health check, even while shutdown drains the pipes.
    if (usageFailure)
      throw usageFailure;
  }

  /** Require a running gateway and valid usage reports. */
  function healthy()
  {
    return child.exitCode === null && child.signalCode === null && !usageFailure;
  }

  /** Pass the listener error to the caller without disclosing private configuration. */
  function startupFailure()
  {
    const status = child.signalCode ? `signal ${child.signalCode}` : `exit code ${child.exitCode}`;
    const tail = stderrTail.join('\n');
    const detail = tail.trim();
    const message = `Gateway stopped (${status})`;
    if (detail)
      return new Error(`${message}: ${detail}`);
    return new Error(message);
  }
  return { stop, healthy, startupFailure };
}

/** Wait for both listeners and keep the usage log open until the last report is saved. */
export async function observeGateway(
  child: GatewayChild, options: GatewaySettings,
): Promise<RunningGateway>
{
  const { stop, healthy, startupFailure } = observeOutput(child, options.usageFile);
  options.onChildSpawn?.(child, stop);
  try
  {
    for (let i = 0; i < readinessAttempts; i++)
    {
      if (!healthy())
      {
        await stop();
        throw startupFailure();
      }
      try
      {
        if (await checkGatewayPorts(options))
          return { stop, healthy };
      }
      catch
      {
        // The listeners may still be starting. Check the child before probing again.
      }
      await delay(readinessIntervalMs);
    }
    throw new Error('Gateway readiness timed out');
  }
  catch (error)
  {
    await stop();
    throw error;
  }
}
