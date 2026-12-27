/** @file Recognise a saved delivery before Server sends an upload to a Computer again. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { fileDeliveredDataSchema } from '@opencrane/events-files';
import { FileEventType } from '@opencrane/events-files/names';

/** Check the current chat in order. Stop on the first match or an invalid delivery receipt. */
export function alreadyDelivered(
  rows: readonly StoredEvent[],
  fileId: string,
  computerId: string,
): boolean
{
  for (const row of rows)
  {
    if (row.event.type !== FileEventType.Delivered)
      continue;
    const delivery = fileDeliveredDataSchema.parse(row.event.data);
    if (delivery.fileId === fileId && delivery.computerId === computerId)
      return true;
  }
  return false;
}
