/** @file Start private approval peers with temporary identities on an isolated test port. */

import assert from 'node:assert/strict';
import dns from 'node:dns';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LookupFunction } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import type {
  ApprovalCredentials, ReviewIdentity,
} from '@opencrane/tools-credentials-approval/approval.types';

import { gatewayIdentity } from '../../../apps/agent-gateway/src/credentials/identity.ts';
import { remoteApproval } from '../../../apps/agent-gateway/src/credentials/approval.ts';
import { startPersonalApproval } from '../../../apps/approver/src/approval.ts';
import { ensureApprovalCredentials, ensureKeyCheckCredentials } from '../key-check-certificates.ts';

/** Resolve the test Service locally while leaving the TLS certificate and host checks intact. */
export function localService()
{
  const queries: string[] = [];
  const resolver: { lookup: LookupFunction } = dns;
  /** Record the requested Service name and return loopback in the caller's expected shape. */
  const lookup: LookupFunction = function lookup(hostname, options, done)
  {
    queries.push(hostname);
    const address = '127.0.0.1';
    const family = 4;
    if (options.all)
    {
      const result = { address, family };
      done(null, [result]);
      return;
    }
    done(null, address, family);
  };
  const serviceLookup = vi.spyOn(resolver, 'lookup');
  serviceLookup.mockImplementation(lookup);
  return queries;
}

/** Give the launcher only its client leaf, private key, public authority and Service settings. */
export function packagedSettings(directory: string, port: number, namespace?: string)
{
  const files = join(directory, 'personal-key-approval');
  return {
    GATEWAY_KEY_CHECK_PORT: '43009',
    PERSONAL_APPROVAL_NAMESPACE: namespace,
    PERSONAL_APPROVAL_PORT: String(port),
    PERSONAL_APPROVAL_CA_FILE: join(files, 'ca.crt'),
    PERSONAL_APPROVAL_CERT_FILE: join(files, 'gateway.crt'),
    PERSONAL_APPROVAL_KEY_FILE: join(files, 'gateway.key'),
  };
}

/** Keep test credentials separate from all installation and release files. */
export async function approvalFixture(store: EventStore, review: ReviewIdentity,
  namespace?: string)
{
  const root = join(tmpdir(), 'approval-exchange-');
  const directory = await mkdtemp(root);
  /** Discard private test keys after the listeners stop. */
  async function clean()
  {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
  onTestFinished(clean);
  const roles = await ensureApprovalCredentials(directory, namespace);
  /** Give each replica its own sockets while sharing verified roles and saved history. */
  async function replica()
  {
    const instance = await startPersonalApproval(0, roles.approver, review);
    onTestFinished(instance.close);
    return instance;
  }
  const listener = await replica();
  const port = listener.port;
  const env = packagedSettings(directory, port, namespace);
  /** Test how the client handles other credentials and a different listener. */
  function client(identity: ApprovalCredentials = roles.gateway, destination = port,
    installation = namespace)
  {
    return remoteApproval(store, 'one', destination, identity, installation);
  }

  /** Issue the different client used only for sending the candidate to Gateway. */
  function submission()
  {
    return ensureKeyCheckCredentials(directory);
  }

  /** Issue a second silo's credentials to test isolation with the correct role names. */
  function foreign()
  {
    const nested = join(directory, 'personal-key-approval');
    return ensureApprovalCredentials(nested);
  }

  /** Exercise the verification agent against a real HTTPS MCP after a controlled DNS step. */
  async function mcp(duringDns?: () => Promise<void>)
  {
    const upstream = await testIdentityTool();
    const network = upstream.network;
    const lookup = network.resolve;
    /** Allow a saved grant to change between the review and the pinned send. */
    async function resolve(hostname: string)
    {
      await duringDns?.();
      assert.ok(lookup);
      return lookup(hostname);
    }
    const pinned = { ...network, resolve };
    const verify = gatewayIdentity(client(), pinned);
    return { verify, requests: upstream.requests };
  }

  return { env, roles, listener, replica, client, submission, foreign, mcp };
}

const missingHeader = 'missing';
const requestId = z.object({ id: z.uuid() });

/** Return only a subject and the correlation ID so a leaked credential cannot pass the test. */
async function testIdentityTool()
{
  const requests: string[] = [];
  /** Observe the one permitted bearer header on the separate MCP connection. */
  function receive(request: IncomingMessage, response: ServerResponse)
  {
    const chunks: Buffer[] = [];
    function collect(chunk: Buffer)
    {
      chunks.push(chunk);
    }
    function reply()
    {
      const bytes = Buffer.concat(chunks);
      const { id } = requestId.parse(JSON.parse(bytes.toString()));
      requests.push(request.headers.authorization ?? missingHeader);
      const result = { isError: false, structuredContent: { subject: 'member-one' } };
      const body = { jsonrpc: '2.0', id, result };
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify(body));
    }
    request.on('data', collect);
    request.on('end', reply);
  }
  const remote = await remoteFixture(false, receive);
  onTestFinished(remote.close);
  return { network: remote.network, requests };
}
