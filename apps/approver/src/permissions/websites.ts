/** @file Check the administrator's saved role and live permission without writing a website policy. */
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz-checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { activeMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { currentMembership } from '@opencrane/people-ownership/state';
import { checkedWebsiteRequest } from '@opencrane/protocol-computers-destinations/approval';
import type {
  CheckWebsitePermission, WebsitePermissionReply, WebsitePermissionRequest,
} from '@opencrane/protocol-computers-destinations/approval.types';

/** Read the bound silo's policy independently on every replica. Keep outages distinct from denials. */
export function websiteApproval(store: EventStore, binding: Binding): CheckWebsitePermission
{
  /** Return the positions used for this decision so the writer can detect intervening changes. */
  async function approve(
    input: WebsitePermissionRequest, signal: AbortSignal,
  ): Promise<WebsitePermissionReply>
  {
    signal.throwIfAborted();
    const request = checkedWebsiteRequest(input);
    if (request.silo !== binding.silo)
      throw new Error('Wrong silo');

    const fresh = await authorityFence(store, store.clock.now());
    const membership = await currentMembership(store, binding.silo, request.memberId, fresh);
    signal.throwIfAborted();
    const authority = { requiredRole: RequiredMemberPermission.Admin, fresh, membership };
    try
    {
      await activeMember(store, binding, request.memberId, authority);
    }
    catch (cause)
    {
      if (cause instanceof MemberAccessRefused)
        return { request, allowed: false };
      throw cause;
    }

    signal.throwIfAborted();
    const positions = Array.from(membership.positions);
    return { request, allowed: true, positions };
  }

  return approve;
}
