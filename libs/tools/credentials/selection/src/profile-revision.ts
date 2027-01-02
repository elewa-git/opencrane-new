/** @file Recover the personal account evidence the member saw when choosing a tool profile. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { foldConnection } from '@opencrane/tools-credentials-history/personal';

/** Exclude later replacements and renewals before comparing the chosen account to today's. */
export function profileAtSelection(rows: StoredEvent[], revision: number)
{
  /** Include the event at the chosen position, even if other streams have since advanced. */
  function beforeOrAtChoice(row: StoredEvent)
  {
    return row.sequence <= revision;
  }
  const originalRows = rows.filter(beforeOrAtChoice);
  return foldConnection(originalRows);
}
