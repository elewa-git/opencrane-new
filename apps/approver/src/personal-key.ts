/** @file Authorise the personal verification agent without accepting a member's key. */

import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { eligibleConnectionServer } from '@opencrane/models/bearer-connections';
import { reviewedIdentity } from '@opencrane/models/bearer-identity';
import { requirePersonalConnectionAccess } from '@opencrane/models/connection-selection';
import { keyCheckReference } from '@opencrane/tools-credentials-verification/check';
import type {
  ApproveIdentity,
  IdentityPermit,
  KeyCheckReference,
} from '@opencrane/tools-credentials-verification/check.types';

const initialReadTimeoutMs = 10_000;
const unavailable = 'Identity check unavailable';

/** Check the stored grant and catalogue independently of Server's earlier checks. */
export function personalKeyApproval(store: EventStore, binding: Binding): ApproveIdentity
{
  /** Give Gateway just the reviewed address, tool and permission to confirm before release. */
  async function approve(reference: KeyCheckReference): Promise<IdentityPermit>
  {
    const checked = keyCheckReference.safeParse(reference);
    if (!checked.success)
      throw new Error(unavailable);
    const { silo, memberId, serverId, sequence } = checked.data;
    if (silo !== binding.silo)
      throw new Error(unavailable);

    const deadline = store.clock.now() + initialReadTimeoutMs;
    const authorityHead = await store.head(undefined, deadline);
    if (authorityHead < sequence)
      throw new Error(unavailable);
    const original = { authorityHead, registrationSequence: sequence };
    await requirePersonalConnectionAccess(store, binding, memberId, serverId);
    const server = await eligibleConnectionServer(store, silo, checked.data);
    if (server.sequence !== sequence || !(Date.now() < server.expiresAt))
      throw new Error(unavailable);

    const review = reviewedIdentity(server.rows);
    if (!review || review.serverId !== serverId || review.sequence !== sequence)
      throw new Error(unavailable);

    /** Discard a permit if access or the registration changed during address resolution. */
    async function confirm(): Promise<void>
    {
      const fresh = await requirePersonalConnectionAccess(
        store, binding, memberId, serverId, original,
      );
      if (!fresh || fresh.head < authorityHead)
        throw new Error(unavailable);
      const current = await store.head(`mcp-${serverId}`, fresh.deadline);
      await fresh();
      if (current !== sequence || !(Date.now() < server.expiresAt))
        throw new Error(unavailable);
    }

    const { toolName, catalogueRevision, locator } = review;
    return { toolName, catalogueRevision, locator, confirm };
  }
  return approve;
}
