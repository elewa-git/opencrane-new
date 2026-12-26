/** @file Verify the supervisor in the computer selected by the deployment owner. */
import type { ProtectionFailure } from '@opencrane/isolation/protection/failure';
import { ProtectionRole } from '@opencrane/isolation/protection/roles';

import { proveComputerService } from './bridge-proof.ts';

/** Confirm that the supervisor is still the first process in the installed container. */
export function proveComputerSupervisor(
  containerId: string,
  installationId: string,
): Promise<true | ProtectionFailure>
{
  return proveComputerService(containerId, installationId, ProtectionRole.Supervisor);
}
