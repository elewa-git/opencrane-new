/** @file Verify which request and response bytes may cross the remote tool boundary. */
import { rejects } from 'node:assert/strict';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';

import { assert, it } from 'vitest';

import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';

import { forwardRemote, remoteExchange } from '../src/exchange.ts';
import { requireRemoteReply } from '../src/reply.ts';
import { requireRemoteRevision } from '../src/revision.ts';

const mime = 'application/json';
const raw = '{"jsonrpc":"2.0","id":9,"method":"tools/call"}';

function retainsBytes()
{
  const bytes = Buffer.from('{ "jsonrpc":"2.0", "id":9, "result":{"score":3.00} }');
  assert.strictEqual(requireRemoteReply(bytes, mime, raw), bytes);
}

function refusesMismatchedId()
{
  const bytes = Buffer.from('{"jsonrpc":"2.0","id":"9","result":{}}');
  function read()
  {
    return requireRemoteReply(bytes, mime, raw);
  }
  assert.throws(read, 'Remote reply unavailable');
}

function omitsErrorDetails()
{
  const bytes = Buffer.from(
    '{"jsonrpc":"2.0","id":9,"error":{"code":42,"message":"private","data":[9,{"key":true}]}}',
  );
  const result = requireRemoteReply(bytes, mime, raw);
  const safe = '{"jsonrpc":"2.0","id":9,"error":{"code":-32603,"message":"Remote tool error"}}';
  assert.equal(result.toString(), safe);
}

function omitsCredentialInId()
{
  const sent = '{"jsonrpc":"2.0","id":"fixture-value","method":"tools/call"}';
  const bytes = Buffer.from('{"jsonrpc":"2.0","id":"fixture-value","result":{}}');
  const result = requireRemoteReply(bytes, mime, sent, 'fixture-value');
  const safe = '{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"Remote tool error"}}';
  assert.equal(result.toString(), safe);
}

function checksRevision()
{
  const advertised = '{"capabilities":{"experimental":{"io.opencrane/expectedRevision":{}}}}';
  requireRemoteRevision(advertised);
  for (const missing of [undefined, '{}', '{', '{"capabilities":{"experimental":[]}}'])
  {
    function read()
    {
      requireRemoteRevision(missing);
    }
    assert.throws(read, 'Remote MCP revision unavailable');
  }
}

it('returns the original result bytes for the right request', retainsBytes);
it('rejects a reply that changes the request ID type', refusesMismatchedId);
it('keeps remote error messages and data private', omitsErrorDetails);
it('omits a credential copied into the request ID', omitsCredentialInId);
it('requires the remote revision capability', checksRevision);

function refusesDuplicateCapabilities()
{
  const repeated = '"io.opencrane/expectedRevision":{}';
  const ambiguous = '{"capabilities":{"experimental":{' + repeated + ',' + repeated + '}}}';
  function check()
  {
    requireRemoteRevision(ambiguous);
  }
  assert.throws(check, 'Remote MCP revision unavailable');
}

function refusesInvalidError()
{
  const bytes = Buffer.from('{"jsonrpc":"2.0","id":9,"error":{"code":"no","message":"bad"}}');
  function read()
  {
    return requireRemoteReply(bytes, mime, raw);
  }
  assert.throws(read);
}

it('applies the same revision check at dispatch as during catalogue refresh', refusesDuplicateCapabilities);
it('rejects an error with a non-numeric code', refusesInvalidError);

/** Refuse a credential before a network request when either limit is missing or unbounded. */
async function missingSendLimit(settings: RemoteNetwork)
{
  let attempted = false;
  function refuseConnection(): never
  {
    attempted = true;
    throw new Error('A credential reached the network without permission limits');
  }

  const network = { ...settings, request: refuseConnection };
  const address = { address: '203.0.113.1', family: 4 };
  const target = { endpoint: new URL('https://mcp.example.test'), address };
  const approval = { toolName: 'test', schemaDigest: 'fixture' };
  const call = remoteExchange(target, approval, raw, network);
  const socket = new Socket();
  const request = new IncomingMessage(socket);
  const response = new ServerResponse(request);
  function observe(): never
  {
    throw new Error('No call was permitted');
  }

  try
  {
    const result = forwardRemote(call, response, observe, 'fixture-value');
    await rejects(result, /MCP credential refused/);
    assert.isFalse(attempted);
  }
  finally
  {
    socket.destroy();
  }
}

const invalidLimits: RemoteNetwork[] = [
  {},
  { sendDeadline: { deadline: Infinity, expiresAt: Number.MAX_SAFE_INTEGER } },
  { sendDeadline: { deadline: Number.MAX_SAFE_INTEGER, expiresAt: Infinity } },
];
const checkLimits = it.each(invalidLimits);
checkLimits('refuses to send a credential without both finite limits (%#)', missingSendLimit);
