/** @file Prove that only checked reports can leave Gateway over its private Budget connection. */

import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer as httpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';

import { afterEach, it, onTestFinished, vi } from 'vitest';

import {
  ensureBudgetCommandCredentials, ensureUsageCredentials,
} from '../../../../infra/dev-stack/key-check-certificates.ts';
import { localService } from '../../../../infra/dev-stack/test/service-name.ts';
import { usageClient } from '../../src/commands/usage.ts';

const loopback = '127.0.0.1';
const namespace = 'north-test';
const service = 'budget.north-test.svc';
const route = '/usage';
const tlsVersion = 'TLSv1.3';
const id = 'e2c0eb88-6c6e-438e-9f46-aea97ef8db02';
const observation = { id, inputTokens: 38, outputTokens: 4 };
const receipt = '{"id":"' + id + '"}';

/** Remove the isolated Service resolver even when an assertion fails. */
function restore()
{
  vi.restoreAllMocks();
}

afterEach(restore);

/** Issue the test identities outside the checkout and discard the private files after each case. */
async function identities(serviceName?: string)
{
  const root = join(tmpdir(), 'private-usage-');
  const directory = await mkdtemp(root);

  /** Release keys even when TLS fails before the test starts. */
  function removeKeys()
  {
    const options = { recursive: true, force: true };
    return rm(directory, options);
  }

  onTestFinished(removeKeys);
  const roles = await ensureUsageCredentials(directory, serviceName);
  return { directory, roles };
}

/** Count raw sockets to distinguish local rejection from a request rejected by the writer. */
async function endpoint(serviceName?: string)
{
  const { directory, roles } = await identities(serviceName);
  let connections = 0;
  let calls = 0;
  let host: string | undefined;

  /** Record a connection before the handshake or the HTTP request can complete. */
  function connected()
  {
    connections++;
  }

  /** Acknowledge a single authenticated request on the expected path. */
  function acknowledge(request: IncomingMessage, response: ServerResponse)
  {
    const socket = request.socket;
    request.resume();
    if (!(socket instanceof TLSSocket) || !socket.authorized || socket.getProtocol() !== tlsVersion ||
        request.url !== route || request.method !== 'POST' || request.headers.authorization)
    {
      response.destroy();
      return;
    }
    calls++;
    host = request.headers.host;
    response.end(receipt);
  }

  /** Take a fresh snapshot after rejected, successful or failed exchanges. */
  function activity()
  {
    return { connections, calls, host };
  }

  const settings = { ...roles.writer, requestCert: true, rejectUnauthorized: true };
  const server = createServer(settings, acknowledge);
  server.on('connection', connected);
  server.listen(0, loopback);
  await once(server, 'listening');
  const close = server[Symbol.asyncDispose].bind(server);
  onTestFinished(close);
  const address = server.address();
  assert(address && typeof address !== 'string');
  return { directory, roles, port: address.port, activity };
}

/** Refuse invalid input locally even if the selected writer would return a valid receipt. */
async function protectsLoopback()
{
  const { roles, port, directory, activity } = await endpoint();
  const command = await ensureBudgetCommandCredentials(directory);
  const otherRole = usageClient.bind(null, port, command.gateway);
  assert.throws(otherRole);
  const reversed = usageClient.bind(null, port, roles.writer);
  assert.throws(reversed);
  for (const value of [-1, 0, 0.5, 65_536, NaN, Infinity])
  {
    const invalidPort = usageClient.bind(null, value, roles.gateway);
    assert.throws(invalidPort);
  }
  const send = usageClient(port, roles.gateway);
  const amount = { ...observation, costCents: 10 };
  const negative = { ...observation, inputTokens: -1 };
  const fractional = { ...observation, outputTokens: 0.25 };
  const malformed = { ...observation, id: 'invalid-permit' };
  for (const invalid of [amount, negative, fractional, malformed])
    await assert.rejects(send(invalid));
  const rejected = activity();
  assert.equal(rejected.connections, 0);
  await send(observation);
  const accepted = activity();
  assert.equal(accepted.connections, 1);
  assert.equal(accepted.calls, 1);
  assert.equal(accepted.host, loopback + ':' + port);
}

it('rejects an invalid port, role or report before any connection', protectsLoopback);

/** Resolve only the selected installation's Budget Service and require its exact identity. */
async function checksService()
{
  const { roles, port, activity } = await endpoint(namespace);
  const names = localService();
  const invalid = [
    '', service, 'other.host', 'budget:443', 'north/path', 'https://' + service, 'http://' + service,
  ];
  for (const value of invalid)
  {
    const refuse = usageClient.bind(null, port, roles.gateway, value);
    assert.throws(refuse);
  }
  assert.deepEqual(names, []);
  const initial = activity();
  assert.equal(initial.connections, 0);
  const wrongService = usageClient(port, roles.gateway, 'south-test');
  await assert.rejects(wrongService(observation));
  const wrongAddress = usageClient(port, roles.gateway);
  await assert.rejects(wrongAddress(observation));
  const send = usageClient(port, roles.gateway, namespace);
  await send(observation);
  assert.deepEqual(names, ['budget.south-test.svc', service]);
  const accepted = activity();
  assert.equal(accepted.connections, 3);
  assert.equal(accepted.calls, 1);
  assert.equal(accepted.host, service + ':' + port);
}

it('accepts a single namespace and verifies the resulting service host and port', checksService);

/** A port serving plain HTTP must never receive the usage body, even on a second attempt. */
async function rejectsPlainHttp()
{
  const { roles } = await identities();
  let calls = 0;
  let connections = 0;

  /** Count the attempted handshake as well as any unsafe downgrade. */
  function connected()
  {
    connections++;
  }

  /** Make a downgrade observable by returning a plausible receipt for a cleartext request. */
  function respond(request: IncomingMessage, response: ServerResponse)
  {
    request.resume();
    calls++;
    response.end(receipt);
  }

  const server = httpServer(respond);
  server.on('connection', connected);
  server.listen(0, loopback);
  await once(server, 'listening');
  try
  {
    const address = server.address();
    assert(address && typeof address !== 'string');
    const send = usageClient(address.port, roles.gateway);
    await assert.rejects(send(observation));
    assert.equal(connections, 1);
    assert.equal(calls, 0);
  }
  finally
  {
    await server[Symbol.asyncDispose]();
  }
}

it('refuses a plain HTTP writer without sending a report or retrying', rejectsPlainHttp);
