import { MemberAccessRefused }
  from '@opencrane/people';
import { currentMembership } from '@opencrane/people';
import { isAuthorityChanged, AuthorityRefused } from '@opencrane/authz';
import type { StoredEvent } from '@opencrane/event-store';
import { MemoryRefused, type MemoryOptions } from '@opencrane/memory';

export type WriteAuthority = (() => Promise<unknown>) & { deadline: number };
export type AgentChange = { rows: StoredEvent[]; checkAccess: WriteAuthority;
  confirm: () => Promise<unknown>; conversation: string; turn: string; requestId: string };

/** Keep a confirmed denial distinct from a failure to complete the check. */
export function changeRefused(error: unknown): error is Error {
  return error instanceof MemoryRefused || error instanceof MemberAccessRefused ||
    error instanceof AuthorityRefused || isAuthorityChanged(error);
}
/** Confirm that the requester still belongs to the silo before changing a fact. */
async function requireChangeMember(options: MemoryOptions, requester: string, deadline: number) {
  const membership = await currentMembership(options.store, options.silo, requester,
    undefined, deadline);
  if (!membership.role) {
    throw new MemberAccessRefused('Active silo membership required');
  }
}
/** Recheck access without hiding a removal behind a failed dependency. */
export async function confirmChange(options: MemoryOptions, requester: string,
  fresh: WriteAuthority, agent?: AgentChange) {
  if (!agent) {
    await fresh();
    return;
  }
  // Check saved membership before a failed dependency can hide a removal.
  await requireChangeMember(options, requester, fresh.deadline);
  try {
    await fresh();
    await agent.confirm();
  } catch (error) {
    // Preserve a confirmed refusal before another dependency can fail.
    if (changeRefused(error)) {
      throw error;
    }
    // Catch removals saved during the check without repeating permission checks.
    await requireChangeMember(options, requester, fresh.deadline);
    throw error;
  }
}
