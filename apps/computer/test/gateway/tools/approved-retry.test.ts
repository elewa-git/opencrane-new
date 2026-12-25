/** @file Check when a failed call that a member approved may be kept for one retry. */
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { afterEach, expect, it } from 'vitest';

import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { proxyRequests } from '../../../src/gateway/proxy-requests.ts';
import { forward } from '../../../src/gateway/tools/forward.ts';
import type {
  ApprovedAttempt, Catalogue, ProxyGrant, ToolExchange,
} from '../../../src/gateway/tools/proxy.types.ts';
import { retainForRetry } from '../../../src/turns/approval-holds.ts';
import type { ToolServer } from '../../../src/turns/input/turn-frame.types.ts';

const servers: Server[] = [];
const approvalId = 'approval';
const toolName = 'lookup';

/** Listen on a free local port and remember the server for cleanup. */
async function listen(server: Server): Promise<string>
{
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('The test server has no local port');
  return `http://127.0.0.1:${address.port}`;
}

/** Close every connection before the next case starts. */
async function closeServers()
{
  for (const server of servers.splice(0))
  {
    server.closeAllConnections();
    await server[Symbol.asyncDispose]();
  }
}
afterEach(closeServers);

/** Fail an approved call at the gateway and report what its caller received. */
async function failApprovedCall(keep: boolean)
{
  const approvals: (string | string[] | undefined)[] = [];
  /** Record the approval sent with the call and refuse the connection to the tool. */
  function refuse(incoming: IncomingMessage, response: ServerResponse)
  {
    approvals.push(incoming.headers['x-opencrane-approval-id']);
    incoming.resume();
    response.writeHead(503);
    response.end();
  }
  const upstream = createServer(refuse);
  const gateway = await listen(upstream);
  const attempts: string[] = [];
  /** Say whether the original caller still owns the request. */
  function keepFailedAttempt()
  {
    attempts.push(approvalId);
    return keep;
  }
  const approved: ApprovedAttempt = { approvalId, keepFailedAttempt };
  const grant: ProxyGrant = { turnId: 'turn', computer: 'computer-pass', token: 'turn-pass',
    expires: Date.now() + 60_000 };
  const outcomes: Awaited<ReturnType<typeof forward>>[] = [];
  const written: boolean[] = [];
  const failures: Error[] = [];
  /** Close the caller's connection so a broken test cannot wait for a reply. */
  function fail(error: Error)
  {
    failures.push(error);
    const closing = closeServers();
    closing.catch(rememberFailure);
  }
  /** Keep a cleanup failure visible in the result. */
  function rememberFailure(error: Error)
  {
    failures.push(error);
  }
  /** Forward the call and finish a kept response only after recording that it was still open. */
  async function receive(incoming: IncomingMessage, response: ServerResponse)
  {
    incoming.resume();
    const expiry = setTimeout(rememberFailure, 60_000, new Error('The call did not finish'));
    const server: ToolServer = { key: 'server', serverId: 'server', connectionId: 'connection',
      definitions: [], modes: { [toolName]: ToolMode.Ask } };
    const offered = new Map<string, ToolServer>([['server', server]]);
    const listed = new Set<string>();
    const load: Catalogue = { restricted: false, owner: 'chat', turnId: 'turn',
      conversation: 'chat', servers: offered, listed, expiry };
    const selection = { load, server, thread: 'thread', name: toolName };
    const exchange: ToolExchange = { incoming, response, gateway, selection, id: 1,
      requests: proxyRequests() };
    const body = Buffer.from('{}');
    const outcome = await forward(exchange, grant, body, approved);
    clearTimeout(expiry);
    outcomes.push(outcome);
    written.push(response.writableEnded);
    if (!response.writableEnded)
      response.end('kept');
  }
  /** Start each call without returning its promise to the HTTP server. */
  function accept(incoming: IncomingMessage, response: ServerResponse)
  {
    const reply = receive(incoming, response);
    reply.catch(fail);
  }
  const caller = createServer(accept);
  const address = await listen(caller);
  const reply = await fetch(address, { method: 'POST', headers: { 'mcp-name': toolName } });
  const text = await reply.text();
  return { approvals, attempts, outcomes, written, text, failures };
}

it('keeps the caller waiting when its approved call can be retried', async function keepsCall()
{
  const result = await failApprovedCall(true);
  const expected = { approvals: [approvalId], attempts: [approvalId],
    outcomes: [retainForRetry], written: [false], text: 'kept',
    failures: [] };
  const received = expect(result);
  received.toEqual(expected);
});

it('reports an unconfirmed result when the call cannot be kept', async function reportsFailure()
{
  const result = await failApprovedCall(false);
  const retained = expect(result.outcomes);
  retained.toEqual([undefined]);
  const finished = expect(result.written);
  finished.toEqual([true]);
  const failures = expect(result.failures);
  failures.toEqual([]);
  const message = expect(result.text);
  message.toContain('did not confirm a result');
});
