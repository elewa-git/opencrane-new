/** @file Let the collector verify each Computer process over its own local socket. */
import { once } from 'node:events';
import { createServer } from 'node:net';

import { prepareServiceProtection } from '@opencrane/isolation-protection/service';
import { ProtectionRole, type ServiceRole } from '@opencrane/isolation-protection/roles';

/** Bind the local socket only after native proof succeeds. Reject startup if the bind fails. */
async function startProtection(role: ServiceRole, ready?: () => boolean): Promise<void>
{
  const service = prepareServiceProtection(role, ready);
  if (!service)
    return;

  const server = createServer(service.accept);
  server.listen(service.address);
  await once(server, 'listening');
}

/** Make the supervisor measurable before it creates a private session. */
export function startSupervisorProtection(): Promise<void>
{
  return startProtection(ProtectionRole.Supervisor);
}

/** Make the bridge measurable before it connects to the gateway. */
export function startBridgeProtection(): Promise<void>
{
  return startProtection(ProtectionRole.Bridge);
}

/** Answer a proxy challenge only while a private response is held. */
export function startProxyProtection(hasHeldPrivateCall: () => boolean): Promise<void>
{
  return startProtection(ProtectionRole.Proxy, hasHeldPrivateCall);
}
