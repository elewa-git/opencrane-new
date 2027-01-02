/** @file Require an active member of the silo before any chat access is considered. */
import { MembershipStream } from '@opencrane/events-people-membership';
import { PermissionStatus } from '@opencrane/authz/models/permission-status';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import { activeSiloMembershipRequiredMessage } from '@opencrane/people-access/paying-group';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { conversationAccessFence } from '@opencrane/authz-checks/authority';
import type { ParticipationOptions } from '@opencrane/people-groups/options';

import { chatMembership } from './chat-membership.infra.ts';
import { ChatRefused } from './chat-refusals.logic.ts';

type Fence = Awaited<ReturnType<typeof conversationAccessFence>>;

/** Refuse an inactive member even while the permissions service is catching up. */
export async function requireSavedChatMember(options: ParticipationOptions, memberId: string,
  deadline?: number)
{
  const active = await chatMembership(options.store, options.silo, memberId, deadline);
  if (!active) {
    throw new ChatRefused(activeSiloMembershipRequiredMessage);
  }
}

// Reuse membership facts within one request, then check their position after OpenFGA replies.
/** Read membership again when a concurrent change invalidates the previous result. */
export function currentChatMemberReader(options: ParticipationOptions, memberId: string)
{
  let checkedPosition: number | undefined;
  let membershipRead: Promise<void> | undefined;
  /** Refresh cached membership when the saved member record changes. */
  async function requireMember(deadline: number)
  {
    const position = await options.store.head(`${MembershipStream.Member}-${memberId}`, deadline);
    if (position !== checkedPosition || !membershipRead) {
      membershipRead = requireSavedChatMember(options, memberId, deadline);
      checkedPosition = position;
    }
    await membershipRead;
  }
  return requireMember;
}

/** Check current membership without waiting for role or owner changes to reach OpenFGA.
 * Read removals from the member stream at once, and confirm joins through OpenFGA.
 */
export async function activeChatMember(options: ParticipationOptions, memberId: string,
  fresh?: Fence, deadline = fresh?.deadline)
{
  fresh?.include(`${MembershipStream.Member}-${memberId}`);
  await requireSavedChatMember(options, memberId, deadline);
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.check(memberId, RequiredMemberPermission.Member);
  if (permission.status === PermissionStatus.Unavailable)
    throw permission.error;
  if (!permission.allowed)
    throw new ChatRefused('Membership unavailable');
}
