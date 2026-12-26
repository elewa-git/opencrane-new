/** @file Select which authority changes can cancel a pending personal key check. */

import { ownershipSubject } from '@opencrane/people/ownership/state';

import type { PersonalKeyReview } from './connection-selection.types.ts';

/** Watch only the streams that granted access, even if a revoked grant has since returned. */
export function connectionPositions(
  grants: ReadonlyMap<string, number>, silo: string, userId: string, serverId: string,
  writing: boolean | PersonalKeyReview,
)
{
  const subjects = [...grants.keys()];
  if (typeof writing === 'boolean')
    return { subjects };

  const earlier = new Map<string, number>();
  for (const subject of subjects)
    earlier.set(subject, writing.authorityHead);
  earlier.set(`member-${userId}`, writing.authorityHead);
  earlier.set(ownershipSubject(silo), writing.authorityHead);
  earlier.set(`mcp-${serverId}`, writing.registrationSequence);
  return { subjects: [...earlier.keys()], earlier };
}
