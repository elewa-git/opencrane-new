/** @file Authenticate the two private peers that carry an administrator's signed spending change. */

import { createPrivateKey, X509Certificate } from 'node:crypto';
import { checkServerIdentity, type PeerCertificate, type TLSSocket } from 'node:tls';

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

/** Keep the test listener and its client on loopback until deployment supplies a private route. */
export const budgetCommandHost = '127.0.0.1';

/** End one private exchange within the existing five-second Server request window. */
export const budgetCommandTimeoutMs = 5_000;

const tlsVersion = 'TLSv1.3';
const invalidIdentity = 'Budget command identity refused';
const purpose = {
  [BudgetCommandIdentity.Gateway]: '1.3.6.1.5.5.7.3.2',
  [BudgetCommandIdentity.Writer]: '1.3.6.1.5.5.7.3.1',
} as const;

type Peer = keyof typeof purpose;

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
export function budgetCommandTls(credentials: BudgetCommandCredentials, role: Peer)
{
  const { ca, cert, key } = credentials;
  const authority = certificate(ca, BudgetCommandIdentity.Authority);
  const leaf = certificate(cert, role);
  if (!authority.ca || !authority.verify(authority.publicKey) ||
      !correctPeer(leaf, role) || !leaf.checkIssued(authority) ||
      !leaf.verify(authority.publicKey) || !leaf.checkPrivateKey(createPrivateKey(key)))
    throw new Error(invalidIdentity);
  if (role === BudgetCommandIdentity.Writer && !leaf.checkIP(budgetCommandHost))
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
  if (!correctPeer(leaf, BudgetCommandIdentity.Writer))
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
