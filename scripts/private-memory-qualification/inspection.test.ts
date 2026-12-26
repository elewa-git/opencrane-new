/** @file Check the commands that read Docker identity for private Memory admission. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

import { afterEach, it, vi } from 'vitest';
import { z } from 'zod';

import { deploymentReader } from '../../apps/server/src/qualification/reader.ts';

vi.mock('node:child_process', { spy: true });

const inspect = vi.mocked(execFileSync);
const host = ['--host', 'unix:///var/run/docker.sock'];
const limits = {
  encoding: 'utf8',
  input: '',
  timeout: 120_000,
  killSignal: 'SIGKILL',
  maxBuffer: 65_536,
  stdio: 'pipe',
};
const containerId = 'a'.repeat(64);
const imageId = `sha256:${'b'.repeat(64)}`;

function clearInspection()
{
  inspect.mockReset();
}

afterEach(clearInspection);

function readsOnlyDeploymentIdentity()
{
  inspect.mockReturnValueOnce('[{"Id":"server","extra":true}]');
  inspect.mockReturnValueOnce('[{"Id":"image"}]');
  inspect.mockReturnValueOnce('"host"');
  const fields = { Id: z.string() };
  const identity = z.object(fields);
  const records = z.tuple([identity]);
  const container = deploymentReader.container(containerId, records);
  const image = deploymentReader.image(imageId, records);
  const engine = deploymentReader.host(z.string());

  assert.deepEqual(container, [{ Id: 'server' }]);
  assert.deepEqual(image, [{ Id: 'image' }]);
  assert.equal(engine, 'host');
  const expected = [
    ['/usr/bin/docker', [...host, 'inspect', '--type', 'container', containerId], limits],
    ['/usr/bin/docker', [...host, 'image', 'inspect', imageId], limits],
    ['/usr/bin/docker', [...host, 'info', '--format', '{{json .ID}}'], limits],
  ];
  assert.deepEqual(inspect.mock.calls, expected);
}

it('runs only the three bounded local inspections and returns validated fields',
  readsOnlyDeploymentIdentity);

function readHost()
{
  return deploymentReader.host(z.string());
}

function refusesUnreadableHost()
{
  inspect.mockReturnValueOnce('[');
  inspect.mockReturnValueOnce('{"Id":"host"}');
  assert.throws(readHost, SyntaxError);
  assert.throws(readHost, z.ZodError);
  assert.equal(inspect.mock.calls.length, 2);
}

it('refuses malformed and wrongly shaped identity replies without retrying', refusesUnreadableHost);
