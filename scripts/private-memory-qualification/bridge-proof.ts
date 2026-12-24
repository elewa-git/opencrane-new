/** @file Check the bridge and proxy against the running, owner-selected computer. */
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { ProtectionFailure } from '@opencrane/isolation/protection/failure';

import { runInContainer } from '../../apps/server/src/qualification/container-process.ts';
import { ProcessRefusal, processReply, servicePid } from './process-reply.ts';

/** Keep the measured identity without retaining environment variables or mount details. */
type ContainerIdentity = {
  /** Docker container selected by the administrator. */
  Id: string;
  /** Exact image running when the challenge was issued. */
  Image: string;
  /** Detect a restart even if Docker kept the same container ID. */
  State: {
    /** Only a running container can answer the challenge. */
    Running: boolean;
    /** Distinguish restarts of a process that reused an ID. */
    StartedAt: string;
    /** Process ID as seen by Docker on the host. */
    Pid: number;
  };
};

const maximumInspectionBytes = 65_536;
const inspectionTimeoutMs = 10_000;

// Keep an ambiguous inspection distinct from a single container whose identity changed.
const inspection = z.tuple([z.record(z.string(), z.json())]);
const imageName = z.string();
const mountPath = z.string();
const processId = z.int();
const installedContainer = z.object({
  Id: z.string(),
  Image: imageName.regex(/^sha256:[a-f0-9]{64}$/u),
  State: z.object({
    Running: z.literal(true),
    StartedAt: z.string(),
    Pid: processId.positive(),
  }),
  HostConfig: z.object({ ReadonlyRootfs: z.literal(true) }),
  Mounts: z.array(z.object({ Destination: mountPath.refine(isDataMount) })),
});

/** Allow data directories while keeping the computer's executable files inside the image. */
function isDataMount(destination: string): boolean
{
  const computerHomes = new Set([
    '/home/agent', '/home/codex', '/home/desktop', '/home/private', '/home/tool',
  ]);
  if (computerHomes.has(destination) || destination === '/tmp') {
    return true;
  }
  return destination === '/run' || destination.startsWith('/run/') ||
    destination === '/var' || destination.startsWith('/var/');
}

/** Require a running, read-only installation before trusting a process challenge. */
function containerIdentity(containerId: string): ContainerIdentity
{
  const args = ['--host', 'unix:///var/run/docker.sock', 'inspect', '--type', 'container',
    containerId];
  const options = {
    timeout: inspectionTimeoutMs, maxBuffer: maximumInspectionBytes, stdio: 'pipe' as const,
  };
  const output = execFileSync('/usr/bin/docker', args, options);
  const reply = inspection.safeParse(JSON.parse(output.toString('utf8')));
  if (!reply.success)
    throw new Error(ProcessRefusal.Unreadable);

  const checked = installedContainer.safeParse(reply.data[0]);
  if (!checked.success || checked.data.Id !== containerId)
    throw new Error(ProcessRefusal.Changed);

  const { Id, Image, State } = checked.data;
  return { Id, Image, State };
}

/** Detect replacement between issuing a challenge and reading the answer. */
function sameContainer(first: ContainerIdentity, second: ContainerIdentity): boolean
{
  return first.Id === second.Id && first.Image === second.Image &&
    first.State.StartedAt === second.State.StartedAt &&
    first.State.Pid === second.State.Pid;
}

/** Bind the process challenge to this container and its current start time. */
function computerInstallation(identity: ContainerIdentity): string
{
  const fields = [identity.Id, identity.Image, identity.State.StartedAt, identity.State.Pid];
  const hash = createHash('sha256');
  hash.update(JSON.stringify(fields));
  return `sha256:${hash.digest('hex')}`;
}

/** Require the same installed container before and after checking the service process. */
export async function proveComputerService(containerId: string,
  installationId: string, role: 'bridge' | 'proxy', expectedImage?: string):
  Promise<true | ProtectionFailure>
{
  if (!/^[a-f0-9]{64}$/u.test(containerId) ||
      !/^sha256:[a-f0-9]{64}$/u.test(installationId)) {
    return ProcessRefusal.Unreadable;
  }
  try {
    const before = containerIdentity(containerId);
    if (role === 'proxy' && before.Image !== expectedImage) {
      return ProcessRefusal.Changed;
    }
    const request = { containerId, installationId,
      computerInstallationId: computerInstallation(before), challengeId: randomUUID() };
    const inspector = `/scripts/private-memory-qualification/${role}-check.ts`;
    const args = ['/usr/bin/prlimit', '--core=0:0', '--', '/usr/local/bin/node',
      '--experimental-strip-types', inspector];
    const reply = processReply(request, servicePid);
    const input = JSON.stringify(request);
    const response = await runInContainer(containerId, args, input, reply);
    const after = containerIdentity(containerId);
    if (!sameContainer(before, after)) {
      return ProcessRefusal.Changed;
    }
    return response;
  } catch (error) {
    if (error instanceof Error && error.message === ProcessRefusal.Changed) {
      return ProcessRefusal.Changed;
    }
    return ProcessRefusal.Unreadable;
  }
}

/** Verify the bridge before the collector records its result. */
export async function proveComputerBridge(containerId: string,
  installationId: string): Promise<true | ProtectionFailure>
{
  return proveComputerService(containerId, installationId, 'bridge');
}

export { containerIdentity, sameContainer, computerInstallation, type ContainerIdentity };
