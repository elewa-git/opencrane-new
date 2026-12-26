/** @file Pin the reviewed identity request and check which answers may reach key custody. */
import assert from 'node:assert/strict';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';

import { afterEach, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { envelope } from '@opencrane/event-store/model-event';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { emptyToolPolicy } from '@opencrane/projections/tool-policy';
import type { ToolPolicy } from '@opencrane/protocol/integrations';

import { BearerIdentityRefused, reviewedIdentity, verifyBearerIdentity } from '../src/bearer-identity.ts';
import * as policyReader from '../src/tool-policy.ts';
import { remoteFixture } from './support/remote-mcp.ts';

const material = 'synthetic-key';
const locator = 'https://mcp.example.test/mcp';
const revision = 'a'.repeat(64);
const identity = 'identity';
const account = 'account-a';
const remoteSource = 'remote';
const allowed = 'allow';
const personal = 'personal';
const company = 'company';
const unrelatedRequest = 'another-request';
const registration = {
  serverId: 'server', kind: remoteSource, locator, registeredBy: 'admin',
};
const registered = envelope('test', 'mcp-server', 'mcp.server_registered', registration);
const rows = [{ event: registered, sequence: 1 }];
const requestId = z.object({ id: z.string() });
const json = z.json();

function restore()
{
  vi.restoreAllMocks();
}
afterEach(restore);

function policyFixture(): ToolPolicy
{
  const source = {
    serverId: 'server', connectionId: 'installed', tools: [], toolCount: 0, schemaDigest: revision,
  };
  const catalogue = mcpServerDiscoveredDataSchema.parse(source);
  const tool = {
    name: identity, revision, reviewed: true, readOnly: true, costCents: 0,
    mode: allowed, suggestion: allowed,
  } as const;
  return {
    ...emptyToolPolicy(), serverId: 'server', connectionId: 'installed', accountMode: personal,
    published: true, identityTool: identity, catalogue, tools: [tool],
  };
}

/** Isolate the verifier's own checks from the projection's refusal rules. */
function supplyPolicy(policy: ToolPolicy)
{
  const reader = vi.spyOn(policyReader, 'toolPolicyFromRows');
  reader.mockReturnValue(policy);
}

/** Return the reviewed route and revision without taking a key or making a request. */
function readsReview()
{
  const policy = policyFixture();
  policy.sequence = 7;
  supplyPolicy(policy);
  const expected = {
    serverId: registration.serverId,
    sequence: policy.sequence,
    locator,
    toolName: identity,
    toolRevision: revision,
    catalogueRevision: revision,
  };
  assert.deepEqual(reviewedIdentity(rows), expected);
}

it('returns only the published identity tool and its registered destination', readsReview);

const PolicyFault = {
  Writable: 'read-only',
  Unreviewed: 'reviewed',
  NoPrice: 'zero-cost',
  Company: 'personal',
  Hidden: 'published',
  Missing: 'named-tool',
} as const;

async function refuseInvalidIdentityPolicy(guard: string)
{
  const policy = policyFixture();
  const tool = policy.tools[0];
  assert.ok(tool);
  if (guard === PolicyFault.Writable)
    tool.readOnly = false;
  if (guard === PolicyFault.Unreviewed)
    tool.reviewed = false;
  if (guard === PolicyFault.NoPrice)
    delete tool.costCents;
  if (guard === PolicyFault.Company)
    policy.accountMode = company;
  if (guard === PolicyFault.Hidden)
    policy.published = false;
  if (guard === PolicyFault.Missing)
    policy.tools = [];
  supplyPolicy(policy);
  const resolve = vi.fn<() => Promise<{ address: string; family: number }[]>>();
  const input = { rows, material, network: { resolve } };
  await assert.rejects(verifyBearerIdentity(input), BearerIdentityRefused);
  assert.equal(resolve.mock.calls.length, 0);
}

const policyFaults = Object.values(PolicyFault);
const checkPolicy = it.each(policyFaults);
checkPolicy('refuses an invalid identity policy before DNS: %s', refuseInvalidIdentityPolicy);

async function leavesUnverified()
{
  const policy = policyFixture();
  delete policy.identityTool;
  supplyPolicy(policy);
  const resolve = vi.fn<() => Promise<{ address: string; family: number }[]>>();
  const input = { rows, material, network: { resolve } };
  assert.equal(await verifyBearerIdentity(input), undefined);
  assert.equal(resolve.mock.calls.length, 0);
}

it('leaves an account unverified when the catalogue has no identity tool', leavesUnverified);

const Reply = {
  Accepted: 'safe subject',
  Foreign: 'different request',
  Invalid: 'invalid JSON',
  Encoding: 'malformed UTF-8',
  Oversize: 'oversized body',
  Duplicate: 'duplicate subject',
  Malformed: 'missing subject',
  Long: '256 character subject',
  Space: 'space in subject',
  Failed: 'tool failure',
  Echo: 'copied key',
} as const;

type Example = typeof Reply[keyof typeof Reply];

function replyBody(example: Example, id: string)
{
  if (example === Reply.Invalid)
    return '{';
  if (example === Reply.Duplicate)
    return `{"jsonrpc":"2.0","id":"${id}","result":{"isError":false,` +
      '"structuredContent":{"subject":"one","subject":"two"}}}';
  const subjects = {
    [Reply.Accepted]: account,
    [Reply.Oversize]: account,
    [Reply.Encoding]: account,
    [Reply.Foreign]: account,
    [Reply.Malformed]: undefined,
    [Reply.Long]: 'a'.repeat(256),
    [Reply.Space]: 'bad account',
    [Reply.Failed]: account,
    [Reply.Echo]: material,
  };
  const structuredContent = { subject: subjects[example] };
  const result = { isError: example === Reply.Failed, structuredContent };
  const replyId = example === Reply.Foreign ? unrelatedRequest : id;
  const message = { jsonrpc: '2.0', id: replyId, result };
  const valid = JSON.stringify(message);
  if (example === Reply.Oversize)
    return valid.padStart(16_385);
  if (example === Reply.Encoding)
  {
    // Invalid bytes in an unrelated field still invalidate the entire reply.
    const prefix = valid.slice(0, -1);
    const start = Buffer.from(prefix + ',"note":"');
    const invalid = Buffer.from([0xff]);
    const end = Buffer.from('"}');
    return Buffer.concat([start, invalid, end]);
  }
  return valid;
}

/** Check the external fields independently of the constants that produced them. */
function checkRequest(raw: string, headers: IncomingHttpHeaders)
{
  const actual = json.parse(JSON.parse(raw));
  const { id } = requestId.parse(actual);
  const expected = {
    jsonrpc: '2.0', id, method: 'tools/call',
    params: {
      name: identity, arguments: {},
      _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
    },
  };
  assert.deepEqual(actual, expected);
  assert.equal(headers.authorization, 'Bearer ' + material);
  assert.equal(headers['mcp-protocol-version'], '2026-07-28');
  assert.equal(headers['mcp-method'], 'tools/call');
  assert.equal(headers['mcp-name'], identity);
  assert.equal(headers['x-opencrane-mcp-revision'], revision);
}

async function checksReply(example: Example)
{
  let raw = '';
  let received: IncomingHttpHeaders = {};

  function handler(request: IncomingMessage, reply: ServerResponse)
  {
    received = request.headers;
    request.setEncoding('utf8');

    function collect(chunk: string)
    {
      raw += chunk;
    }

    function respond()
    {
      const message = requestId.parse(JSON.parse(raw));
      const headers = { 'content-type': 'application/json' };
      reply.writeHead(200, headers);
      reply.end(replyBody(example, message.id));
    }

    request.on('data', collect);
    request.on('end', respond);
  }

  const remote = await remoteFixture(false, handler);
  onTestFinished(remote.close);
  supplyPolicy(policyFixture());
  const input = { rows, material, network: remote.network };
  const verification = verifyBearerIdentity(input);
  if (example === Reply.Accepted)
  {
    const expected = {
      toolName: identity, toolRevision: revision,
      account: { issuer: locator, subject: account, scopes: [], expiresAt: Number.MAX_SAFE_INTEGER },
    };
    assert.deepEqual(await verification, expected);
  }
  else
    await assert.rejects(verification, BearerIdentityRefused);
  assert.equal(remote.connections(), 1);
  checkRequest(raw, received);
}

const replies = Object.values(Reply);
const checkResponse = it.each(replies);
checkResponse('checks a single identity reply without retrying: %s', checksReply);
