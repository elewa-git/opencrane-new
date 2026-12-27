/** @file Show a group name only while the member can read that payer. */

import { signal } from '@angular/core';
import { chatGroupSnapshotSchema } from '@opencrane/protocol-chat-participants';
import { ReadFailure, requestChat } from '../requests/chat-session-http';

/** Discard results from an earlier session when the payer changes. */
export class PayingGroupNameStore
{
  private readonly nameValue = signal('');
  /** Keep the label empty until the selected group is readable. */
  readonly name = this.nameValue.asReadonly();
  private request = 0;
  private lastGroupId = '';
  private lastDenied = false;
  private readonly accessLost: () => void;

  /** Let the caller clear the chat when the browser session has ended. */
  constructor(accessLost: () => void)
  {
    this.accessLost = accessLost;
  }

  /** Clear the old name as soon as the paying group or chat access changes. */
  followPayer(groupId: string, denied: boolean): void
  {
    if (groupId === this.lastGroupId && denied === this.lastDenied) {
      return;
    }
    this.lastGroupId = groupId;
    this.lastDenied = denied;
    const request = ++this.request;
    this.nameValue.set('');
    if (!groupId || denied) {
      return;
    }
    void this.read(groupId, request);
  }

  /** Show a checked name only while its group and access period are current. */
  private async read(groupId: string, request: number): Promise<void>
  {
    try {
      const path = `/api/chat/groups/${encodeURIComponent(groupId)}`;
      const group = await requestChat(path, chatGroupSnapshotSchema);
      // Ignore a late name from a previous session or access period.
      if (request !== this.request || group.groupId !== groupId) {
        return;
      }
      this.nameValue.set(group.name.trim());
    } catch (error) {
      if (request !== this.request) {
        return;
      }
      // A reader can have chat access without belonging to the paying group.
      if (error instanceof ReadFailure && error.status === 401) {
        this.accessLost();
      }
    }
  }
}
