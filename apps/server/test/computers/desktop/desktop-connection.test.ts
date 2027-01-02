import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { DesktopTiming } from '@opencrane/computers-viewing/options';

import { desktopConnection } from '../../../src/computers/desktop/desktop.ts';

const computer = { computerId: 'computer', generation: 2, podUid: 'current' };
const metadata = { name: 'computer', uid: 'current', labels: { app: 'computer' } };
const open = desktopConnection('fixture', 'test');
let directory: string;

// Keep the real child process boundary. The fixture never contacts a cluster.
const fixture = `#!/usr/bin/env node
const args = process.argv.slice(2);
const target = args.slice(0, 4).join(' ');
if (target !== '--kubeconfig fixture --namespace test') process.exit(1);
if (args[4] === 'get') {
  process.stdout.write(process.env.PODS);
} else if (args[4] === 'exec' && args[6] === 'computer') {
  process.stdin.pipe(process.stdout);
} else {
  process.exit(1);
}
`;

async function installFixture()
{
  directory = await mkdtemp(join(tmpdir(), 'desktop-connection-'));
  await writeFile(join(directory, 'kubectl'), fixture, { mode: 0o700 });
  vi.stubEnv('PATH', `${directory}:${process.env['PATH']}`);
}

async function removeFixture()
{
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
}

beforeEach(installFixture);
afterEach(removeFixture);

async function refusesMissingIdentity()
{
  const unbound = { computerId: 'computer', generation: 2 };
  await assert.rejects(open(unbound), /^Error: Unbound desktop$/u);
}

it('refuses to open a desktop without a saved Pod identity', refusesMissingIdentity);

const unavailable = [
  { ...metadata, uid: 'replaced' },
  { ...metadata, name: 'another-computer' },
  { ...metadata, labels: { app: 'another-service' } },
  { ...metadata, deletionTimestamp: '2026-01-01T00:00:00Z' },
];

async function refusesChangedPod(pod: (typeof unavailable)[number])
{
  const response = { items: [{ metadata: pod }] };
  vi.stubEnv('PODS', JSON.stringify(response));
  const observe = vi.fn<DesktopTiming>();
  const timing = expect(observe);

  await assert.rejects(open(computer, observe), /^Error: Desktop generation changed$/u);
  timing.toHaveBeenNthCalledWith(1, 'pod_lookup', 'started', 0);
  timing.toHaveBeenNthCalledWith(2, 'pod_lookup', 'error', expect.any(Number));
}

it.each(unavailable)('refuses a Pod that no longer matches the saved computer %j', refusesChangedPod);

const frame = z.tuple([z.instanceof(Buffer)]);

async function readFrame(stream: Duplex)
{
  return frame.parse(await once(stream, 'data'));
}

async function opensMatchingPod()
{
  const response = { items: [{ metadata }] };
  vi.stubEnv('PODS', JSON.stringify(response));
  const observe = vi.fn<DesktopTiming>();
  const timing = expect(observe);
  const stream = await open(computer, observe);
  try {
    timing.toHaveBeenNthCalledWith(1, 'pod_lookup', 'started', 0);
    timing.toHaveBeenNthCalledWith(2, 'pod_lookup', 'ok', expect.any(Number));
    const data = readFrame(stream);
    const message = Buffer.from('frame');
    stream.write(message);
    assert.deepEqual(await data, [message]);
  } finally {
    stream.destroy();
  }
}

it('opens a stream only for the current Pod and reports a successful lookup', opensMatchingPod);
