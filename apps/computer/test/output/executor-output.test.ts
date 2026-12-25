/** @file Bind terminal output to the command that started it and check the last bytes at closure. */
import assert from 'node:assert/strict';
import { it } from 'vitest';

import { executorOutput } from '../../src/terminal/output/executor-output.ts';
import type { ExecutorOutputBatch } from '../../src/terminal/output/history/terminal-output.types.ts';

const processName = 'process';
const processField = 'processId';
const invalidIdentity = 42;
const identityFields = [processField, 'threadId', 'toolCallId'] as const;

type StartOverrides = {
  processId?: number;
  metadata?: { threadId: string | number; toolCallId: string | number };
};

function fixture(environment: NodeJS.ProcessEnv = process.env)
{
  let latest: ExecutorOutputBatch = { outputs: [] };
  function publish(batch: ExecutorOutputBatch)
  {
    latest = structuredClone(batch);
  }
  const observer = executorOutput(publish, environment);
  const owner = Symbol();
  function start(processId = processName, extra: StartOverrides = {})
  {
    const metadata = { threadId: 'thread', toolCallId: 'command' };
    const params = { processId, metadata, ...extra };
    const request = { method: 'process/start', params };
    observer.request(owner, request);
  }
  function output(
    chunk: Buffer, seq: number, source = owner, processId: string | number = processName,
  )
  {
    const params = { processId, seq, stream: 'stdout', chunk: chunk.toString('base64') };
    const message = { method: 'process/output', params };
    observer.response(source, JSON.stringify(message));
  }
  function current()
  {
    return latest.outputs;
  }
  return { observer, owner, start, output, current };
}

function capturesFirstExecutorOutput()
{
  const test = fixture();
  test.start();
  test.output(Buffer.from('first\n'), 1);
  assert.deepEqual(test.current(), [{ threadId: 'thread', itemId: 'command', output: 'first\n' }]);
  test.output(Buffer.from('duplicate'), 1);
  test.output(Buffer.from('last\n'), 2);
  assert.equal(test.current()[0]?.output, 'first\nlast\n');
}
it('captures the first executor output before a native command watcher exists',
  capturesFirstExecutorOutput);

function ignoresUnboundOutput()
{
  const test = fixture();
  const fileHelper = { method: 'process/start', params: { processId: 'upload' } };
  test.observer.request(test.owner, fileHelper);
  test.output(Buffer.from('file bytes'), 1, test.owner, 'upload');
  assert.deepEqual(test.current(), []);
  test.start();
  test.output(Buffer.from('other connection'), 1, Symbol());
  assert.deepEqual(test.current(), []);
  test.observer.close(test.owner);
  test.output(Buffer.from('closed'), 1);
  assert.deepEqual(test.current(), []);
}
it('ignores file helpers, another connection and closed connections', ignoresUnboundOutput);

function ignoresAnotherProcessOnSameConnection()
{
  const test = fixture();
  test.start();
  test.output(Buffer.from('another process'), 1, test.owner, 'foreign-process');
  assert.deepEqual(test.current(), []);
  test.output(Buffer.from('own output\n'), 1);
  assert.equal(test.current()[0]?.output, 'own output\n');
}
it('ignores another process on a connection with a registered command',
  ignoresAnotherProcessOnSameConnection);

function ignoresInvalidIdentity(field: typeof identityFields[number])
{
  const test = fixture();
  let extra: StartOverrides;
  let processId: string | number = processName;
  if (field === processField) {
    processId = invalidIdentity;
    extra = { processId };
  } else {
    const metadata = { threadId: 'thread', toolCallId: 'command', [field]: invalidIdentity };
    extra = { metadata };
  }
  test.start(processName, extra);
  test.output(Buffer.from('invalid identity'), 1, test.owner, processId);
  assert.deepEqual(test.current(), []);
  test.start();
  test.output(Buffer.from('valid output\n'), 1);
  assert.equal(test.current()[0]?.output, 'valid output\n');
}
it.each(identityFields)(
  'does not register a command with invalid %s', ignoresInvalidIdentity);

function boundsDecodedOutput()
{
  const test = fixture();
  test.start();
  const character = Buffer.from('😀');
  test.output(character.subarray(0, 2), 1);
  const remaining = Buffer.concat([character.subarray(2), Buffer.from('\n')]);
  test.output(remaining, 2);
  assert.equal(test.current()[0]?.output, '😀\n');
  test.output(Buffer.from(`${'x'.repeat(20_000)}\n`), 3);
  assert.equal(test.current()[0]?.output, '😀\n[Long line hidden]\n');
  for (let index = 0; index < 20; index++) {
    test.start(`process-${index}`);
  }
  test.output(Buffer.from('new'), 1, test.owner, 'process-19');
  assert.equal(test.current().length, 12);
}
it('decodes split Unicode and keeps only bounded output and commands', boundsDecodedOutput);

function checksUnsafeFinalExecutorBytes(kind: string, bytes: Buffer, expected: string)
{
  const environment = { SESSION_SECRET: 'dummy-eof-secret' };
  const test = fixture(environment);
  test.start();
  const beginning = bytes.subarray(0, 2);
  const ending = bytes.subarray(2);
  test.output(beginning, 1);
  test.output(ending, 2);
  assert.equal(test.current()[0]?.output, '');
  const params = { processId: 'process', seq: 3 };
  const message = { method: 'process/closed', params };
  const line = JSON.stringify(message);
  test.observer.response(test.owner, line);
  assert.equal(test.current()[0]?.output, expected, kind);
  test.observer.response(test.owner, line);
  assert.equal(test.current()[0]?.output, expected, 'A repeated closure must not append again');
}
const unsafeFinalBytes = [
  ['secret', Buffer.from('dummy-eof-secret'), '[hidden]'],
  ['oversized secret line', Buffer.from('x'.repeat(5000) + 'dummy-eof-secret'), '[Long line hidden]'],
  ['truncated UTF-8', Buffer.from([0xf0, 0x9f]), '[Binary output hidden]'],
] as const;
it.each(unsafeFinalBytes)('checks %s at executor EOF and consumes closure once',
  checksUnsafeFinalExecutorBytes);
