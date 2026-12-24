/** @file Verify the root process of the selected computer around one challenge. */
import { randomUUID } from 'node:crypto';
import { computerInstallation, containerIdentity, sameContainer } from './bridge-proof.ts';
import { runInContainer } from '../../apps/server/src/qualification/container-process.ts';
import type { ProtectionFailure } from '@opencrane/isolation/protection/failure';
import { ProcessRefusal, processReply, supervisorPid } from './process-reply.ts';

/** Confirm that the supervisor is still the first process in the installed container. */
export async function proveComputerSupervisor(containerId: string,
  installationId: string): Promise<true | ProtectionFailure> {
  if (!/^[a-f0-9]{64}$/u.test(containerId) ||
      !/^sha256:[a-f0-9]{64}$/u.test(installationId)) {
    return ProcessRefusal.Unreadable;
  }
  try {
    const before = containerIdentity(containerId);
    const request = { containerId, installationId,
      computerInstallationId: computerInstallation(before), challengeId: randomUUID() };
    const args = ['/usr/bin/prlimit', '--core=0:0', '--', '/usr/local/bin/node',
      '--experimental-strip-types',
      '/scripts/private-memory-qualification/supervisor-check.ts'];
    const reply = processReply(request, supervisorPid);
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
