import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

import { defaultImage } from '../../../../tests/fixtures/computer/src/computer-container.ts';
import { record } from '../../src/codex/http.ts';

async function provesNativeRecallCalls() {
  const execute = promisify(execFile);
  const image = process.env['COMPUTER_TEST_IMAGE'] ?? defaultImage;
  const source = resolve('.');
  const argumentsList = ['run', '--rm', '--network=none', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--entrypoint=nice',
    '--tmpfs', '/tmp:rw,nosuid,nodev', '-v', `${source}:/repo:ro`,
    image, '-n', '10', 'node', '--experimental-strip-types',
    '/repo/apps/computer/test/qualification/memory/private-recall-call-native.mjs'];
  let stdout: string;
  try {
    const result = await execute('docker', argumentsList, { timeout: 110_000 });
    stdout = result.stdout;
  } catch {
    // Keep child output out of test errors even when a protocol assertion fails.
    throw new Error('Native recall fixture failed');
  }
  const observed = record(JSON.parse(stdout));
  expect(observed).toEqual({
    version: 'codex-cli 0.159.2',
    preparation: 'test-only',
    protocol: 'PASS',
    cases: [
      { name: 'no-grant', forwarded: 0, consumed: 0 },
      { name: 'matching', forwarded: 1, consumed: 1 },
      { name: 'foreign-caller', forwarded: 0, consumed: 0 },
      { name: 'foreign-thread', forwarded: 0, consumed: 0 },
      { name: 'ended', forwarded: 0, consumed: 0 },
      { name: 'expired', forwarded: 0, consumed: 0 },
      { name: 'cancelled', forwarded: 1, consumed: 0 },
      { name: 'lost', forwarded: 1, consumed: 0 },
      { name: 'survivor', forwarded: 1, consumed: 1 },
    ],
  });
}
it('proves native recall delivery and refusals without external services',
  provesNativeRecallCalls, 120_000);
