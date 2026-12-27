/** @file Check distinct roles for spending, usage and settlement. */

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

/** Reserve a separate issuer and two peer identities for the dispatcher's saved event references. */
export const SettlementIdentity = {
  /** Limit this trust root to settlement inside the installation. */
  Authority: 'CN=opencrane-budget-settlement',
  /** Accept a saved event reference only from the dispatcher. */
  Dispatcher: 'CN=opencrane-budget-dispatcher',
  /** Verify the listener separately from the spending command port. */
  Writer: 'CN=opencrane-budget-settlement-writer',
} as const;

/** Reserve a single channel for measurements, separate from limit changes and settlement. */
export const UsageIdentity = {
  /** Issue the two usage roles independently of other Budget roles. */
  Authority: 'CN=opencrane-budget-usage',
  /** Allow Agent Gateway to report the provider's observation of a permit. */
  Gateway: 'CN=opencrane-budget-usage-gateway',
  /** Bind the dedicated usage port to the leased writer. */
  Writer: 'CN=opencrane-budget-usage-writer',
} as const;

/** Receive one provider report on the private usage port. */
export const usagePath = '/usage';

/** Keep local tests on a private loopback address. */
export const budgetCommandHost = '127.0.0.1';

/** End one private exchange within the existing five-second Server request window. */
export const budgetCommandTimeoutMs = 5_000;

const writerService = 'budget';
const dnsName = 'DNS:';
const tlsVersion = 'TLSv1.3';
const invalidIdentity = 'Budget command identity refused';
const clientAuthentication = '1.3.6.1.5.5.7.3.2';
const serverAuthentication = '1.3.6.1.5.5.7.3.1';
const purpose = {
  [BudgetCommandIdentity.Gateway]: clientAuthentication,
  [BudgetCommandIdentity.Writer]: serverAuthentication,
  [SettlementIdentity.Dispatcher]: clientAuthentication,
  [SettlementIdentity.Writer]: serverAuthentication,
  [UsageIdentity.Gateway]: clientAuthentication,
  [UsageIdentity.Writer]: serverAuthentication,
} as const;

type CommandPeer = typeof BudgetCommandIdentity.Gateway | typeof BudgetCommandIdentity.Writer;
type SettlementPeer = typeof SettlementIdentity.Dispatcher | typeof SettlementIdentity.Writer;
type UsagePeer = typeof UsageIdentity.Gateway | typeof UsageIdentity.Writer;
type Peer = CommandPeer | SettlementPeer | UsagePeer;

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
function certificate(bytes: Buffer, subject: string, refusal: string)
{
  const result = new X509Certificate(bytes);
  const now = Date.now();
  if (result.subject !== subject || result.toString() !== bytes.toString() ||
      now < result.validFromDate.getTime() || now >= result.validToDate.getTime())
    throw new Error(refusal);
  return result;
}

/** Require a non-issuer certificate restricted to exactly the intended TLS use. */
function correctPeer(leaf: X509Certificate, role: string, expectedUsage: string)
{
  return !leaf.ca && leaf.subject === role &&
    leaf.keyUsage?.length === 1 && leaf.keyUsage[0] === expectedUsage;
}

/** Require both the correct private key and an independently issued role before any I/O. */
function peerTls(
  credentials: BudgetCommandCredentials, role: Peer, issuer: string, namespace?: string,
)
{
  const { ca, cert, key } = credentials;
  const authority = certificate(ca, issuer, invalidIdentity);
  const leaf = certificate(cert, role, invalidIdentity);
  if (!authority.ca || !authority.verify(authority.publicKey) ||
      !correctPeer(leaf, role, purpose[role]) || !leaf.checkIssued(authority) ||
      !leaf.verify(authority.publicKey) || !leaf.checkPrivateKey(createPrivateKey(key)))
    throw new Error(invalidIdentity);
  const address = namespace === undefined ? budgetCommandHost : budgetServiceName(namespace);
  if (purpose[role] === serverAuthentication && !writerIdentity(leaf, address))
    throw new Error(invalidIdentity);
  return { ca, cert, key, minVersion: tlsVersion, rejectUnauthorized: true } as const;
}

/** Reject any role or issuer outside the private spending command pair. */
export function budgetCommandTls(
  credentials: BudgetCommandCredentials, role: CommandPeer, namespace?: string,
)
{
  if (role !== BudgetCommandIdentity.Gateway && role !== BudgetCommandIdentity.Writer)
    throw new Error(invalidIdentity);
  return peerTls(credentials, role, BudgetCommandIdentity.Authority, namespace);
}

/** Only the dispatcher and settlement writer may use this issuer. */
export function settlementTls(
  credentials: BudgetCommandCredentials, role: SettlementPeer, namespace?: string,
)
{
  if (role !== SettlementIdentity.Dispatcher && role !== SettlementIdentity.Writer)
    throw new Error(invalidIdentity);
  return peerTls(credentials, role, SettlementIdentity.Authority, namespace);
}

/** Trust only the Gateway and Budget issuer for provider measurements. */
export function usageTls(
  credentials: BudgetCommandCredentials, role: UsagePeer, namespace?: string,
)
{
  if (role !== UsageIdentity.Gateway && role !== UsageIdentity.Writer)
    throw new Error(invalidIdentity);
  return peerTls(credentials, role, UsageIdentity.Authority, namespace);
}

/** Retain TLS hostname verification and also require the writer role before sending the body. */
function checkWriter(hostname: string, peer: PeerCertificate, role: Peer)
{
  const failure = checkServerIdentity(hostname, peer);
  if (failure)
    return failure;
  const leaf = new X509Certificate(peer.raw);
  if (!correctPeer(leaf, role, purpose[role]) || !writerIdentity(leaf, hostname))
    return new Error(invalidIdentity);
  return undefined;
}

/** Keep a spending command on the authenticated Gateway-to-Budget connection. */
export function checkBudgetWriter(hostname: string, peer: PeerCertificate)
{
  return checkWriter(hostname, peer, BudgetCommandIdentity.Writer);
}

/** Send saved event references only to the settlement listener. */
export function checkSettlementWriter(hostname: string, peer: PeerCertificate)
{
  return checkWriter(hostname, peer, SettlementIdentity.Writer);
}

/** Send token counts only to the selected Budget usage listener. */
export function checkUsageWriter(hostname: string, peer: PeerCertificate)
{
  return checkWriter(hostname, peer, UsageIdentity.Writer);
}

/** Reject unverified, resumed or unrelated connections before reading the request. */
function authenticated(socket: TLSSocket, role: Peer)
{
  if (!socket.authorized || socket.isSessionReused())
    return false;
  const peer = socket.getPeerX509Certificate();
  return peer !== undefined && correctPeer(peer, role, purpose[role]);
}

/** Check the Gateway role before accepting a signed spending change. */
export function budgetGateway(socket: TLSSocket)
{
  return authenticated(socket, BudgetCommandIdentity.Gateway);
}

/** Check the dispatcher role before accepting a settlement reference. */
export function settlementDispatcher(socket: TLSSocket)
{
  return authenticated(socket, SettlementIdentity.Dispatcher);
}

/** Reject other Gateway credentials before reading a provider usage report. */
export function usageGateway(socket: TLSSocket)
{
  return authenticated(socket, UsageIdentity.Gateway);
}
