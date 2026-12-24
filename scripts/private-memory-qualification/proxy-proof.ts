/** @file Verify the proxy in the computer selected by the deployment owner. */
import type { ProtectionFailure } from '@opencrane/isolation/protection/failure';
import { ProtectionRole } from '@opencrane/isolation/protection/roles';

import { proveComputerService } from './bridge-proof.ts';

/** Require the proxy to run in the expected image while it holds the private call. */
export function proveComputerProxy(
  containerId: string,
  installationId: string,
  expectedImage: string,
): Promise<true | ProtectionFailure>
{
  return proveComputerService(containerId, installationId, ProtectionRole.Proxy, expectedImage);
}
