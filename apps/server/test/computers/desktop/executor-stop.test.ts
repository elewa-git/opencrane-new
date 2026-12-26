/** @file Exercise the Computer stop command with a local kubectl substitute. */
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { it, vi } from 'vitest';

import type { StopReply } from '@opencrane/computers-viewing/control-options';

import { executorStop } from '../../../src/computers/desktop/stop-executor.ts';

// Exercise both the transport failures and the untrusted replies sent to the receipt check.
const stopExample = {
  ReplyPrefix: 'reply:',
  Success: 'success',
  Failure: 'failed',
  Malformed: 'malformed',
  Unexpected: 'unexpected',
  Overflow: 'overflow',
  Large: 'large',
  Timeout: 'timeout',
} as const;

const replies = new Map<string, StopReply>([
  ['-1e400', Number.NEGATIVE_INFINITY],
  ['true', true],
  ['42', 42],
  ['"stopped"', 'stopped'],
  ['null', null],
  ['[]', []],
]);

/** Simulate kubectl replies without starting a Computer or exposing process diagnostics. */
function fakeCommand(mode: string)
{
  return `#!/usr/bin/env node
const mode = ${JSON.stringify(mode)};
const stopExample = ${JSON.stringify(stopExample)};
let input = '';
process.stdin.on('data', collect);
process.stdin.on('end', finish);
function collect(chunk)
{
  input += chunk;
}
function keepOpen()
{
  // Wait for the caller to enforce its deadline.
}
function finish()
{
  process.stderr.write('protected-process');
  if (mode.startsWith(stopExample.ReplyPrefix)) {
    process.stdout.write(mode.slice(stopExample.ReplyPrefix.length));
    return;
  }
  if (mode === stopExample.Timeout) {
    setInterval(keepOpen, 1000);
    return;
  }
  if (mode === stopExample.Large) {
    const overLimit = 'x'.repeat(16385);
    process.stdout.write(JSON.stringify(overLimit));
    return;
  }
  if (mode === stopExample.Failure)
    process.exit(1);
  if (mode === stopExample.Overflow) {
    process.stdout.write('1e400');
    return;
  }
  if (mode === stopExample.Malformed) {
    process.stdout.write('{');
    return;
  }
  if (mode === stopExample.Unexpected) {
    const fields = { ['__proto__']: 'unexpected' };
    process.stdout.write(JSON.stringify(fields));
    return;
  }
  const request = JSON.parse(input);
  process.stdout.write(JSON.stringify({ request, args: process.argv.slice(2) }));
}
`;
}

/** Verify the exact argument list, reply or public failure for this example. */
async function boundedTransport(mode: string)
{
  const directory = await mkdtemp(join(tmpdir(), 'executor-stop-'));
  const script = fakeCommand(mode);
  await writeFile(join(directory, 'kubectl'), script, { mode: 0o700 });
  vi.stubEnv('PATH', `${directory}:${process.env['PATH']}`);
  const input = { computerId: 'computer', podUid: 'pod', generation: 1,
    takeoverId: 'takeover', affectedTurnIds: ['protected-turn'] };
  try {
    const stop = executorStop('/fixture/config', 'test');
    if (mode.startsWith(stopExample.ReplyPrefix)) {
      const raw = mode.slice(stopExample.ReplyPrefix.length);
      const expectedReply = replies.get(raw);
      assert.deepEqual(await stop(input), expectedReply);
      return;
    }
    if (mode === stopExample.Overflow) {
      // Leave malformed receipts to the writer after checking the connection and time limit.
      assert.equal(await stop(input), Number.POSITIVE_INFINITY);
      return;
    }
    if (mode === stopExample.Unexpected) {
      // The receipt validator needs the original keys to reject extra fields.
      const fields = { ['__proto__']: 'unexpected' };
      assert.deepEqual(await stop(input), fields);
      return;
    }
    if (mode !== stopExample.Success) {
      await assert.rejects(stop(input), /^Error: Stop unavailable$/u);
      return;
    }
    const expected = { request: input,
      args: ['--kubeconfig', '/fixture/config', '--namespace', 'test',
        'exec', '-i', 'computer', '-c', 'computer', '--',
        '/usr/bin/env', '-u', 'NODE_OPTIONS', '/usr/local/bin/node', '--disable-sigusr1',
        '--experimental-strip-types', '/app/src/stop-executor.ts'] };
    assert.deepEqual(await stop(input), expected);
  } finally {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  }
}

/** Ask the fake command to emit the supplied raw JSON reply. */
function replyMode(value: string)
{
  return `${stopExample.ReplyPrefix}${value}`;
}

const replyExamples = Array.from(replies.keys(), replyMode);
const examples = [
  ...replyExamples,
  stopExample.Success,
  stopExample.Failure,
  stopExample.Malformed,
  stopExample.Unexpected,
  stopExample.Overflow,
  stopExample.Large,
  stopExample.Timeout,
];
it.each(examples)(
  'bounds the authenticated root stop transport and hides process errors: %s', boundedTransport);
