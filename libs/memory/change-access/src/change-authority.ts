/** @file Confirm access to a saved fact before correcting or hiding it. */
import { currentMembership } from '@opencrane/people-ownership/state';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { AuthorityRefused } from '@opencrane/authz-checks/permission-refusals';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { MemoryRefused } from '@opencrane/memory';
import type { MemoryOptions } from '@opencrane/memory/access/types';

import type { AgentChange, WriteAuthority } from './change-authority.types.ts';

/** Keep a confirmed denial distinct from a failure to complete the check. */
export function changeRefused(error: Error): boolean
{
  return error instanceof MemoryRefused || error instanceof MemberAccessRefused ||
    error instanceof AuthorityRefused || isAuthorityChanged(error);
}

/** Confirm that the requester still belongs to the silo before changing a fact. */
async function requireChangeMember(options: MemoryOptions, requester: string, deadline: number): Promise<void>
{
  const membership = await currentMembership(options.store, options.silo, requester,
    undefined, deadline);
  if (!membership.role)
    throw new MemberAccessRefused('Active silo membership required');
}

/** Recheck access without hiding a removal behind a failed dependency. */
export async function confirmChange(options: MemoryOptions, requester: string,
  fresh: WriteAuthority, agent?: AgentChange): Promise<void>
{
  if (!agent)
  {
    await fresh();
    return;
  }
  // Check saved membership before a failed dependency can hide a removal.
  await requireChangeMember(options, requester, fresh.deadline);
  try
  {
    await fresh();
    await agent.confirm();
  }
  catch (error)
  {
    // Preserve a confirmed refusal before another dependency can fail.
    if (error instanceof Error && changeRefused(error))
      throw error;
    // Catch removals saved during the check without repeating permission checks.
    await requireChangeMember(options, requester, fresh.deadline);
    throw error;
  }
}
