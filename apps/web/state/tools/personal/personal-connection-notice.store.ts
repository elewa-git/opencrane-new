/** @file Show when a tool needs a personal connection for this conversation. */

import { signal } from '@angular/core';

import { personalConnectionNeedsSchema } from '@opencrane/protocol/personal-connections';
import type { PersonalConnectionNeed } from '@opencrane/protocol/personal-connections/types';
import { isRecordId } from '@opencrane/protocol-record-ids';

import { RequestProblem } from '../../connection/reads/request-problem.types';

/** Keep each assistant's outstanding connection requests private to this chat. */
export class PersonalConnectionNoticeStore
{
  private readonly visibleNeeds = signal<PersonalConnectionNeed[]>([]);
  private assistantId: string | undefined;
  private request: AbortController | undefined;

  /** Offer only connections required by the current assistant. */
  readonly needs = this.visibleNeeds.asReadonly();

  /** Clear the last assistant's names immediately, even while the new request is in flight. */
  select(assistantId: string): Promise<void>
  {
    this.assistantId = assistantId;
    this.visibleNeeds.set([]);
    return this.refresh();
  }

  /** Keep a cancelled reply from replacing a newer assistant's needs. */
  async refresh(): Promise<void>
  {
    if (this.assistantId === undefined)
      return;

    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    try
    {
      const url = `/api/my/tools/needs?assistantId=${encodeURIComponent(this.assistantId)}`;
      const options: RequestInit = { cache: 'no-store', signal: request.signal };
      const response = await fetch(url, options);
      if (request.signal.aborted)
        return;
      if (!response.ok)
      {
        this.visibleNeeds.set([]);
        return;
      }
      const result = personalConnectionNeedsSchema.safeParse(await response.json());
      if (!request.signal.aborted)
        this.visibleNeeds.set(result.data?.rows ?? []);
    }
    catch (error)
    {
      if (request.signal.aborted)
        return;
      // Response text and connection names can contain private information.
      const cause = error instanceof SyntaxError
        ? RequestProblem.InvalidJson
        : RequestProblem.RequestFailed;
      console.warn('Personal connection notice unavailable', { cause });
      this.visibleNeeds.set([]);
    }
  }

  /** Carry only a validated conversation id back from My tools. */
  toolsLink(serverId: string, conversationId: string): string
  {
    const parameters = new URLSearchParams({ serverId });
    if (isRecordId(conversationId))
      parameters.set('conversation', conversationId);
    return '/account/tools?' + parameters.toString();
  }

  /** Discard private names and prevent a late focus event from fetching them again. */
  close(): void
  {
    this.request?.abort();
    this.assistantId = undefined;
    this.visibleNeeds.set([]);
  }
}
