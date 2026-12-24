/** @file Route Codex model and tool calls through the gateway under a live turn grant. */

import { webAccess } from '../web/web-access.ts';
// Give Codex one credential for this computer and a separate grant for each thread.
import { createServer, request } from 'node:http';
import { chmodSync, writeFileSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { body, json } from '../codex/http.ts';
import { jsonObject } from '../json/message.ts';
import type { JsonObject } from '../json/message.types.ts';
import { ProxyControlPath } from './proxy-control.ts';
import { approvalHolds } from '../turns/approval-holds.ts';
import { mcpProxy, type ProxyGrant } from './mcp-proxy.ts';
import { proxyRequests } from './proxy-requests.ts';
import { privateCallers } from '@opencrane/models/private-callers';
import { modelGatewayRequest, responsesPath } from '@opencrane/models/routing';

const absentCredential = '';

// Let Codex use the computer for ten minutes before it needs a new turn grant.
const CALLER_CREDENTIAL_LIFETIME_MS = 600_000;
// Match the two-minute limit on turn tokens in libs/auth/main/src/tokens.ts.
const MAX_TURN_GRANT_LIFETIME_MS = 120_000;
// Close a model request after two minutes without activity on its connection.
const UPSTREAM_REQUEST_TIMEOUT_MS = 120_000;

interface ProxyOptions {
  callerPath: string; controlSocket: string; port: number; webDirectory?: string;
}
const DEFAULT_PROXY_OPTIONS: ProxyOptions = {
  callerPath: '/home/codex/caller', controlSocket: '/run/codex/control.sock', port: 8080,
};
/** Report that approvals cannot wait without a notification handler. */
function unavailableWaiting() { return false; }
/** Refuse to renew access without a renewal service. */
function unavailableRenewal() { return Promise.reject(new Error('Approval unavailable')); }
const UNAVAILABLE_APPROVALS = { waiting: unavailableWaiting, renew: unavailableRenewal };

/** Connect the Web request exchange to the current turn grants. */
function startWebAccess(directory: string | undefined, gateway: string,
  turns: Map<string, ProxyGrant>, callers: ReturnType<typeof privateCallers>) {
  if (!directory) {
    return undefined;
  }
  /** Decide whether the given turn may use Web access. */
  function permitsWeb(turnId: string) {
    // Keep private grants out of the shell web exchange, including renewed grants.
    return callers.permits(undefined, turnId);
  }
  return webAccess(directory, gateway, turns, permitsWeb);
}

/** Check the caller and live turn before forwarding any request to the configured gateway. */
export async function proxy(gateway: string, options = DEFAULT_PROXY_OPTIONS,
  caller = randomBytes(32).toString('hex'),
  approvalDriver: Parameters<typeof approvalHolds>[0] = UNAVAILABLE_APPROVALS, controlKey?: string) {
  let deadline = Date.now() + CALLER_CREDENTIAL_LIFETIME_MS;
  const turns = new Map<string, ProxyGrant>();
  const cancelledTurns = new Set<string>();
  const requests = proxyRequests();
  const approvals = approvalHolds(approvalDriver);
  const mcp = mcpProxy(gateway, turns, approvals);
  /** Drop pending requests and permissions when a turn ends. */
  function dropTurnAccess(turnId: string, thread?: string) {
    cancelledTurns.add(turnId);
    if (thread && turns.get(thread)?.turnId === turnId) turns.delete(thread);
    mcp.dropTurn(turnId);
    requests.drop(turnId);
    web?.drop(turnId);
  }
  const privateAuthority = privateCallers(dropTurnAccess);
  const web = startWebAccess(options.webDirectory, gateway, turns, privateAuthority);
  /** Check whether the caller belongs to a private session. */
  function privateCaller(binding: Parameters<typeof privateAuthority.register>[0]) {
    if (cancelledTurns.has(binding.turnId)) throw new Error('Turn ended');
    for (const grant of turns.values()) {
      if (grant.turnId === binding.turnId) throw new Error('Turn already granted');
    }
    const registration = privateAuthority.register(binding);
    const turnId = binding.turnId;
    /** Bind the proxy to the current private caller. */
    function bind(thread: string) {
      // Refuse existing ordinary work before recording ownership of this thread.
      const grant = turns.get(thread);
      if (grant && grant.turnId !== turnId) throw new Error('Private caller refused');
      mcp.checkPrivateThread(thread, turnId);
      registration.bind(thread);
    }
    return { caller: registration.caller, bind, close: registration.close };
  }
  writeFileSync(options.callerPath, caller, { mode: 0o600 });
  const control = createServer((req, res) => {
    void (async () => {
      if (controlKey && !ordinaryCaller(req.headers.authorization, controlKey, Infinity)) {
        json(res, { error: 'control' }, 401);
        return;
      }
      const input = jsonObject(await body(req));
      if (req.method !== 'POST') throw new Error('Bad request');
      if (req.url === ProxyControlPath.Catalogue) {
        const turnId = input['turnId'];
        if (typeof turnId !== 'string')
          throw new Error('Bad request');
        if (cancelledTurns.has(turnId))
          throw new Error('Turn ended');
        const restricted = privateAuthority.check(input);
        mcp.catalogue(input, restricted);
        deadline = Date.now() + CALLER_CREDENTIAL_LIFETIME_MS;
        json(res, { ok: true });
        return;
      }
      if (req.url === ProxyControlPath.Ready) {
        await mcp.discovered(input);
        json(res, { ok: true });
        return;
      }
      if (req.url === ProxyControlPath.DropCatalogue) {
        mcp.drop(input);
        json(res, { ok: true });
        return;
      }
      if (typeof input['thread'] !== 'string' || typeof input['turnId'] !== 'string') {
        throw new Error('Bad request');
      }
      if (req.url === ProxyControlPath.Drop) {
        privateAuthority.remove(input['turnId']);
        // Remove access before acknowledging Stop, including work that is still fetching a page.
        dropTurnAccess(input['turnId'], input['thread']);
        mcp.dropThread(input['thread'], input['turnId']);
      }
      else if (req.url === ProxyControlPath.Grant) {
        if (cancelledTurns.has(input['turnId'])) throw new Error('Turn ended');
        privateAuthority.check(input);
        const grant = readGrant(input, input['turnId']);
        deadline = Date.now() + CALLER_CREDENTIAL_LIFETIME_MS;
        turns.set(input['thread'], grant);
        mcp.extendThread(input['thread'], grant.expires);
      } else { json(res, { error: 'path' }, 404); return; }
      json(res, { ok: true });
    })().catch(() => json(res, { error: 'bad input' }, 400));
  });
  await new Promise<void>((resolve, reject) => {
    control.once('error', reject);
    control.listen(options.controlSocket, () => { chmodSync(options.controlSocket, 0o600); resolve(); });
  });
  const server = createServer((req, res) => {
    void (async () => {
      const privateTurn = privateAuthority.identify(req.headers.authorization ?? absentCredential);
      const ordinary = ordinaryCaller(req.headers.authorization, caller, deadline);
      if (!privateTurn && !ordinary) {
        json(res, { error: 'caller' }, 401); return;
      }
      if (req.url?.startsWith('/mcp/')) {
        /** Check that the caller may act on the selected turn. */
        function permits(turnId: string, thread?: string) {
          return privateAuthority.permits(privateTurn, turnId, thread);
        }
        await mcp.handle(req, res, permits);
        return;
      }
      const thread = req.headers['session-id'];
      const grant = typeof thread === 'string' ? turns.get(thread) : undefined;
      if (!grant || Date.now() >= grant.expires
        || !privateAuthority.permits(privateTurn, grant.turnId, String(thread))) {
        json(res, { error: 'no live turn' }, 403);
        return;
      }
      if (req.url !== responsesPath || req.method !== 'POST') {
        json(res, { error: 'route' }, 404);
        return;
      }
      const payload = jsonObject(await body(req));
      // Recheck after reading the body: Stop may have removed this pass while it arrived.
      if (turns.get(String(thread)) !== grant || Date.now() >= grant.expires
        || !privateAuthority.permits(privateTurn, grant.turnId, String(thread))) {
        json(res, { error: 'no live turn' }, 403);
        return;
      }
      const { path, headers, raw } = modelGatewayRequest(grant, String(thread), payload);
      const receiveModelResponse = requests.forward.bind(undefined, grant.turnId, res);
      const outgoing = request(gateway + path, { method: 'POST', headers }, receiveModelResponse);
      outgoing.setTimeout(UPSTREAM_REQUEST_TIMEOUT_MS, () => outgoing.destroy());
      outgoing.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      requests.track(grant.turnId, outgoing, res);
      outgoing.end(raw);
    })().catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); });
  });
  // Allow a tool request to wait for a decision and still return its result.
  server.requestTimeout = 17 * 60_000;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject); server.listen(options.port, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Proxy listen failed');
  return { caller, approvals, modelRefusal: requests.modelRefusal,
    retainedCall: mcp.retainedCall, privateCaller, privateAuthority,
    /** Report whether a private call still needs the proxy. */
    hasHeldPrivateCall: () => mcp.hasHeldPrivateCall,
    url: `http://127.0.0.1:${address.port}`,
    /** Close the proxy and release its connections. */
    close: async () =>
    {
      web?.close();
      privateAuthority.close();
      server.closeAllConnections();
      control.closeAllConnections();
      await Promise.all([server, control].map(listener => new Promise<void>((resolve, reject) =>
        listener.close(error => error ? reject(error) : resolve()))));
    }
  };
}

/** Read the grant fields needed to route an authorised request. */
function readGrant(input: JsonObject, turnId: string): ProxyGrant {
  if (typeof input['computer'] !== 'string' || typeof input['token'] !== 'string'
    || typeof input['expires'] !== 'number' || !Number.isSafeInteger(input['expires'])
    || input['expires'] <= Date.now()
    || input['expires'] > Date.now() + MAX_TURN_GRANT_LIFETIME_MS) {
    throw new Error('Bad grant');
  }
  const grant: ProxyGrant = { turnId, computer: input['computer'],
    token: input['token'], expires: input['expires'] };
  if (typeof input['conversation'] === 'string') grant.conversation = input['conversation'];
  if (typeof input['computerId'] === 'string') grant.computerId = input['computerId'];
  if (typeof input['generation'] === 'number') grant.generation = input['generation'];
  return grant;
}

/** Check the ordinary caller credential and its deadline. */
function ordinaryCaller(authorization: string | undefined, caller: string, deadline: number) {
  const supplied = Buffer.from(authorization ?? absentCredential);
  const expected = Buffer.from(`Bearer ${caller}`);
  return Date.now() < deadline && supplied.length === expected.length
    && timingSafeEqual(supplied, expected);
}
