/** @file Identify the services that can still change the event log during a pilot backup or restore. */

import { writeFile } from 'node:fs/promises';

/** Stop all permission setters and remember how many replicas the operator was running. */
export const permissionSetter = 'admin-api';

/** Require the models process to save its last usage report before the event snapshot. */
export const gatewayWriter = {
  deployment: 'server',
  container: 'models',
  receipt: 'opencrane.gateway.usage-saved.v1',
} as const;

/** Stop the public writer first so restore can later reopen just its read-only listener. */
export const eventWriters = [gatewayWriter.deployment, permissionSetter, 'worker-dispatcher'] as const;

/** Write a fixed acknowledgement only when the requested stop and all cleanup succeeded. */
export async function recordGatewayExit(
  path: string, requested: boolean, exitCode: NodeJS.Process['exitCode'],
): Promise<void>
{
  if (!requested || (exitCode !== undefined && exitCode !== 0))
    return;
  // Only open the kubelet's existing mount. A missing file must make the launcher's exit fail.
  await writeFile(path, gatewayWriter.receipt, { flag: 'r+', flush: true });
}
