/** @file Hold a personal permission check open until Gateway resolves the reviewed address. */

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Socket } from 'node:net';
import { createServer, type TLSSocket } from 'node:tls';

import {
  ApprovalChannel, ApprovalIdentity, approvalConfirmation, approvalRequest,
  approvalTls, approvalUnavailable, confirmationWindowMs,
} from '@opencrane/tools-credentials-approval/channel';
import { checkTimeoutMs } from '@opencrane/tools-credentials-verification/check';
import type {
  ApprovalCredentials, ReviewIdentity,
} from '@opencrane/tools-credentials-approval/approval.types';

import { approvalAddress } from './personal/settings.ts';

/** Consume a single challenge on the same socket that supplied the original reference. */
async function check(socket: TLSSocket, review: ReviewIdentity)
{
  try
  {
    const channel = new ApprovalChannel(socket, ApprovalIdentity.Gateway);
    const request = await channel.read();
    const [nonce, silo, memberId, serverId, connectionId, sequence] = approvalRequest.parse(request);
    const reference = { silo, memberId, serverId, connectionId, sequence };
    channel.requireOpen();
    const permit = await review(reference);
    const challenge = randomUUID();
    channel.send([nonce, challenge, permit.reviewDigest]);
    const confirmation = await channel.read();
    const [returned] = approvalConfirmation.parse(confirmation);
    if (returned !== challenge)
      throw new Error(approvalUnavailable);
    const deadline = performance.now() + confirmationWindowMs;
    channel.requireOpen();
    await permit.confirm();
    if (performance.now() >= deadline)
      throw new Error(approvalUnavailable);
    channel.send([nonce, challenge], true);
  }
  catch
  {
    // A peer must not learn whether a reference, credential or grant was missing.
    socket.destroy();
  }
}

/** Bind only the authenticated private port and stop unfinished handshakes on shutdown. */
export async function startPersonalApproval(
  port: number, credentials: ApprovalCredentials, review: ReviewIdentity, podAddress?: string,
)
{
  const host = approvalAddress(podAddress);
  const tls = approvalTls(credentials, ApprovalIdentity.Approver);
  const options = { ...tls, requestCert: true, handshakeTimeout: checkTimeoutMs };
  const sockets = new Set<Socket>();

  /** Wait for a verified Gateway before asking for a single reference. */
  function receive(socket: TLSSocket)
  {
    void check(socket, review);
  }

  /** Include connections whose TLS handshakes have not completed. */
  function track(socket: Socket)
  {
    sockets.add(socket);
    /** Release references as soon as the peer leaves. */
    function forget()
    {
      sockets.delete(socket);
    }
    socket.once('close', forget);
  }

  const server = createServer(options, receive);
  server.on('connection', track);
  server.listen(port, host);
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
  {
    await server[Symbol.asyncDispose]();
    throw new Error(approvalUnavailable);
  }

  /** Refuse outstanding confirmations before waiting for the socket to close. */
  async function close()
  {
    const stopped = server[Symbol.asyncDispose]();
    for (const socket of sockets)
      socket.destroy();
    await stopped;
  }

  return { port: address.port, close };
}
