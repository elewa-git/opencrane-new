/** @file Connect the website permission operations only for tests on a disposable silo. */
import { onTestFinished } from 'vitest';

import type { Binding } from '@opencrane/authz/client';
import { WebsiteService } from '@opencrane/computers-website-permissions/roles';
import { websiteAddress } from '@opencrane/computers-website-permissions/settings';
import {
  websiteClient, websiteHandler,
} from '@opencrane/computers-website-permissions/transport';
import type {
  WebsiteEndpoint, WebsiteIdentity,
} from '@opencrane/computers-website-permissions/transport.types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type {
  CheckWebsitePermission,
} from '@opencrane/protocol-computers-destinations/approval.types';

import { websitePermission } from '../../../apps/agent-gateway/src/permissions/websites.ts';
import { startPrivateHttps } from '../../../apps/agent-gateway/src/private-http.ts';
import { websiteApproval } from '../../../apps/approver/src/permissions/websites.ts';
import { temporaryWebsiteCredentials } from '../key-check-certificates.ts';

/** Give each test listener its own Gateway and Approver with access to the shared policy history. */
export function testWebsitePermission(store: EventStore, binding: Binding)
{
  const approve = websiteApproval(store, binding);
  return websitePermission(binding.silo, approve);
}

/** Use the private HTTPS listener with one disposable identity and exactly one operation. */
export async function websiteEndpoint(
  identity: WebsiteIdentity, check: CheckWebsitePermission, target: WebsiteEndpoint,
)
{
  const { handle, tls } = websiteHandler(identity, check, target);
  const listener = await startPrivateHttps(0, handle, tls);
  onTestFinished(listener.close);
  const address = new URL(listener.url);
  address.hostname = websiteAddress(target);
  return { url: address.origin, close: listener.close };
}

/** Connect Admin, Gateway and Approver over two separately authenticated loopback connections. */
export async function testWebsiteServices(store: EventStore, binding: Binding)
{
  const approve = websiteApproval(store, binding);
  return websiteChannels(binding.silo, approve);
}

/** Allow a transport test to delay or substitute a decision without changing a live service. */
export async function websiteChannels(
  silo: string, approve: CheckWebsitePermission, namespace?: string,
)
{
  const { submission, approval } = await temporaryWebsiteCredentials(namespace);
  const admin = { local: submission.client, peer: submission.listener.cert };
  const receive = { local: submission.listener, peer: submission.client.cert };
  const refer = { local: approval.client, peer: approval.listener.cert };
  const review = { local: approval.listener, peer: approval.client.cert };

  const location = namespace === undefined ? {} : { namespace };
  const destination = { service: WebsiteService.Approver, ...location };
  const entry = { service: WebsiteService.Gateway, ...location };
  const approver = await websiteEndpoint(review, approve, destination);
  const forward = websiteClient(approver.url, refer, destination);
  const operation = websitePermission(silo, forward);
  const gateway = await websiteEndpoint(receive, operation, entry);
  const check = websiteClient(gateway.url, admin, entry);
  return { check, gateway, approver };
}
