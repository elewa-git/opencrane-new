/** @file Accept website permission references only from this installation's authenticated Gateway. */
import { createServer } from 'node:https';

import type { Binding } from '@opencrane/authz/client';
import {
  boundWebsiteListener, configuredWebsiteListener,
} from '@opencrane/computers-website-permissions/configuration';
import { WebsiteService } from '@opencrane/computers-website-permissions/roles';
import type {
  WebsiteListenerSettings,
} from '@opencrane/computers-website-permissions/transport.types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { websitePermissionRequest } from '@opencrane/protocol-computers-destinations/approval';

import { websiteApproval } from './websites.ts';

/** Keep the policy store and permission service available until the caller closes this listener. */
export async function startWebsiteApprover(
  store: EventStore, binding: Binding, settings: WebsiteListenerSettings,
)
{
  websitePermissionRequest.shape.silo.parse(binding.silo);
  const check = websiteApproval(store, binding);
  const listener = configuredWebsiteListener(settings, WebsiteService.Approver, check);
  const server = createServer(listener.options, listener.receive);
  server.listen(listener.port, listener.address);
  return boundWebsiteListener(server);
}
