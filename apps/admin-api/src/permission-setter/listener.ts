/** @file Serve organisation permission settings without starting Web Server or an agent. */

import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';

import { registerModelAccessRoutes } from '@opencrane/admin-permissions/settings';
import { refuseRestoredWrite } from '@opencrane/admin-requests/restore';

import { adminAddress } from '../settings.ts';
import type { AdminListener, AdminSettings } from './listener.types.ts';

/** Preserve read access during recovery and block changes before reading the request body. */
async function holdRestoredWrites(request: FastifyRequest, reply: FastifyReply)
{
  if (request.method === 'GET' || request.method === 'HEAD')
    return;
  return refuseRestoredWrite(reply);
}

/**
 * Open only the settings routes. Refuse to listen with an incomplete organisation or silo.
 * The caller owns the connections and must keep them open until the listener closes.
 */
export async function startAdminApi(settings: AdminSettings): Promise<AdminListener>
{
  const { auth, permissions, readOnly, port } = settings;
  if (!auth.expectedOrgId?.trim())
    throw new Error('Admin API requires an organisation');
  if (!permissions.silo.trim() || permissions.silo !== permissions.binding.silo)
    throw new Error('Admin API requires a matching silo and authorisation binding');

  const host = adminAddress(settings.address);
  const app = Fastify();
  if (readOnly)
    app.addHook('onRequest', holdRestoredWrites);
  registerModelAccessRoutes(app, auth, permissions);
  const address = { host, port };
  const url = await app.listen(address);

  /** Release this socket without closing the membership feed used by other callers. */
  async function close(): Promise<void>
  {
    await app.close();
  }

  return { url, close };
}
