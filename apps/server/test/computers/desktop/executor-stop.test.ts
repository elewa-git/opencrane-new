import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { it, vi } from 'vitest';

import type { StopReply } from '@opencrane/computers-viewing/control-options';

import { executorStop } from '../../../src/computers/desktop/stop-executor.ts';

const replies = new Map<string, StopReply>([
  ['-1e400', Number.NEGATIVE_INFINITY],
  ['true', true],
  ['42', 42],
  ['"stopped"', 'stopped'],
  ['null', null],
  ['[]', []],
]);

async function boundedTransport(mode: string)
{
  const directory = await mkdtemp(join(tmpdir(), 'executor-stop-'));
  const script = `#!/usr/bin/env node
const mode = ${JSON.stringify(mode)};
let input = '';
process.stdin.on('data', collect);
process.stdin.on('end', finish);
function collect(chunk) { input += chunk; }
function finish() {
  process.stderr.write('protected-process');
  if (mode.startsWith('reply:')) {
    process.stdout.write(mode.slice('reply:'.length));
    return;
  }
  if (mode === 'timeout') { setInterval(() => {}, 1000); return; }
  if (mode === 'large') { process.stdout.write(JSON.stringify('x'.repeat(16385))); return; }
  if (mode === 'failed') { process.exit(1); }
  if (mode === 'overflow') { process.stdout.write('1e400'); return; }
  if (mode === 'malformed') { process.stdout.write('{'); return; }
  if (mode === 'unexpected') {
    const fields = { ['__proto__']: 'unexpected' };
    process.stdout.write(JSON.stringify(fields));
    return;
  }
  const request = JSON.parse(input);
  process.stdout.write(JSON.stringify({ request, args: process.argv.slice(2) }));
}
`;
  await writeFile(join(directory, 'kubectl'), script, { mode: 0o700 });
  vi.stubEnv('PATH', `${directory}:${process.env['PATH']}`);
  const input = { computerId: 'computer', podUid: 'pod', generation: 1,
    takeoverId: 'takeover', affectedTurnIds: ['protected-turn'] };
  try {
    const stop = executorStop('/fixture/config', 'test');
    if (mode.startsWith('reply:')) {
      const expectedReply = replies.get(mode.slice('reply:'.length));
      assert.deepEqual(await stop(input), expectedReply);
      return;
    }
    if (mode === 'overflow') {
      // Leave malformed receipts to the writer after checking the connection and time limit.
      assert.equal(await stop(input), Number.POSITIVE_INFINITY);
      return;
    }
    if (mode === 'unexpected') {
      // The receipt validator needs the original keys to reject extra fields.
      const fields = { ['__proto__']: 'unexpected' };
      assert.deepEqual(await stop(input), fields);
      return;
    }
    if (mode !== 'success') {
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
function replyMode(value: string)
{
  return `reply:${value}`;
}

const examples = Array.from(replies.keys(), replyMode);
it.each([...examples, 'success', 'failed', 'malformed', 'unexpected', 'overflow', 'large', 'timeout'])(
  'bounds the authenticated root stop transport and hides process errors: %s', boundedTransport);
