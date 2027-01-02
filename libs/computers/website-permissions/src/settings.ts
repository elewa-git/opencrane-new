/** @file Check both public roles and the local private key before a website connection opens. */
import { createPrivateKey, type X509Certificate } from 'node:crypto';

import {
  certificate, clientAuthentication, correctPeer, mountedPeerFiles, serverAuthentication,
} from '@opencrane/secrets-certificates/peers';
import { privateServiceName } from '@opencrane/secrets-certificates/service-name';

import { WebsiteRole, WebsiteService } from './roles.ts';
import type { WebsiteEndpoint, WebsiteIdentity } from './transport.types.ts';

const refused = 'Website permission identity refused';
const loopback = '127.0.0.1';
const callers = {
  [WebsiteService.Gateway]: WebsiteRole.Admin,
  [WebsiteService.Approver]: WebsiteRole.Reviewer,
};
const listeners = {
  [WebsiteService.Gateway]: WebsiteRole.Gateway,
  [WebsiteService.Approver]: WebsiteRole.Approver,
};

/** Derive the expected host from the listener role and a single installation label. */
export function websiteAddress(endpoint: WebsiteEndpoint)
{
  const { service, namespace } = endpoint;
  if (service !== WebsiteService.Gateway && service !== WebsiteService.Approver)
    throw new Error(refused);
  if (namespace === undefined)
    return loopback;
  return privateServiceName(service, namespace, refused);
}

/** Accept only one authorised use and a signature from this installation's chosen authority. */
function requirePeer(
  leaf: X509Certificate, authority: X509Certificate, role: string, purpose: string,
)
{
  if (!correctPeer(leaf, role, purpose) || !leaf.checkIssued(authority) ||
      !leaf.verify(authority.publicKey))
    throw new Error(refused);
}

/** Validate the pinned certificate separately from the local identity and its own key. */
function verifiedPair(
  endpoint: WebsiteEndpoint, identity: WebsiteIdentity, client: Buffer, listener: Buffer,
)
{
  const service = endpoint.service;
  const address = websiteAddress(endpoint);

  const sender = certificate(client, callers[service], refused);
  const receiver = certificate(listener, listeners[service], refused);
  const authority = certificate(identity.local.ca, sender.issuer, refused);
  if (!authority.ca || authority.subject !== authority.issuer ||
      !authority.verify(authority.publicKey) || sender.publicKey.equals(receiver.publicKey))
    throw new Error(refused);
  requirePeer(sender, authority, callers[service], clientAuthentication);
  requirePeer(receiver, authority, listeners[service], serverAuthentication);
  const expected = endpoint.namespace === undefined
    ? 'IP Address:' + address + ', DNS:' + service
    : 'DNS:' + address;
  if (receiver.subjectAltName !== expected)
    throw new Error(refused);
  return { sender, receiver, address };
}

/** Keep a private copy of the checked buffers. Never give the other service a private key. */
function ownCredentials(identity: WebsiteIdentity, leaf: X509Certificate)
{
  const { ca, cert, key } = identity.local;
  if (!leaf.checkPrivateKey(createPrivateKey(key)))
    throw new Error(refused);
  return { ca: Buffer.from(ca), cert: Buffer.from(cert), key: Buffer.from(key) };
}

/** Prepare only the credentials needed to send to the selected private listener. */
export function websiteCaller(endpoint: WebsiteEndpoint, identity: WebsiteIdentity)
{
  const pair = verifiedPair(endpoint, identity, identity.local.cert, identity.peer);
  const local = ownCredentials(identity, pair.sender);
  return { local, peer: pair.receiver, address: pair.address };
}

/** Prepare only the credentials needed to recognise this listener's designated caller. */
export function websiteReceiver(endpoint: WebsiteEndpoint, identity: WebsiteIdentity)
{
  const pair = verifiedPair(endpoint, identity, identity.peer, identity.local.cert);
  const local = ownCredentials(identity, pair.receiver);
  return { local, peer: pair.sender };
}

/** Load exactly one local role and check both certificates before giving the app its settings. */
export async function mountedWebsiteIdentity(
  directory: string, target: WebsiteEndpoint, role: (typeof WebsiteRole)[keyof typeof WebsiteRole],
): Promise<WebsiteIdentity>
{
  const { ca, cert, key, peer } = await mountedPeerFiles(directory, refused);
  const identity = { local: { ca, cert, key }, peer };
  if (role === callers[target.service])
    websiteCaller(target, identity);
  else if (role === listeners[target.service])
    websiteReceiver(target, identity);
  else
    throw new Error(refused);
  return identity;
}
