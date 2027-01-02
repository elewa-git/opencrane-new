/** @file Build the event history used to exercise Computer network access. */
import type { EventPayload } from '@opencrane/events-definitions/types';
import { freePort } from '@opencrane/nats-network-fixture/ports';
import { startEgress } from '@opencrane/isolation-network-relay/recovery';
import { createEgressReceipt } from '@opencrane/isolation-network-relay/receipt';
import { EgressRelayRegistry } from '@opencrane/isolation-network-relay';
import type { EgressCloseRecord, RelayListener } from '@opencrane/isolation-network-relay/types';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request, type ServerResponse, IncomingMessage } from 'node:http';
import { connect, createServer as createTcpServer, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { exportJWK, generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { onTestFinished } from 'vitest';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { egressGrantStream } from '@opencrane/projections-egress';
import { BudgetActor } from '@opencrane/budgets-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { startTestGateway } from '@opencrane/models-gateway-fixture/process';
import { restartPorts, startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

function createTestListener(accept: (socket: Socket) => void): RelayListener
{
  const server = createTcpServer(accept);
  const host = '127.0.0.1';

  async function open()
  {
    server.listen(0, host);
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Missing test port');
    return `${host}:${address.port}`;
  }

  function close()
  {
    server.close();
  }

  return { open, close };
}

export const testRelayHost = { createListener: createTestListener };

const destination = { host: 'registry.npmjs.org', port: 443 };
const rule = { ...destination, scope: 'person' as const, subjectId: 'alice' };
const issuer = 'https://egress-fixture.invalid';
const call = {
  model: 'computer-egress', priceTableId, computerId: 'computer', assistantId: 'assistant',
  requesterId: 'alice', conversationId: 'conversation', turnId: 'turn', threadId: 'thread',
  payingGroupId: 'group', contextDigest: '0'.repeat(64),
};
export type EgressScenario = 'allow' | 'deny' | 'stop' | 'revoke' | 'audit-outage' |
  'gate-outage' | 'missing-relay' | 'foreign-relay';

export async function egressFixture(enabled = true, guarded = false,
  receiptOptions: { captureReceipts?: boolean; production?: {
    actor: BudgetActor; identity: Parameters<typeof startTestDecision>[1];
    binding: Parameters<typeof startTestDecision>[2];
  } } = {}) {
  const directory = await mkdtemp(`${tmpdir()}/egress-gateway-`);
  const nats = await natsFixture();
  const actor = new BudgetActor(nats.store, 'test');
  await actor.start(100, 100, 'group');
  const pair = await generateKeyPair('ES256');
  const jwk = await exportJWK(pair.publicKey);
  const keys = { keys: [{ ...jwk, kid: 'fixture', alg: 'ES256' }] };
  const grantSubject = egressGrantStream('test', rule);
  let scenario: EgressScenario = 'allow';
  let received = Buffer.alloc(0);
  let connected = 0;
  let authorised = 0;
  const controlRequests: { method: string | undefined;
    authority: string | string[] | undefined }[] = [];
  const permit = randomUUID();
  const sockets = new Set<Socket>();
  const upstreamEnd = Promise.withResolvers<void>();
  const order: string[] = [];

  function recordSocket(socket: Socket) {
    connected++;
    order.push('relay');
    sockets.add(socket);
    function recordBytes(chunk: Buffer) {
      received = Buffer.concat([received, chunk]);
      socket.write(chunk);
    }
    function removeSocket() {
      sockets.delete(socket);
      upstreamEnd.resolve();
    }
    socket.on('data', recordBytes);
    socket.on('close', removeSocket);
  }
  const relay = createTcpServer(recordSocket);
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  const relayAddress = relay.address();
  if (!relayAddress || typeof relayAddress === 'string') throw new Error('No relay');
  const relayPort = relayAddress.port;
  const closeRecords: EgressCloseRecord[] = [];
  const binding = { ...destination, permitId: permit, requestId: permit,
    channel: 'command' as const };
  const receipt = await createEgressReceipt(nats.store, 'test', binding, directory);
  function recordClose(record: EgressCloseRecord) {
    closeRecords.push(record);
    if (receiptOptions.captureReceipts) receipt.capture(record);
  }
  async function restartStore() {
    await nats.stop();
    await nats.restart();
  }
  function restartReceipt() {
    return createEgressReceipt(nats.store, 'test', binding, directory);
  }
  function resolveDestination() {
    return Promise.resolve([{ address: '1.1.1.1', family: 4 }]);
  }
  function connectDestination(address: string, port: number) {
    if (address !== '1.1.1.1' || port !== 443) throw new Error('Unapproved destination');
    return connect(relayPort, '127.0.0.1');
  }
  const transport = { resolve: resolveDestination, connect: connectDestination };
  let runtime: Awaited<ReturnType<typeof startEgress>> | undefined;
  const relayHost = { ...testRelayHost, transport };
  let registry = new EgressRelayRegistry(recordClose, relayHost);
  const production = receiptOptions.production;
  if (production) {
    runtime = await startEgress(production.actor.store, production.actor.silo, directory,
      recordStartupFailure, relayHost);
    registry = runtime.registry;
  }
  function recordStartupFailure() {
    order.push('egress_receipt_refused');
  }

  async function append(subject: string, type: string, data: EventPayload) {
    const event = envelope('test', subject, type, data);
    const command = { event, expectedSequence: await nats.store.head(subject) };
    if (subject === grantSubject) {
      event.principal = { kind: 'human', id: 'owner' };
      event.source = 'opencrane-server';
    }
    const result = await nats.store.append(command);
    if (result.status !== 'appended') throw new Error('Fixture append unavailable');
    return event;
  }
  async function authorise(incoming: IncomingMessage, response: ServerResponse) {
    authorised++;
    order.push('authz');
    const controlRequest = { method: incoming.method,
      authority: incoming.headers['x-egress-authority'] };
    controlRequests.push(controlRequest);
    const bearer = incoming.headers.authorization;
    if (typeof bearer !== 'string') throw new Error('Missing pass');
    const verification = { issuer, audience: 'computer-egress', algorithms: ['ES256'] };
    const verified = await jwtVerify(bearer.slice(7), pair.publicKey, verification);
    if (verified.payload['permit'] !== permit) throw new Error('Wrong permit');
    const fresh = await authorityFence(nats.store, performance.now(), [grantSubject]);
    if (scenario === 'deny') {
      response.writeHead(403);
      response.end();
      return;
    }
    if (scenario === 'audit-outage') throw new Error('Audit unavailable');
    const boundCall = { ...call, requestId: permit };
    const decision = await append(`decision-${permit}`, 'decision.recorded', {
      requestId: permit, permitId: permit, route: 'egress', outcome: 'allow',
      reason: 'allowed', contextDigest: call.contextDigest,
    });
    order.push('audit');
    if (scenario === 'stop') {
      await actor.configure({ scope: 'global', ceilingCents: 0, setBy: 'owner' });
    }
    if (scenario === 'revoke') {
      const sequence = await nats.store.head(grantSubject);
      const data = { ...rule, expectedSequence: sequence, changedBy: 'owner' };
      await append(grantSubject, 'egress.destination_revoked', data);
    }
    if (scenario === 'gate-outage') throw new Error('Final check unavailable');
    const dispatch = { callId: permit, decisionId: decision.id,
      bodyDigest: call.contextDigest, modelCall: boundCall };
    await actor.admitDispatch(dispatch, fresh);
    order.push('dispatch');
    if (scenario !== 'missing-relay') {
      let target = `127.0.0.1:${relayPort}`;
      if (guarded) {
        const registration = { ...destination, permitId: permit, expiresAt: Date.now() + 1000 };
        target = await registry.register(registration);
      }
      if (scenario === 'foreign-relay') target = 'registry.npmjs.org:443';
      response.setHeader('x-egress-relay', target);
    }
    response.writeHead(200);
    response.end();
  }
  function unavailable(response: ServerResponse, error: unknown) {
    if (error instanceof Error) order.push(`refused:${error.message}`);
    response.writeHead(503);
    response.end();
  }
  function handleDecision(incoming: import('node:http').IncomingMessage,
    response: ServerResponse) {
    if (incoming.url === '/jwks.json') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(keys));
      return;
    }
    if (incoming.url !== '/authorize/egress') {
      response.writeHead(404);
      response.end();
      return;
    }
    void authorise(incoming, response).catch(unavailable.bind(null, response));
  }
  const decision = createServer(handleDecision);
  decision.listen(0, '127.0.0.1');
  await once(decision, 'listening');
  const address = decision.address();
  if (!address || typeof address === 'string') throw new Error('No decision listener');
  let decisionUrl = `http://127.0.0.1:${address.port}`;
  let productionDecision: Awaited<ReturnType<typeof startTestDecision>> | undefined;
  if (production) {
    productionDecision = await startTestDecision(production.actor, production.identity,
      production.binding,
      { egress: registry });
    decisionUrl = productionDecision.url;
  }
  let port = await freePort();
  let readinessPort = await freePort();
  const binary = resolve('spikes/s0-1c-real-model-smoke/.tools/agentgateway-linux-amd64');
  const options: Parameters<typeof startTestGateway>[0] = { binary,
    configFile: `${directory}/config.json`, usageFile: `${directory}/usage.jsonl`,
    keyFile: `${directory}/unused-key`, port, readinessPort, decisionUrl, issuer: production?.identity.issuer ?? issuer,
    dispatchUrl: productionDecision?.dispatchUrl ?? `http://127.0.0.1:${relayPort}`,
    mcpRoutes: [{ serverId: 'fixture', connectionId: 'installed',
      upstream: `127.0.0.1:${relayPort}` }] };
  if (enabled) options.egressDecisionUrl = decisionUrl;
  const gatewayState: { gateway?: Awaited<ReturnType<typeof startTestGateway>> } = {};
  onTestFinished(close);
  await writeFile(options.keyFile, 'fixture-only-unused-key');
  for (let attempt = 0; ; attempt++) {
    try {
      gatewayState.gateway = await startTestGateway(options);
      break;
    } catch (error) {
      const addressInUse = error instanceof Error &&
        /address (?:already )?in use/iu.test(error.message);
      if (!addressInUse || attempt >= 2) throw error;
      port = await freePort();
      readinessPort = await freePort();
      options.port = port;
      options.readinessPort = readinessPort;
    }
  }

  async function token(audience = 'computer-egress', expires = 60) {
    const jwt = new SignJWT({ permit });
    jwt.setProtectedHeader({ alg: 'ES256', kid: 'fixture' });
    jwt.setIssuer(issuer);
    jwt.setAudience(audience);
    jwt.setIssuedAt();
    jwt.setExpirationTime(Math.floor(Date.now() / 1000) + expires);
    return jwt.sign(pair.privateKey);
  }
  async function tunnel(bearer = '', authority = 'registry.npmjs.org:443',
    payload: Buffer = Buffer.from('native-binary-tunnel'),
    afterEcho?: (socket: Socket) => Promise<void>) {
    const headers = { host: authority, 'proxy-authorization': `Bearer ${bearer}`,
      authorization: 'Bearer secret-canary', 'x-turn-token': 'secret-canary',
      'x-egress-relay': `127.0.0.1:${relayPort}`, 'x-requester-id': 'secret-canary' };
    const outgoing = request({ host: '127.0.0.1', port, method: 'CONNECT',
      path: authority, headers });
    const pending = once(outgoing, 'connect');
    outgoing.setTimeout(3000);
    function timedOut() {
      outgoing.destroy(new Error('CONNECT timed out'));
    }
    outgoing.on('timeout', timedOut);
    outgoing.end();
    const reply: unknown[] = await pending;
    const response = reply[0];
    const socket = reply[1];
    if (!(response instanceof IncomingMessage) || !(socket instanceof Socket)) {
      throw new Error('Missing CONNECT reply');
    }
    socket.on('error', ignoreSocketError);
    if (response.statusCode === 200) {
      let echoed = once(socket, 'data');
      if (guarded) {
        echoed = Promise.race([echoed, once(socket, 'close')]);
      }
      socket.write(payload);
      await echoed;
      await afterEcho?.(socket);
    }
    socket.destroy();
    return response.statusCode;
  }
  async function decisionDown() {
    if (!decision.listening) return;
    decision.closeAllConnections();
    const closed = once(decision, 'close');
    decision.close();
    await closed;
  }
  async function restartRuntime() {
    if (!production || !productionDecision)
      throw new Error('Production fixture required');
    const ports = restartPorts(productionDecision.url, productionDecision.budgetUrl);
    await productionDecision.close();
    await runtime?.close();
    production.actor = new BudgetActor(production.actor.store, production.actor.silo);
    await production.actor.start();
    runtime = await startEgress(production.actor.store, production.actor.silo, directory,
      recordStartupFailure, relayHost);
    registry = runtime.registry;
    const settings = { ...ports, egress: registry };
    productionDecision = await startTestDecision(production.actor, production.identity,
      production.binding, settings);
  }
  async function close() {
    await runtime?.close();
    registry.closeAll();
    await gatewayState.gateway?.stop();
    const relayClosed = once(relay, 'close');
    relay.close();
    for (const socket of sockets) socket.destroy();
    await relayClosed;
    await decisionDown();
    await productionDecision?.close();
    if (receiptOptions.captureReceipts) await receipt.retry();
    await nats.close();
    await rm(directory, { recursive: true, force: true });
  }
  function upstreamClosed() {
    return upstreamEnd.promise;
  }
  function activeConnections() {
    return sockets.size;
  }
  return { token, tunnel, actor, order, port, decisionUrl, controlRequests, decisionDown,
    registry, closeRecords, permit, restartRuntime, upstreamClosed, get runtime() { return runtime!; }, activeConnections, receipt, restartReceipt,
    store: nats.store, directory, connection: nats.connection, restartStore,
    received: () => received, connected: () => connected, authorised: () => authorised,
    scenario(value: EgressScenario) { scenario = value; },
    receipts: () => history(nats.store, `decision-${permit}`, 'test') };
}

function ignoreSocketError() {
  // Accept a closed tunnel after a refused CONNECT response.
}
