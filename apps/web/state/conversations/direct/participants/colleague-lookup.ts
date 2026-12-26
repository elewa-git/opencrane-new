/** @file Match known colleagues to the member ids recorded in a conversation. */

/** Find the other member of a conversation between two people. */
export function otherParticipant(participantIds: string[], memberId: string): string | undefined
{
  for (const participantId of participantIds) {
    if (participantId !== memberId)
      return participantId;
  }
  return undefined;
}

/** Match an id to a colleague already known to this page. */
export function directColleagueById<T extends { memberId: string }>(
  rows: T[], memberId: string,
): T | undefined
{
  for (const row of rows) {
    if (row.memberId === memberId)
      return row;
  }
  return undefined;
}

/** Remember earlier search results and replace any older name for the same person. */
export function mergeDirectColleagues(
  known: { memberId: string; displayName: string | null }[],
  latest: { memberId: string; displayName: string | null }[],
): { memberId: string; displayName: string | null }[]
{
  const merged = new Map<string, { memberId: string; displayName: string | null }>();
  for (const colleague of known) merged.set(colleague.memberId, colleague);
  for (const colleague of latest) merged.set(colleague.memberId, colleague);
  return Array.from(merged.values());
}
