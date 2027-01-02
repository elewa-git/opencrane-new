/** @file Combine pending and saved rows for the active assistant conversation. */

import { signal } from '@angular/core';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';

import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import type { PendingChatMessage } from '../requests/pending-message.types';

/** Display temporary messages with no saved position after the confirmed ones. */
function transcriptOrder(left: ChatRow, right: ChatRow): number
{
  const leftPosition = left.position || Infinity;
  const rightPosition = right.position || Infinity;
  return leftPosition - rightPosition;
}

/** Keep live messages received during a page load and replace each pending id only once. */
export class TranscriptStore
{
  private readonly visibleRows = signal<ChatRow[]>([]);

  /** Share the rows with the transcript, upload checks and read marker. */
  readonly rows = this.visibleRows.asReadonly();

  /** Replace the transcript after a fresh read or clear it when the member leaves. */
  replace(rows: ChatRow[]): void
  {
    this.visibleRows.set(rows);
  }

  /** Keep live rows that arrived while the earlier page was loading. */
  prepend(earlier: ChatRow[]): void
  {
    this.visibleRows.set([...earlier, ...this.rows()]);
  }

  /** Show the submitted text until the saved event with the same id arrives. */
  submitted(command: PendingChatMessage, authorId: string): void
  {
    const rows = this.rows();
    for (const row of rows)
    {
      if (row.id === command.id)
        return;
    }
    const pending: ChatRow = {
      id: command.id,
      position: 0,
      type: ConversationEvent.Posted,
      time: new Date().toISOString(),
      data: { text: command.text, authorId, attachmentIds: command.attachmentIds },
    };
    this.visibleRows.set([...rows, pending]);
  }

  /** Merge a saved message with any copy that appeared while its receipt was pending. */
  confirm(row: ChatRow): void
  {
    /** Replace only the pending message with this saved id. */
    function keepOtherRows(existing: ChatRow): boolean
    {
      return existing.id !== row.id;
    }
    /** Place the confirmed row at its saved position without changing the previous page. */
    function addSavedRow(rows: ChatRow[]): ChatRow[]
    {
      const retained = rows.filter(keepOtherRows);
      retained.push(row);
      return retained.sort(transcriptOrder);
    }
    this.visibleRows.update(addSavedRow);
  }
}
