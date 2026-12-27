/** @file Check saved closure before offering another command or dismissing a chat. */

import { signal, type Signal } from '@angular/core';
import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import { z } from 'zod';
import type { Colleague } from '../direct/recipients/recipient-picker.types';
import { ConversationStatus } from '../list/conversation-list.types';
import type { PendingClose } from './close-review.types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { checkDirectChange, closeConversation } from '../direct/requests/chat-api';
import { DirectResult } from '../direct/requests/chat-api.types';
import { directColleagueById } from '../direct/participants/colleague-lookup';
import { newDirectCommandId } from '../direct/requests/command-id';
import { utcDateTime } from '../../presentation';

/** Keep a pending close in this tab across a page reload. */
const storageKey = 'opencrane-pending-close';
const participantLabel = 'a participant';
const emptyIdentifier = '';
const closeMissing = 'No record of this close yet. Check status again.';
const closeUnconfirmed = 'The close result is still unknown. Check status again.';
const pendingCloseSchema = z.object({
  conversationId: chatChangeSchema.shape.conversationId,
  body: z.object({ id: chatChangeSchema.shape.commandId }),
});

/** Use a known name without disclosing an unrecognised member id. */
export function closedByName(
  closedBy: string | undefined,
  memberId: string,
  colleagues: Colleague[],
): string
{
  if (!closedBy)
    return participantLabel;
  if (closedBy === memberId)
    return 'you';
  const person = directColleagueById(colleagues, closedBy);
  return person?.displayName || participantLabel;
}

/** Restore only the pair of ids needed to check a result. Ignore unreadable tab data. */
function _savedPending(): PendingClose | undefined
{
  try
  {
    const saved = sessionStorage.getItem(storageKey);
    if (!saved)
      return undefined;
    const parsed = pendingCloseSchema.safeParse(JSON.parse(saved));
    return parsed.data;
  }
  catch
  {
    return undefined;
  }
}

/** Match the event used for the close notice in a transcript. */
function _isClose(row: ChatRow): boolean
{
  return row.type === ConversationEvent.Closed;
}

/** Send one close after review and let the member check its receipt after a lost reply. */
export class CloseReviewStore
{
  private readonly noticeValue = signal('');
  private readonly checkingValue = signal(false);
  private readonly sendingValue = signal(false);
  private readonly confirmedId = signal('');
  private pending = _savedPending();
  private reviewed: ChatConversation | undefined;
  private revision = 0;
  private readonly refresh: () => Promise<void>;
  private readonly denied: () => void;
  private readonly fetcher: typeof fetch;

  /** Tell the member when the result needs checking. */
  readonly notice = this.noticeValue.asReadonly();
  /** Prevent simultaneous status checks. */
  readonly checking = this.checkingValue.asReadonly();
  /** Keep the confirmation disabled until the close has a reply. */
  readonly sending = this.sendingValue.asReadonly();
  /** Label the person who closed the conversation. */
  readonly closedByName = closedByName;
  /** Show the recorded time in UTC. */
  readonly closedAt = utcDateTime;

  /** Let the host reload authorised history or clear it on refusal. */
  constructor(
    refresh: () => Promise<void>,
    denied: () => void,
    fetcher: typeof fetch = fetch,
  )
  {
    this.refresh = refresh;
    this.denied = denied;
    this.fetcher = fetcher;
    if (this.pending)
      this.noticeValue.set('The close result is unknown. Check status.');
  }

  /** Offer a status check while the original close remains unresolved. */
  pendingId(): string
  {
    return this.pending?.body.id ?? emptyIdentifier;
  }

  /** Require permission from the current row and no earlier unresolved close. */
  mayOpen(row: ChatConversation | undefined): boolean
  {
    return Boolean(row?.canClose && row.status !== ConversationStatus.Closed
      && row.conversationId !== this.confirmedId() && !this.pending);
  }

  /** Keep the exact conversation the member reviewed until confirmation. */
  open(row: ChatConversation | undefined): boolean
  {
    if (!this.mayOpen(row))
      return false;
    this.reviewed = row;
    return true;
  }

  /** Discard an unsent review without losing the id of a submitted close. */
  cancel(): void
  {
    if (!this.sending() && !this.pending)
      this.reviewed = undefined;
  }

