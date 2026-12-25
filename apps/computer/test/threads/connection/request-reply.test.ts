/** @file Keep missing acknowledgements distinct from malformed Codex replies. */

import { deepStrictEqual, notStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { it } from 'vitest';
import { z } from 'zod';
import { codexConnection } from '../../../src/codex/codex-connection.ts';
import { checkedRpc } from '../../../src/codex/notifications/request-reply.ts';

const line = z.string();
const request = z.strictObject({
  id: z.string(),
  method: z.string(),
  params: z.strictObject({ threadId: z.string() }),
});

function unexpectedMessage()
{
  throw new Error('Unexpected notification');
}

function invalidOutput()
{
  throw new Error('Malformed output');
}

async function preservesCallerAndResult()
{
  const input = new PassThrough();
  input.setEncoding('utf8');
  const output = new PassThrough();
  const handlers = { message: unexpectedMessage, failed: invalidOutput };
  const transport = codexConnection(input, output, handlers);
  const call = checkedRpc(transport);
  const params = { threadId: 'alpha' };
  const resume = 'thread/resume';
  const unsubscribe = 'thread/unsubscribe';
  try {
    const loading = call(resume, params);
    const text = line.parse(input.read());
    const sent = request.parse(JSON.parse(text));
    strictEqual(sent.method, resume);
    deepStrictEqual(sent.params, params);
    const result = { thread: { id: 'alpha', path: null }, extra: ['retained'] };
    const loaded = { id: sent.id, result };
    output.write(JSON.stringify(loaded) + '\n');
    deepStrictEqual(await loading, result);

    const closing = call(unsubscribe, params);
    const closeText = line.parse(input.read());
    const stop = request.parse(JSON.parse(closeText));
    strictEqual(stop.method, unsubscribe);
    notStrictEqual(stop.id, sent.id);
    const acknowledged = { id: stop.id };
    output.write(JSON.stringify(acknowledged) + '\n');
    strictEqual(await closing, undefined);
  } finally {
    input.destroy();
    output.destroy();
  }
}

function invalidThread()
{
  const malformed = { thread: { id: undefined } };
  return Promise.resolve(malformed);
}

async function rejectsInvalidFields()
{
  const connection = { rpc: invalidThread };
  const call = checkedRpc(connection);
  const params = {};
  const start = 'thread/start';
  await rejects(call(start, params), z.ZodError);
}

it('preserves the thread, extra fields and an omitted unsubscribe result', preservesCallerAndResult);
it('rejects a malformed thread field without treating it as an acknowledgement', rejectsInvalidFields);
