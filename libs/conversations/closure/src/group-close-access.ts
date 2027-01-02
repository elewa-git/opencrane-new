/**
 * @file Let an administrator close a group whose creator has left.
 *
 * This grants no access to the group's messages.
 */
import { activeMember, readActiveMember,
  MemberAccessRefused }
  from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { ChatConflict } from '@opencrane/conversations-writes';
import { chatMembership } from '@opencrane/conversations-participation/membership';

/** Remember the creator’s position before checking that they have left. */
async function inactiveCreator(options: ChatOptions, createdBy: string) {
  const deadline = performance.now() + 10_000;
  const creatorSubject = `member-${createdBy}`;
  // Record the position first so a creator rejoining during the membership read is detected.
  const creatorPosition = await options.store.head(creatorSubject, deadline);
  if (await chatMembership(options.store, options.silo, createdBy, deadline)) {
    return undefined;
  }
  return { creatorSubject, creatorPosition };
}

/** Allow an administrator to close a group only while its creator is absent. */
export async function adminGroupCloseAccess(options: ChatOptions, memberId: string,
  createdBy: string)
{
  const checked = await inactiveCreator(options, createdBy);
  if (!checked) {
    throw new ChatRefused('Creator is still active');
  }
  // Load saved roles before starting the short write check.
  const membership = await currentMembership(options.store, options.silo, memberId,
    undefined, performance.now() + 10_000);
  const subjects = [...membership.positions.keys(), checked.creatorSubject];
  const fresh = await authorityFence(options.store, performance.now(), subjects);
  // Compare with the earlier position so rejoining before this check also refuses closure.
  const creatorPosition = await options.store.head(checked.creatorSubject, fresh.deadline);
  if (creatorPosition !== checked.creatorPosition) {
    throw new ChatRefused('Creator membership changed');
  }
  const authority = { requiredRole: 'admin' as const, fresh, membership };
  try {
    await activeMember(options.store, options.binding, memberId, authority);
    await fresh();
  } catch (error) {
    if (error instanceof Error && isAuthorityChanged(error)) {
      throw new ChatConflict('Membership changed; review again', { cause: error });
    }
    if (error instanceof MemberAccessRefused) {
      throw new ChatRefused('Owner or Admin required', { cause: error });
    }
    throw error;
  }
  return fresh.deadline;
}

/** Decide whether to offer closure without granting access to messages. */
export async function canAdminCloseGroup(options: ChatOptions, memberId: string,
  createdBy: string): Promise<boolean> {
  try {
    if (!await inactiveCreator(options, createdBy)) {
      return false;
    }
    await readActiveMember(options.store, options.binding, memberId, 'admin');
    return true;
  } catch (error) {
    if (error instanceof MemberAccessRefused) {
      return false;
    }
    throw error;
  }
}
