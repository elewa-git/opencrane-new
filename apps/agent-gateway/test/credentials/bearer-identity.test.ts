/** @file Check the verification agent's single permitted MCP request and its account reply. */
import assert from 'node:assert/strict';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';

import { it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';

import { remoteFixture } from '@opencrane/models/testing/remote-mcp';
import type { ApproveIdentity } from '@opencrane/tools-credentials-verification/check.types';

import { gatewayIdentity } from '../../src/credentials/identity.ts';

const material = 'synthetic-key';
const locator = 'https://mcp.example.test/mcp';
const revision = 'a'.repeat(64);
const identity = 'identity';
const account = 'account-a';
const unrelatedRequest = 'another-request';
const requestId = z.object({ id: z.string() });
const json = z.json();
const reference = {
  silo: 'test', memberId: 'alice', serverId: 'server', connectionId: 'installed', sequence: 7,
};
const candidate = { ...reference, material };

async function deniedBeforeResolution()
{
  const approve = vi.fn<ApproveIdentity>();
  const denied = new Error('Access revoked');
  approve.mockRejectedValue(denied);
  const resolve = vi.fn<() => Promise<never>>();
  const network = { resolve };
  const verify = gatewayIdentity(approve, network);
  await assert.rejects(verify(candidate), denied);
  assert.deepEqual(approve.mock.calls, [[reference]]);
  assert.equal(resolve.mock.calls.length, 0);
}

it('refuses a denied account before resolving any address', deniedBeforeResolution);

/** Reject additional private data before calling Approver, even from an in-process caller. */
async function refusesExtendedReference()
{
  const approve = vi.fn<ApproveIdentity>();
  const verify = gatewayIdentity(approve);
  const extended = { ...candidate, additional: material };
  await assert.rejects(verify(extended), /Identity check unavailable/);
  assert.equal(approve.mock.calls.length, 0);
}

it('keeps unexpected candidate fields out of Approver', refusesExtendedReference);

async function revokedBeforeRelease()
{
  const remote = await remoteFixture();
  onTestFinished(remote.close);
  const confirm = vi.fn<() => Promise<void>>();
  const denied = new Error('Review changed during DNS');
  confirm.mockRejectedValue(denied);
  const approve = vi.fn<ApproveIdentity>();
  approve.mockResolvedValue({ toolName: identity, locator, catalogueRevision: revision, confirm });
  const verify = gatewayIdentity(approve, remote.network);
  await assert.rejects(verify(candidate), denied);
  assert.equal(confirm.mock.calls.length, 1);
  assert.equal(remote.connections(), 0);
}

it('withholds the candidate when final permission fails', revokedBeforeRelease);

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
  const confirm = vi.fn<() => Promise<void>>();
  confirm.mockResolvedValue();
  const approve = vi.fn<ApproveIdentity>();
  approve.mockResolvedValue({ toolName: identity, locator, catalogueRevision: revision, confirm });
  const verify = gatewayIdentity(approve, remote.network);
  const verification = verify(candidate);
  if (example === Reply.Accepted)
    assert.equal(await verification, account);
  else
    await assert.rejects(verification);
  assert.deepEqual(approve.mock.calls, [[reference]]);
  assert.equal(confirm.mock.calls.length, 1);
  assert.equal(remote.connections(), 1);
  checkRequest(raw, received);
}

const replies = Object.values(Reply);
const checkResponse = it.each(replies);
checkResponse('checks a single identity reply without retrying: %s', checksReply);
