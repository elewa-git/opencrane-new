/** @file Connect Server tests to the installed key listener, Approver and a local MCP. */

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { RemoteNetwork } from '@opencrane/isolation/network/remote-https.types';

import { gatewayIdentity } from '../../../apps/agent-gateway/src/credentials/identity.ts';
import { personalKeyApproval } from '../../../apps/approver/src/personal-key.ts';

import { handoff } from './key-check.ts';

/** Use the real grant checks with a new pair of certificates and a pinned network fixture. */
export async function personalKeyClient(store: EventStore, binding: Binding, network: RemoteNetwork)
{
  const approve = personalKeyApproval(store, binding);
  const verify = gatewayIdentity(approve, network);
  const connection = await handoff(verify);
  return { verify: connection.send, gatewayLogs: connection.gatewayLogs };
}
