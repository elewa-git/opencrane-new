/** @file Check the restarted package before the operator receives a readiness report. */
import { randomUUID } from 'node:crypto';
import { PackageMode } from '../package/model-settings.types.ts';
import { createLogger } from '@opencrane/observability';
import { checkComputerPullCoverage, computerPullNodes,
  type NodeIdentity } from './computer-image-pull.ts';
import { PackageWarmUpRefused, type PackageWarmUpStep } from './package-error.ts';
import { installedValues, ownedKubectl } from './packaged.ts';
import type { PackageOwner } from './packaged.types.ts';
import { runPilotBackup } from './pilot-update-backup.ts';

const logger = createLogger('package-warm-up');
const signInRequest = `const response = await fetch('http://127.0.0.1:8080/auth/login', {
  redirect: 'manual', signal: AbortSignal.timeout(15000)
});
if (response.status !== 302) {
  throw new Error('Sign-in provider discovery failed');
}`;

/** Prove the package can catch up, take a backup and serve sign-in before reporting readiness. */
export async function warmUpPackage(owner: PackageOwner, planned: NodeIdentity[]) {
  let step: PackageWarmUpStep = 'catch-up';
  try {
    const values = await installedValues(owner);
    const mode = values.models?.mode === PackageMode.Provider ? PackageMode.Provider : PackageMode.Stub;
    await ownedKubectl(owner, ['-n', owner.namespace, 'exec', 'deployment/server', '-c', 'server',
      '--', 'node', '--experimental-strip-types',
      'infra/package/scheduled-backup-checkpoints.ts', mode], 140_000);
    step = 'backup';
    const name = `package-warm-up-${randomUUID()}`;
    await runPilotBackup(owner, name);
    // Load sign-in discovery after the backup restarts the server.
    step = 'sign-in';
    await ownedKubectl(owner, ['-n', owner.namespace, 'exec', 'deployment/server', '-c', 'server',
      '--', 'node', '--input-type=module', '-e', signInRequest], 20_000);
    step = 'computer image';
    const output = await ownedKubectl(owner, ['get', 'nodes', '-o', 'json']);
    const current = computerPullNodes(output);
    checkComputerPullCoverage(planned, current);
  } catch (cause) {
    const failure = { err: cause, step };
    logger.error(failure, 'Package warm-up failed');
    throw new PackageWarmUpRefused(step, cause);
  }
}
