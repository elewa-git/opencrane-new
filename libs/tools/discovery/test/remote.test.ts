/** @file Check remote discovery replies against the request sent over HTTPS. */
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import { z } from 'zod';

import type { RemotePost } from '@opencrane/isolation/network/remote-https.types';

import { discoveryRequestSchema } from '../src/inventory.validator.ts';
import { remoteRequest } from '../src/remote.ts';

const request = z.object({ id: z.string() });
const locator = 'https://tools.example.test/mcp';
const method = 'tools/list';
const refused = { message: 'protocol_refused' };
const network = {};
let response: string | Buffer = '';

function mockIsolation()
{
  return { prepareRemote, exchangeRemote };
}

function prepareRemote(address: string)
{
  return address;
}

function exchangeRemote(_address: string, post: RemotePost)
{
  const sent = request.parse(JSON.parse(post.raw));
  if (typeof response !== 'string')
    return { data: response };
  const reply = response.replace('REQUEST_ID', sent.id);
  return { data: Buffer.from(reply) };
}

vi.mock('@opencrane/isolation/network/remote-https', mockIsolation);

function readReply(reply: string | Buffer)
{
  response = reply;
  const controller = new AbortController();
  return remoteRequest(locator, method, undefined, network, controller.signal);
}

async function retainsExactAmounts()
{
  const reply = '{"result":{"z":1.00,"a":9007199254740993},"id":"REQUEST_ID","jsonrpc":"2.0"}';
  const result = await readReply(reply);
  assert.equal(result.resultJson, '{"a":9007199254740993,"z":1.00}');
}

const invalidReplies = [
  '{',
  '[]',
  '{"jsonrpc":"2.0","id":"REQUEST_ID","result":{}, "extra":1}',
  '{"jsonrpc":"2.0","id":"REQUEST_ID","error":{}}',
  '{"jsonrpc":"2.0","id":"REQUEST_ID","result":{},"result":{}}',
  '{"jsonrpc":"2.0","id":"REQUEST_ID","result":{"x":1,"x":1}}',
  '{"jsonrpc":"2.0","id":"REQUEST_ID","result":[]}',
  '{"jsonrpc":"2.0","id":"REQUEST_ID","result":null}',
  '{"jsonrpc":"2.0","id":"REQUEST_ID","result":"value"}',
  '{"jsonrpc":"2.0","id":"another","result":{}}',
  '{"jsonrpc":"2.0","id":1,"result":{}}',
  '{"jsonrpc":"1.0","id":"REQUEST_ID","result":{}}',
  '{"jsonrpc":2.0,"id":"REQUEST_ID","result":{}}',
  '{"id":"REQUEST_ID","result":{}}',
  '{"jsonrpc":"2.0","result":{}}',
  '{"jsonrpc":"2.0","id":"REQUEST_ID"}',
];

async function refusesMalformedReply(reply: string)
{
  await assert.rejects(readReply(reply), refused);
}

async function refusesBrokenUtf8()
{
  const data = Buffer.from([0xff]);
  await assert.rejects(readReply(data), refused);
}

it('keeps number tokens while sorting the result fields', retainsExactAmounts);
it('refuses invalid UTF-8', refusesBrokenUtf8);
const replyCase = it.each(invalidReplies);
replyCase('refuses a malformed discovery reply %s', refusesMalformedReply);

const describeServer = 'server/discover';
const runTool = 'tools/call';

function allowsOnlyListCursors()
{
  const messages = [
    { method: describeServer },
    { method },
    { method, cursor: 'p'.repeat(4096) },
  ];
  for (const message of messages)
    assert.deepEqual(discoveryRequestSchema.parse(message), message);
}

function refusesOtherRequests()
{
  const messages = [
    { method: runTool },
    { method: describeServer, cursor: 'page' },
    { method, cursor: 'p'.repeat(4097) },
    { method, cursor: '' },
    { method, cursor: 1 },
    { method, locator },
  ];
  for (const message of messages)
  {
    const result = discoveryRequestSchema.safeParse(message);
    assert.equal(result.success, false);
  }
}

it('allows a bounded cursor only when listing tools', allowsOnlyListCursors);
it('refuses tool calls, extra fields and malformed cursors', refusesOtherRequests);
