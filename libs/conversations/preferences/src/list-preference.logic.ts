/** @file Give the chat list a complete set of choices, even for a member who has saved none. */
import type { ListState } from '@opencrane/projections-conversations-preferences/types';

import { listState } from './preference.validators.ts';

/** Supply the initial choices when this period of membership has no saved preferences. */
export function listPreference(joinEventId: string, value: ListState | null)
{
  const state = listState.parse(value);
  return {
    joinEventId,
    archived: state?.archived ?? false,
    archivePosition: state?.archivePosition ?? 0,
    throughPosition: state?.throughPosition ?? 0,
    throughEventId: state?.throughEventId,
  };
}
