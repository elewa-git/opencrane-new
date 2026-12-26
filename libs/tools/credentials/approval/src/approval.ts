/** @file Bound a single reference check and its confirmation to the same authenticated TLS stream. */

import { X509Certificate } from 'node:crypto';
import type { TLSSocket } from 'node:tls';

import { z } from 'zod';

import { digestSchema } from '@opencrane/events-fields';
import { checkTimeoutMs, keyCheckReference } from '@opencrane/tools-credentials-verification/check';

import type { ApprovalCredentials } from './approval.types.ts';

/** Keep the approval roles distinct from Server's submission credentials. */
export const ApprovalIdentity = {
  /** Trust only the authority dedicated to this approval operation. */
  Authority: 'CN=opencrane-personal-approval',
  /** Permit only Gateway to initiate a review. */
  Gateway: 'CN=opencrane-agent-gateway',
  /** Require the peer that reads stored permissions and no other listener. */
  Approver: 'CN=opencrane-approver',
} as const;

/** Do not pass parser, network or credential diagnostics to a caller. */
export const approvalUnavailable = 'Approval unavailable';

const namespacePattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;

/** Derive the exact Service name shared by certificate provisioning and the Gateway client. */
export function approvalServiceName(namespace: string)
{
  if (typeof namespace !== 'string' || !namespacePattern.test(namespace))
    throw new Error(approvalUnavailable);
  return `approver.${namespace}.svc`;
}

/** Count both directions of the final exchange within the two-second authority window. */
export const confirmationWindowMs = 2_000;

const protocol = 'TLSv1.3';
const maximumFrameBytes = 2_048;
const newline = 10;
const nonce = z.uuidv4();
const fields = keyCheckReference.shape;

/** Use tuples of scalars so duplicate object fields cannot change a request. */
export const approvalRequest = z.tuple([
  nonce, fields.silo, fields.memberId, fields.serverId, fields.connectionId, fields.sequence,
]);

/** Echo the request nonce and supply a new challenge and the saved review digest. */
export const approvalReview = z.tuple([nonce, nonce, digestSchema]);

/** Return the server challenge only after resolving the reviewed address. */
export const approvalConfirmation = z.tuple([nonce]);

/** Match both nonces before releasing the one pending identity request. */
export const approvalReceipt = z.tuple([nonce, nonce]);

const frames = [approvalRequest, approvalReview, approvalConfirmation, approvalReceipt] as const;
const frame = z.union(frames);
type Frame = z.infer<typeof frame>;
type Peer = typeof ApprovalIdentity.Gateway | typeof ApprovalIdentity.Approver;

/** Reject missing, swapped or mixed installation material before opening the connection. */
export function approvalTls(credentials: ApprovalCredentials, role: Peer)
{
  const { ca, cert, key } = credentials;
  const issuer = new X509Certificate(ca);
  const leaf = new X509Certificate(cert);
  if (!issuer.ca || issuer.subject !== ApprovalIdentity.Authority || issuer.toString() !== ca.toString())
    throw new Error(approvalUnavailable);
  if (leaf.ca || leaf.subject !== role || leaf.toString() !== cert.toString())
    throw new Error(approvalUnavailable);
  if (!leaf.checkIssued(issuer) || !leaf.verify(issuer.publicKey))
    throw new Error(approvalUnavailable);
  return { ca, cert, key, minVersion: protocol, rejectUnauthorized: true } as const;
}

/** Read one bounded line at a time and reject data sent before the next expected step. */
export class ApprovalChannel
{
  private readonly socket: TLSSocket;
  private readonly lost = new AbortController();
  private readonly deadline = performance.now() + checkTimeoutMs;
  private readonly timer: NodeJS.Timeout;
  private pending?: PromiseWithResolvers<Frame> | undefined;
  private buffer = Buffer.alloc(0);
  private complete = false;

  /** Bind cleanup to this connection so timers and shutdown can safely call it. */
  readonly close = this.stop.bind(this);

  /** Check the authenticated role before accepting a reference or reading saved access. */
  constructor(socket: TLSSocket, peer: Peer)
  {
    const certificate = socket.getPeerX509Certificate();
    if (!socket.authorized || socket.getProtocol() !== protocol || socket.isSessionReused() ||
      certificate?.subject !== peer || certificate.issuer !== ApprovalIdentity.Authority)
      throw new Error(approvalUnavailable);

    this.socket = socket;
    this.timer = setTimeout(this.close, checkTimeoutMs);
    socket.once('error', this.close);
    socket.once('close', this.close);
    socket.once('end', this.close);
    socket.on('data', this.receive.bind(this));
  }

  /** Cancel a pending DNS lookup if this connection fails or its time runs out. */
  get signal()
  {
    return this.lost.signal;
  }

  /** Stop on peer loss and never leave a caller waiting for a reply on a closed connection. */
  private stop()
  {
    clearTimeout(this.timer);
    if (!this.complete)
      this.lost.abort();
    this.pending?.reject(new Error(approvalUnavailable));
    this.pending = undefined;
    this.socket.destroy();
  }

  /** Reject a partial UTF-8 character, a second line or an unsolicited message. */
  private receive(chunk: Buffer)
  {
    const pending = this.pending;
    const size = this.buffer.length + chunk.length;
    if (!pending || size > maximumFrameBytes)
      return this.close();
    const offset = chunk.indexOf(newline);
    if (offset !== -1 && offset !== chunk.length - 1)
      return this.close();
    this.buffer = Buffer.concat([this.buffer, chunk], size);
    if (offset === -1)
      return;
    try
    {
      const options = { fatal: true };
      const decoder = new TextDecoder('utf-8', options);
      const text = decoder.decode(this.buffer);
      const parsed = frame.parse(JSON.parse(text));
      this.buffer = Buffer.alloc(0);
      this.pending = undefined;
      pending.resolve(parsed);
    }
    catch
    {
      // Parser messages can include peer input. Expose only the fixed failure.
      this.close();
    }
  }

  /** Recheck time and peer presence after every asynchronous lookup. */
  requireOpen()
  {
    if (this.complete || this.socket.destroyed || this.socket.readableEnded ||
      this.signal.aborted || performance.now() >= this.deadline)
      throw new Error(approvalUnavailable);
  }

  /** Accept exactly one response to the current operation. */
  read()
  {
    this.requireOpen();
    if (this.pending)
      throw new Error(approvalUnavailable);
    this.pending = Promise.withResolvers<Frame>();
    return this.pending.promise;
  }

  /** Write one bounded message and optionally finish the successful exchange. */
  send(message: Frame, final = false)
  {
    this.requireOpen();
    const checked = frame.parse(message);
    const line = JSON.stringify(checked) + '\n';
    if (this.pending || Buffer.byteLength(line) > maximumFrameBytes)
      throw new Error(approvalUnavailable);
    if (final)
    {
      this.complete = true;
      this.socket.end(line);
    }
    else
      this.socket.write(line);
  }

  /** Retire a matching receipt without cancelling the local authorised send. */
  accepted()
  {
    this.requireOpen();
    this.complete = true;
    this.close();
  }
}
