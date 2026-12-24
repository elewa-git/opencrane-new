/** @file Pin the tool request bytes and signed thread checks used before admission. */
import { assert, it } from 'vitest';

import { parseMcpCall, requireMcpThread } from '../src/call.ts';

const metadata = {
  'io.modelcontextprotocol/protocolVersion': '2026-07-28' as const,
  'io.modelcontextprotocol/clientCapabilities': { nested: [false, null, { count: 2 }] },
  'x-codex-turn-metadata': { thread_id: 'thread' },
  threadId: 'thread',
  callId: 'call_1',
};

/** Supply original argument bytes so that JavaScript cannot round the input first. */
function request(argumentsText: string, details = metadata): string
{
  const prefix = '{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":"read",';
  const fields = '"_meta":' + JSON.stringify(details) + ',"arguments":' + argumentsText;
  return prefix + fields + '}}';
}

/** Use the decoded fields for policy and the precise number spelling for approval. */
function acceptsCall()
{
  const encoded = request('{"z":9007199254740993,"a":[1.00,null,"1",false]}');
  const { call, args } = parseMcpCall(encoded);
  assert.equal(call.id, 12);
  assert.deepEqual(call.params._meta, metadata);
  assert.equal(args.canonical, '{"a":[1.00,null,"1",false],"z":9007199254740993}');
  requireMcpThread(call, 'thread');
}

/** Preserve legal exponents even when the decoded number exceeds the JavaScript range. */
function retainsLargeExponents()
{
  const encoded = request('{"z":1e900,"a":[{"n":-1e500}]}');
  const { args, call } = parseMcpCall(encoded);
  assert.equal(args.canonical, '{"a":[{"n":-1e500}],"z":1e900}');
  assert.deepEqual(call.params.arguments, { z: Infinity, a: [{ n: -Infinity }] });
}

/** Neither the client nor the turn metadata may redirect the call to another thread. */
function refusesForeignThread()
{
  const altered = { ...metadata, 'x-codex-turn-metadata': { thread_id: 'another' } };
  const original = parseMcpCall(request('{}'));
  const modified = parseMcpCall(request('{}', altered));

  /** Check the thread claimed by the tool client. */
  function differentTurn()
  {
    requireMcpThread(original.call, 'another');
  }

  /** Check the thread in the optional metadata independently. */
  function differentMetadata()
  {
    requireMcpThread(modified.call, 'thread');
  }

  assert.throws(differentTurn, 'MCP thread refused');
  assert.throws(differentMetadata, 'MCP metadata thread refused');
}

/** Refuse arguments that are ambiguous or cannot name fields. */
function refusesArguments(raw: string)
{
  const encoded = request(raw);

  /** Read the exact bytes being tested. */
  function read()
  {
    parseMcpCall(encoded);
  }
  assert.throws(read);
}

const refused = [
  'null', '1', '[]', '{"k":1,"\\u006b":2}', '{"field":{"constructor":0}}',
  '{"n":Infinity}', '{"n":-Infinity}', '{"n":NaN}',
];
it('keeps exact argument spelling for a matching tool call', acceptsCall);
it('keeps valid exponents outside the JavaScript number range', retainsLargeExponents);
it('checks both thread references against the signed turn', refusesForeignThread);
it.each(refused)('rejects invalid tool arguments %s', refusesArguments);
