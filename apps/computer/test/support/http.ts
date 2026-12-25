/** @file Coordinate the point at which a Computer test may send its delayed request body. */

import { once } from 'node:events';
import type { ClientRequest } from 'node:http';

/** Register before flushing the headers so an immediate HTTP 100 response cannot be missed. */
export async function waitForContinue(outgoing: ClientRequest): Promise<void>
{
  await once(outgoing, 'continue');
}
