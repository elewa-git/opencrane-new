/** @file Serve organisation permission settings without starting Web Server or an agent. */

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

import {
  registerCheckedWebsiteSettings, registerModelAccessRoutes,
} from '@opencrane/admin-permissions/settings';
import { refuseRestoredWrite } from '@opencrane/admin-requests/restore';
import type {
  CheckWebsitePermission,
} from '@opencrane/protocol-computers-destinations/approval.types';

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
async function listen(
  settings: AdminSettings, register: (app: FastifyInstance) => void,
): Promise<AdminListener>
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
  register(app);
  const address = { host, port };
  const url = await app.listen(address);

  /** Release this socket without closing the membership feed used by other callers. */
  async function close(): Promise<void>
  {
    await app.close();
  }

  return { url, close };
}

/** Serve the installed settings using the existing in-process checks. */
export function startAdminApi(settings: AdminSettings): Promise<AdminListener>
{
  /** Register only after checking the installation and applying any recovery hold. */
  function register(app: FastifyInstance)
  {
    registerModelAccessRoutes(app, settings.auth, settings.permissions);
  }

  return listen(settings, register);
}

/** Require a Gateway answer on website writes throughout the lifetime of this listener. */
export function startCheckedAdminApi(
  settings: AdminSettings, check: CheckWebsitePermission,
): Promise<AdminListener>
{
  /** Do not register the original website writer alongside the checked operation. */
  function register(app: FastifyInstance)
  {
    registerCheckedWebsiteSettings(app, settings.auth, settings.permissions, check);
  }

  return listen(settings, register);
}
