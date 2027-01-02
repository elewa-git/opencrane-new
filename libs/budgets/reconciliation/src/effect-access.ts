/** @file Confirm that a person may review uncertain charges or decide what one finally cost. */
import { memberAuthorisation } from '@opencrane/authz/members';
import { authorityFence } from '@opencrane/authz-checks/authority';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';
import type { EffectAccessOptions as EffectOptions } from './effect-access.types.ts';

/** Require current admin permission for the list and protect a resolution until it is saved. */
async function authorise(options: EffectOptions, issuer: string, sub: string, write = true) {
  const memberId = await options.feed.memberId(options.silo, issuer, sub);
  if (!memberId) throw new Error('Access changed');
  let fresh: Awaited<ReturnType<typeof authorityFence>> | undefined;
  if (write) {
    fresh = await authorityFence(options.store, performance.now(), [`member-${memberId}`]);
  }
  const auth = memberAuthorisation(options.binding);
  const membership = await currentMembership(options.store, options.silo, memberId, fresh);
  if (!['owner', 'admin'].includes(membership.role)) {
    throw new Error('Access changed');
  }
  for (const row of membership.facts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error('IAM behind');
    }
  }
  const permission = await auth.check(memberId, 'admin');
  if (permission.status === 'unavailable') throw new Error('IAM unavailable');
  if (!permission.allowed) throw new Error('Access changed');
  return { memberId, fresh };
}

/** Check current access after loading a charge or its resolution, even if the read failed. */
async function authoriseRead(options: EffectOptions, issuer: string, sub: string) {
  const memberId = await options.feed.memberId(options.silo, issuer, sub);
  if (!memberId) throw new MemberAccessRefused();
  await readActiveMember(options.store, options.binding, memberId, 'admin');
}

export { authorise, authoriseRead };
