import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it, vi } from 'vitest';
import { uploadComputer } from '../../../../tests/fixtures/computer/src/upload-computer.ts';

const execute = promisify(execFile);
const identityPath = '/run/executor/supervisor/supervisor-identity';
const fixtureOptions = { installedSource: true };
const restartReadinessOptions = { timeout: 10_000 };

async function restartsWithKeptRuntimeFiles(): Promise<void> {
  const computer = await uploadComputer(true, '', fixtureOptions);
  try {
    const previousIdentity = await computer.read(identityPath);
    const argumentsList = ['restart', '--time', '1', computer.containerId];
    await execute('docker', argumentsList);
    const portArguments = ['port', computer.containerId, '8081/tcp'];
    const portBinding = await execute('docker', portArguments);
    const address = portBinding.stdout.trim();
    const restartedUrl = `http://${address}/health`;

    async function restartedComputerIsReady(): Promise<void> {
      const inspectionArguments = ['inspect', '--format', '{{.State.Running}}',
        computer.containerId];
      const inspection = await execute('docker', inspectionArguments);
      if (inspection.stdout.trim() !== 'true') {
        const logArguments = ['logs', computer.containerId];
        const logs = await execute('docker', logArguments);
        throw new Error(`Computer stopped after restart: ${logs.stderr}`);
      }
      const response = await fetch(restartedUrl);
      expect(response.ok).toBe(true);
    }

    await vi.waitFor(restartedComputerIsReady, restartReadinessOptions);
    const currentIdentity = await computer.read(identityPath);
    expect(currentIdentity).toMatch(/^1 [1-9][0-9]*$/u);
    expect(currentIdentity).not.toBe(previousIdentity);
    const permissions = await computer.exec('stat', '-c', '%u %a', identityPath);
    expect(permissions).toBe('0 600');
  } finally {
    await computer.close();
  }
}

async function refusesConcurrentSupervisor(): Promise<void> {
  const computer = await uploadComputer(true, '', fixtureOptions);
  try {
    const originalIdentity = await computer.read(identityPath);
    const argumentsList = ['exec', computer.containerId, 'node', '--disable-sigusr1',
      '--experimental-strip-types', '/app/src/entrypoint.ts'];

    await expect(execute('docker', argumentsList)).rejects.toThrow(
      'Supervisor launch identity unavailable');

    const remainingIdentity = await computer.read(identityPath);
    expect(remainingIdentity).toBe(originalIdentity);
    const response = await fetch(`${computer.url}/health`);
    expect(response.ok).toBe(true);
  } finally {
    await computer.close();
  }
}

it('starts after a container restart keeps the previous supervisor record',
  restartsWithKeptRuntimeFiles, 60_000);
it('refuses a concurrent second supervisor without changing the live identity',
  refusesConcurrentSupervisor, 60_000);
