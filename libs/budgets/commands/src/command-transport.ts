/** @file Authenticate the two private peers that carry an administrator's signed spending change. */

import { createPrivateKey, X509Certificate } from 'node:crypto';
import { checkServerIdentity, type PeerCertificate, type TLSSocket } from 'node:tls';

import { privateServiceName } from '@opencrane/secrets-certificates/service-name';

import type { BudgetCommandCredentials } from './command-transport.types.ts';

/** Keep the command issuer and peers distinct from the settlement and approval services. */
export const BudgetCommandIdentity = {
  /** Use an independent issuer for the installation's spending changes. */
  Authority: 'CN=opencrane-budget-command',
  /** Accept commands only from the Gateway role issued for this socket. */
  Gateway: 'CN=opencrane-budget-gateway',
  /** Send the command only to the budget writer for this installation. */
  Writer: 'CN=opencrane-budget-writer',
} as const;

/** Keep local tests on a private loopback address. */
export const budgetCommandHost = '127.0.0.1';

/** End one private exchange within the existing five-second Server request window. */
export const budgetCommandTimeoutMs = 5_000;

const writerService = 'budget';
const dnsName = 'DNS:';
const tlsVersion = 'TLSv1.3';
const invalidIdentity = 'Budget command identity refused';
const purpose = {
  [BudgetCommandIdentity.Gateway]: '1.3.6.1.5.5.7.3.2',
  [BudgetCommandIdentity.Writer]: '1.3.6.1.5.5.7.3.1',
} as const;

type Peer = keyof typeof purpose;

/** Use one Service name for certificate setup, the writer identity and the Gateway connection. */
export function budgetServiceName(namespace: string)
{
  return privateServiceName(writerService, namespace, invalidIdentity);
}

/** Require the exact DNS name without wildcard, extra hosts or fallback to a local address. */
function writerIdentity(leaf: X509Certificate, address: string)
{
  if (address === budgetCommandHost)
    return leaf.checkIP(address) !== undefined;
  return leaf.subjectAltName === dnsName + address;
}

/** Refuse expired credentials and additional trust roots or leaves in either PEM file. */
function certificate(bytes: Buffer, subject: string)
{
  const result = new X509Certificate(bytes);
  const now = Date.now();
  if (result.subject !== subject || result.toString() !== bytes.toString() ||
      now < result.validFromDate.getTime() || now >= result.validToDate.getTime())
    throw new Error(invalidIdentity);
  return result;
}

/** Require a non-issuer certificate restricted to exactly the intended TLS use. */
function correctPeer(leaf: X509Certificate, role: Peer)
{
  return !leaf.ca && leaf.subject === role &&
    leaf.keyUsage?.length === 1 && leaf.keyUsage[0] === purpose[role];
}

/** Require both the correct private key and an independently issued role before any I/O. */
export function budgetCommandTls(
  credentials: BudgetCommandCredentials, role: Peer, namespace?: string,
)
{
  const { ca, cert, key } = credentials;
  const authority = certificate(ca, BudgetCommandIdentity.Authority);
  const leaf = certificate(cert, role);
  if (!authority.ca || !authority.verify(authority.publicKey) ||
      !correctPeer(leaf, role) || !leaf.checkIssued(authority) ||
      !leaf.verify(authority.publicKey) || !leaf.checkPrivateKey(createPrivateKey(key)))
    throw new Error(invalidIdentity);
  const address = namespace === undefined ? budgetCommandHost : budgetServiceName(namespace);
  if (role === BudgetCommandIdentity.Writer && !writerIdentity(leaf, address))
    throw new Error(invalidIdentity);
  return { ca, cert, key, minVersion: tlsVersion, rejectUnauthorized: true } as const;
}

/** Retain TLS hostname verification and also require the writer role before sending the body. */
export function checkBudgetWriter(hostname: string, peer: PeerCertificate)
{
  const failure = checkServerIdentity(hostname, peer);
  if (failure)
    return failure;
  const leaf = new X509Certificate(peer.raw);
  if (!correctPeer(leaf, BudgetCommandIdentity.Writer) || !writerIdentity(leaf, hostname))
    return new Error(invalidIdentity);
  return undefined;
}

/** Reject an unverified, resumed or unrelated connection before reading its signed command. */
export function budgetGateway(socket: TLSSocket)
{
  if (!socket.authorized || socket.isSessionReused())
    return false;
  const peer = socket.getPeerX509Certificate();
  return peer !== undefined && correctPeer(peer, BudgetCommandIdentity.Gateway);
}