  /** Remember the command before sending and ignore replies from an earlier review. */
  async confirm(): Promise<void>
  {
    const row = this.reviewed;
    if (!row || this.pending || this.sending())
      return;
    this.sendingValue.set(true);
    const pending = {
      conversationId: row.conversationId,
      body: { id: newDirectCommandId('close') },
    };
    this.pending = pending;
    sessionStorage.setItem(storageKey, JSON.stringify(pending));
    const revision = this.revision;
    const result = await closeConversation(row.conversationId, pending.body,
      new AbortController().signal, this.fetcher);
    if (revision !== this.revision || this.pending !== pending)
      return;
    this.sendingValue.set(false);
    if (result.kind === DirectResult.AccessChanged)
    {
      this.clear();
      this.denied();
      return;
    }
    if (result.kind === DirectResult.Conflict)
    {
      this.clear();
      await this.refresh();
      this.noticeValue.set('This conversation changed. Review its current state.');
      return;
    }
    if (result.kind === DirectResult.Invalid)
    {
      this.clear();
      this.noticeValue.set('This conversation could not be closed.');
      return;
    }
    if (result.kind !== DirectResult.Ok)
    {
      this.noticeValue.set('The reply may have been lost. Check status before closing again.');
      return;
    }
    await this.finishConfirmed(pending);
  }

  /** Read the original command and accept a close only for the matching conversation. */
  async checkStatus(): Promise<void>
  {
    const pending = this.pending;
    if (!pending || this.checking() || this.sending())
      return;
    this.checkingValue.set(true);
    const revision = this.revision;
    const result = await checkDirectChange(pending.conversationId, pending.body.id,
      new AbortController().signal, this.fetcher);
    if (revision !== this.revision || this.pending !== pending)
      return;
    this.checkingValue.set(false);
    if (result.kind === DirectResult.AccessChanged)
    {
      this.clear();
      this.denied();
      return;
    }
    if (result.kind === DirectResult.Conflict)
    {
      this.clear();
      await this.refresh();
      this.noticeValue.set('This conversation changed. Review its current state.');
      return;
    }
    if (result.kind === DirectResult.Ok && result.value.type === ConversationEvent.Closed
      && result.value.commandId === pending.body.id
      && result.value.conversationId === pending.conversationId)
    {
      await this.finishConfirmed(pending);
      return;
    }
    this.noticeValue.set(result.kind === DirectResult.NotFound
      ? closeMissing
      : closeUnconfirmed);
  }

  /** Closing a parent leaves its child conversations open. */
  isClosed(row: ChatConversation | undefined, rows: ChatRow[]): boolean
  {
    if (!row)
      return false;
    if (row.status === ConversationStatus.Closed || row.conversationId === this.confirmedId())
      return true;
    for (const event of rows)
    {
      if (_isClose(event) && event.data['conversationId'] === row.conversationId)
        return true;
    }
    return false;
  }

  /** Read the first recorded close to show who closed the conversation and when. */
  firstClose(rows: ChatRow[]): ChatRow | undefined
  {
    return rows.find(_isClose);
  }

  /** Keep the closed state visible while the page reloads the saved conversation. */
  private async finishConfirmed(pending: PendingClose): Promise<void>
  {
    if (this.pending !== pending)
      return;
    this.clear();
    this.confirmedId.set(pending.conversationId);
    this.noticeValue.set('Conversation closed. Its saved history remains available.');
    await this.refresh();
  }

  /** Forget private data and prevent any outstanding reply from restoring it. */
  clear(): void
  {
    this.revision += 1;
    this.pending = undefined;
    this.reviewed = undefined;
    this.confirmedId.set('');
    sessionStorage.removeItem(storageKey);
    this.noticeValue.set('');
    this.checkingValue.set(false);
    this.sendingValue.set(false);
  }
}

/** Keep the dialog open only for this view. A pending command belongs to the conversation. */
export class CloseDialogStore
{
  private readonly review: Signal<CloseReviewStore>;
  private readonly row: Signal<ChatConversation | undefined>;
  private readonly closed: Signal<boolean>;
  private readonly openedValue = signal(false);

  /** The host controls focus while the dialog is visible. */
  readonly opened = this.openedValue.asReadonly();

  /** Read the current inputs when the member acts or a reply arrives. */
  constructor(
    review: Signal<CloseReviewStore>,
    row: Signal<ChatConversation | undefined>,
    closed: Signal<boolean>,
  )
  {
    this.review = review;
    this.row = row;
    this.closed = closed;
  }

  /** Require both the current transcript and the server row to allow closing. */
  open(): void
  {
    if (this.closed())
      return;
    const review = this.review();
    if (review.open(this.row()))
      this.openedValue.set(true);
  }

  /** Hide the dialog even if a submitted command still needs a status check. */
  cancel(): void
  {
    const review = this.review();
    review.cancel();
    this.openedValue.set(false);
  }

  /** Keep the status check visible after an uncertain reply. */
  async confirm(): Promise<void>
  {
    const activeReview = this.review();
    await activeReview.confirm();
    const currentReview = this.review();
    if (!currentReview.pendingId())
      this.openedValue.set(false);
  }
}
