/** @file Confirm a saved tool with Approver without sending the destination or candidate key. */

import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { connect } from 'node:tls';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { identityTarget } from '@opencrane/models/bearer-connections';
import {
  ApprovalChannel, ApprovalIdentity, approvalReceipt, approvalReview, approvalTls,
  approvalServiceName, approvalUnavailable, confirmationWindowMs,
} from '@opencrane/tools-credentials-approval/channel';
import { checkTimeoutMs, keyCheckReference } from '@opencrane/tools-credentials-verification/check';
import type {
  ApprovalCredentials, ApproveIdentity, IdentityPermit,
} from '@opencrane/tools-credentials-approval/approval.types';
import type { KeyCheckReference } from '@opencrane/tools-credentials-verification/check.types';

const loopback = '127.0.0.1';

/** Retain only the active exchange during DNS and never replay a final check. */
function pendingIdentity(
  channel: ApprovalChannel, saved: Awaited<ReturnType<typeof identityTarget>>,
  nonce: string, challenge: string,
): IdentityPermit
{
  let used = false;

  /** Include transit time in the release deadline and recheck expiry after the reply. */
  async function confirm()
  {
    if (used)
      throw new Error(approvalUnavailable);
    used = true;
    const deadline = performance.now() + confirmationWindowMs;
    const timer = setTimeout(channel.close, confirmationWindowMs);
    try
    {
      channel.send([challenge]);
      const reply = await channel.read();
      const [requestId, responseId] = approvalReceipt.parse(reply);
      if (requestId !== nonce || responseId !== challenge ||
        performance.now() >= deadline || !(Date.now() < saved.expiresAt))
        throw new Error(approvalUnavailable);
      channel.accepted();
    }
    catch
    {
      channel.close();
      throw new Error(approvalUnavailable);
    }
    finally
    {
      clearTimeout(timer);
    }
  }

  const { locator, toolName, catalogueRevision, expiresAt } = saved;
  return {
    locator, toolName, catalogueRevision, expiresAt, confirm, close: channel.close, signal: channel.signal,
  };
}

/** Limit each authenticated connection to one member and one exact saved publication. */
export function remoteApproval(
  store: EventStore, silo: string, port: number, credentials: ApprovalCredentials,
  namespace?: string,
): ApproveIdentity
{
  const host = namespace === undefined ? loopback : approvalServiceName(namespace);
  const tls = approvalTls(credentials, ApprovalIdentity.Gateway);

  /** Read the destination locally only after the authenticated peer has approved the reference. */
  async function approve(input: KeyCheckReference)
  {
    const checked = keyCheckReference.safeParse(input);
    if (!checked.success || checked.data.silo !== silo)
      throw new Error(approvalUnavailable);

    const signal = AbortSignal.timeout(checkTimeoutMs);
    const options = { ...tls, host, port, signal };
    const socket = connect(options);
    try
    {
      await once(socket, 'secureConnect');
      const channel = new ApprovalChannel(socket, ApprovalIdentity.Approver);
      const nonce = randomUUID();
      const { memberId, serverId, connectionId, sequence } = checked.data;
      channel.send([nonce, silo, memberId, serverId, connectionId, sequence]);
      const reply = await channel.read();
      const [requestId, challenge, digest] = approvalReview.parse(reply);
      if (requestId !== nonce)
        throw new Error(approvalUnavailable);
      channel.requireOpen();
      const saved = await identityTarget(store, checked.data);
      channel.requireOpen();
      if (saved.reviewDigest !== digest)
        throw new Error(approvalUnavailable);
      return pendingIdentity(channel, saved, nonce, challenge);
    }
    catch
    {
      socket.destroy();
      throw new Error(approvalUnavailable);
    }
  }

  return approve;
}
