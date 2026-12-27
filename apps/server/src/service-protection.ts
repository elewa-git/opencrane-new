/** @file Let the local collector verify the process delivering private data. */
import { once } from 'node:events';
import { createServer } from 'node:net';

import { prepareServiceProtection } from '@opencrane/isolation-protection/service';
import { ProtectionRole } from '@opencrane/isolation-protection/roles';

/** Start before delivery opens. A bind failure must stop startup. */
export async function startServerProtection(): Promise<void>
{
  const service = prepareServiceProtection(ProtectionRole.ServerDelivery);
  if (!service)
    return;

  const server = createServer(service.accept);
  server.listen(service.address);
  await once(server, 'listening');
}
