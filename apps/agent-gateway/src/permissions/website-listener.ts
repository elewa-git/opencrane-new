/** @file Connect the website permission listener only to its installation's Approver. */
import { X509Certificate } from 'node:crypto';
import { createServer } from 'node:https';

import {
  boundWebsiteListener, configuredWebsiteClient, configuredWebsiteListener,
} from '@opencrane/computers-website-permissions/configuration';
import { WebsiteService } from '@opencrane/computers-website-permissions/roles';
import type {
  WebsiteConnection, WebsiteListenerSettings,
} from '@opencrane/computers-website-permissions/transport.types';
import { websitePermissionRequest } from '@opencrane/protocol-computers-destinations/approval';

import { websitePermission } from './websites.ts';

/** Keep the two authorities and website identities independent, even for reissued certificates. */
function requireSeparateRoles(incoming: WebsiteConnection, outgoing: WebsiteConnection)
{
  const inbound = incoming.identity.local;
  const outbound = outgoing.identity.local;
  const issuer = new X509Certificate(inbound.ca);
  const authority = new X509Certificate(outbound.ca);
  const listener = new X509Certificate(inbound.cert);
  const caller = new X509Certificate(outbound.cert);
  if (issuer.publicKey.equals(authority.publicKey) || listener.publicKey.equals(caller.publicKey))
    throw new Error('Gateway needs separate website roles and authorities');
}

/** Check both roles before listening. Never forward a website change to a different namespace. */
export async function startWebsiteGateway(
  silo: string, settings: WebsiteListenerSettings, approver: WebsiteConnection,
)
{
  websitePermissionRequest.shape.silo.parse(silo);
  if (settings.namespace !== approver.namespace)
    throw new Error('Website approvals require a matching installation');
  requireSeparateRoles(settings, approver);
  const approve = configuredWebsiteClient(approver, WebsiteService.Approver);
  const check = websitePermission(silo, approve);
  const listener = configuredWebsiteListener(settings, WebsiteService.Gateway, check);
  const server = createServer(listener.options, listener.receive);
  server.listen(listener.port, listener.address);
  return boundWebsiteListener(server);
}
