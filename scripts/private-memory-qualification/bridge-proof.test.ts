import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { runInContainer } from '../../apps/server/src/qualification/container-process.ts';
import { containerIdentity, proveComputerBridge } from './bridge-proof.ts';

vi.mock('node:child_process', { spy: true });
vi.mock('../../apps/server/src/qualification/container-process.ts', { spy: true });

const containerId = 'a'.repeat(64);
const otherContainerId = 'b'.repeat(64);
const installationId = `sha256:${'c'.repeat(64)}`;
const imageDigest = `sha256:${'d'.repeat(64)}`;
const startedAt = '2026-11-08T00:00:00Z';
let observedContainerId = containerId;
let observedStart = startedAt;
let observedImage = imageDigest;
let reply: Record<string, string | number | boolean>;
let mounts: { Destination: string }[];

function inspectContainer(_file: string, args?: readonly string[]): string {
  expect(args).toContain(containerId);
  const observation = [{ Id: observedContainerId, Image: observedImage,
    State: { Running: true, StartedAt: observedStart, Pid: 4321 },
    HostConfig: { ReadonlyRootfs: true }, Mounts: mounts }];
  return JSON.stringify(observation);
}

function answerProbe<Reply>(
  _container: string, _args: string[], input: string, validator: z.ZodType<Reply>,
): Promise<Reply>
{
  const fields = z.record(z.string(), z.string());
  const request = fields.parse(JSON.parse(input));
  if (reply['result'] === 'swap_not_disabled') {
    const payload = { ...request, ...reply };
    return Promise.resolve(validator.parse(payload));
  }
  const payload = { ...request, result: true, pid: 42, startTime: '100', ...reply };
  return Promise.resolve(validator.parse(payload));
}

function reset(): void {
  observedContainerId = containerId;
  observedStart = startedAt;
  observedImage = imageDigest;
  reply = {};
  mounts = [];
  vi.mocked(execFileSync).mockImplementation(inspectContainer);
  vi.mocked(runInContainer).mockImplementation(answerProbe);
}
beforeEach(reset);

async function acceptsOnlyTheBoundContainer(): Promise<void> {
  expect(await proveComputerBridge(containerId, installationId)).toBe(true);
  expect(vi.mocked(runInContainer).mock.calls[0]?.[0]).toBe(containerId);
  const argumentsList = vi.mocked(runInContainer).mock.calls[0]?.[1];
  expect(argumentsList).toContain('/scripts/private-memory-qualification/bridge-check.ts');
}
it('checks the bridge in the measured computer container', acceptsOnlyTheBoundContainer);

async function acceptsComputerDataMounts(): Promise<void> {
  function destination(path: string): { Destination: string } {
    return { Destination: path };
  }
  mounts = ['/home/agent', '/home/codex', '/home/desktop', '/home/private',
    '/home/tool', '/tmp', '/run/executor', '/run/codex'].map(destination);
  expect(await proveComputerBridge(containerId, installationId)).toBe(true);
}
it('accepts the computer template data mounts', acceptsComputerDataMounts);

async function refusesExecutableMount(): Promise<void> {
  mounts = [{ Destination: '/app/src' }];
  expect(await proveComputerBridge(containerId, installationId))
    .toBe('private_process_identity_changed');
  expect(runInContainer).not.toHaveBeenCalled();
}
it('refuses an executable mount', refusesExecutableMount);

async function refusesForeignResponse(): Promise<void> {
  reply = { containerId: otherContainerId };
  expect(await proveComputerBridge(containerId, installationId))
    .toBe('private_process_identity_changed');
}
it('refuses a response from another container', refusesForeignResponse);

async function refusesForeignContainer(): Promise<void> {
  observedContainerId = otherContainerId;
  expect(await proveComputerBridge(containerId, installationId))
    .toBe('private_process_identity_changed');
  expect(runInContainer).not.toHaveBeenCalled();
}
it('refuses a substituted container before the probe starts', refusesForeignContainer);

async function refusesReplacementAfterProbe(): Promise<void> {
  let reads = 0;
  vi.mocked(execFileSync).mockImplementation(function changedAfterProbe(file, args) {
    reads += 1;
    if (reads === 2) observedStart = '2026-11-08T00:01:00Z';
    return inspectContainer(file, args);
  });
  expect(await proveComputerBridge(containerId, installationId))
    .toBe('private_process_identity_changed');
}
it('refuses a container changed between discovery and the final measurement',
  refusesReplacementAfterProbe);

async function refusesUntrustedResult(): Promise<void> {
  reply = { result: 'PASS', complete: true };
  expect(await proveComputerBridge(containerId, installationId))
    .toBe('private_process_unreadable');
}
it('does not let a caller fill the bridge group with a PASS receipt', refusesUntrustedResult);

async function refusesMalformedProcessProof(): Promise<void> {
  reply = { startTime: '0' };
  expect(await proveComputerBridge(containerId, installationId))
    .toBe('private_process_unreadable');
}
it('requires a live bridge PID and start time in the narrow response',
  refusesMalformedProcessProof);

async function refusesUnprovedBridge(): Promise<void> {
  reply = { result: 'swap_not_disabled' };
  expect(await proveComputerBridge(containerId, installationId))
    .toBe('swap_not_disabled');
}
it('keeps the fixed failure category without process details', refusesUnprovedBridge);

async function refusesSupervisorAsBridge()
{
  reply = { pid: 1 };
  const result = await proveComputerBridge(containerId, installationId);
  assert.equal(result, 'private_process_unreadable');
}

it('refuses the supervisor process as proof of a live bridge', refusesSupervisorAsBridge);

function inspectionFailure(replyText: string, message: string)
{
  function replyFromDocker()
  {
    return replyText;
  }

  function inspect()
  {
    return containerIdentity(containerId);
  }

  const docker = vi.mocked(execFileSync);
  docker.mockImplementation(replyFromDocker);
  assert.throws(inspect, { message });
}

function ambiguousInspection(text: string)
{
  inspectionFailure(text, 'private_process_unreadable');
}

it.each(['{}', '[]', '[null]', '[{}, {}]'])(
  'distinguishes an unreadable Docker response %s from a changed installation',
  ambiguousInspection,
);

function invalidProcess(processId: number)
{
  const observations = [{
    Id: containerId, Image: imageDigest,
    State: { Running: true, StartedAt: startedAt, Pid: processId },
    HostConfig: { ReadonlyRootfs: true },
    Mounts: [],
  }];
  inspectionFailure(JSON.stringify(observations), 'private_process_identity_changed');
}

it.each([0, -1, 10.5, Number.MAX_SAFE_INTEGER + 1])(
  'refuses an invalid process ID %s before making a challenge',
  invalidProcess,
);

async function refusesSimilarPath(destination: string)
{
  mounts = [{ Destination: destination }];
  const result = await proveComputerBridge(containerId, installationId);
  assert.equal(result, 'private_process_identity_changed');
  const launcher = vi.mocked(runInContainer);
  assert.equal(launcher.mock.calls.length, 0);
}

it.each(['/runner', '/variable', '/home/agent/program', '/tmp/command'])(
  'refuses a mount at %s before launching a check',
  refusesSimilarPath,
);
