/** @file Review who can see an assistant’s reply to a message in a group chat. */

import { signal } from '@angular/core';
import { z } from 'zod';
import { chatGroupSnapshotSchema } from '@opencrane/protocol-chat-participants';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import {
  ChildRequestState,
  childRequestStatusSchema,
  childReviewResponseSchema,
  staleChildReviewSchema,
} from '@opencrane/protocol-conversations-children';
import { sessionAssistantListSchema } from '@opencrane/protocol-agents-shared';
import type { SessionAssistant } from '@opencrane/protocol-agents-shared/types';
import { currentMemberName } from '../../../presentation';
import { ConversationMode } from '../../list/conversation-list.types';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { ParticipantEvent } from '../updates/direct-update.types';
import { directColleagueById } from '../participants/colleague-lookup';
import type { Colleague } from '../recipients/recipient-picker.types';
import {
  ChildAssistantState, type PendingChild, type ReviewedChild,
} from './child-review.types';
import {
  assistantListPath, eligibleSessionAssistant,
} from '../../shared/session-assistants';

const unnamedParticipant = 'Participant';
const unnamedAssistant = 'Shared assistant';
const noAssistant = '';

/** Keep the original request references in this tab while the result is uncertain. */
const pendingKey = 'opencrane-child-request';
const pendingSchema = z.object({
  memberId: z.string(), conversationId: z.string(), sourceMessageId: z.string(), requestId: z.string(),
});

/** Restore only request references. Ignore unreadable data or unavailable tab storage. */
function savedPending(): PendingChild | undefined
{
  try
  {
    const saved = sessionStorage.getItem(pendingKey);
    if (!saved)
      return undefined;
    return pendingSchema.safeParse(JSON.parse(saved)).data;
  }
  catch
  {
    return undefined;
  }
}

/** Check a saved group message, its audience and the payer before starting a child thread. */
export class ChildReviewStore
{
  private readonly assistantsValue = signal<SessionAssistant[]>([]);
  private readonly assistantStateValue = signal<ChildAssistantState>(ChildAssistantState.Loading);
  private readonly selectedAssistantValue = signal('');
  private readonly sourceValue = signal<ChatRow | undefined>(undefined);
  private readonly reviewValue = signal<ReviewedChild | undefined>(undefined);
  private readonly audienceValue = signal<string[]>([]);
  private readonly payingGroupNameValue = signal('');
  private sourceAudience: string[] = [];
  private readonly noticeValue = signal('');
  private readonly busyValue = signal(false);
  private readonly pendingValue = signal<PendingChild | undefined>(savedPending());
  private request: AbortController | undefined;
  // Ignore replies from an older chat after the current view or access changes.
  private generation = 0;
  private memberName = currentMemberName;
  private readonly accessChanged: () => void;
  private readonly clearOpener: () => void;

  /** Offer the member only eligible shared assistants. */
  readonly assistants = this.assistantsValue.asReadonly();
  /** Distinguish an empty assistant list from a failed request. */
  readonly assistantState = this.assistantStateValue.asReadonly();
  /** Identify the choice to include in the next review. */
  readonly selectedAssistant = this.selectedAssistantValue.asReadonly();
  /** Keep the selected message visible during review. */
  readonly source = this.sourceValue.asReadonly();
  /** Allow confirmation only after the server has checked the choices. */
  readonly review = this.reviewValue.asReadonly();
  /** List the members proposed for this request. */
  readonly audience = this.audienceValue.asReadonly();
  /** Show the payer name only after a matching group lookup. */
  readonly payingGroupName = this.payingGroupNameValue.asReadonly();
  /** Explain the latest review or start result. */
  readonly notice = this.noticeValue.asReadonly();
  /** Prevent simultaneous review and start requests. */
  readonly busy = this.busyValue.asReadonly();
  /** Expose only the references needed to check a saved request. */
  readonly pending = this.pendingValue.asReadonly();

  /** Let the page clear private conversation state when access ends. */
  constructor(accessChanged: () => void, clearOpener: () => void)
  {
    this.clearOpener = clearOpener;
    this.accessChanged = accessChanged;
  }

  /** Keep a pending request only for the member who made it. */
  setMember(memberId: string, name: string | null | undefined): void
  {
    this.memberName = name ?? currentMemberName;
    const pending = this.pending();
    if (pending && pending.memberId !== memberId)
    {
      this.pendingValue.set(undefined);
      sessionStorage.removeItem(pendingKey);
    }
  }

  /** Display a known assistant name without exposing an id as a fallback. */
  assistantName(assistantId: string): string
  {
    for (const assistant of this.assistants())
    {
      if (assistant.assistantId === assistantId)
        return assistant.name?.trim() || unnamedAssistant;
    }
    return unnamedAssistant;
  }

  /** Name the checked audience in order, including the member who asked. */
  audienceNames(participantIds: string[], memberId: string,
    colleagues: Colleague[]): string
  {
    const names: string[] = [];
    for (const participantId of participantIds)
    {
      if (participantId === memberId)
      {
        names.push(this.memberName);
        continue;
      }
      const person = directColleagueById(colleagues, participantId);
      names.push(person?.displayName?.trim() || unnamedParticipant);
    }
    return names.join(', ');
  }

  /** Offer shared assistants only in a group conversation. */
  async loadForConversation(conversation: ChatConversation): Promise<void>
  {
    if (conversation.mode === ConversationMode.Group)
      await this.loadAssistants(conversation.conversationId);
  }

  /** Stop earlier reads before switching conversations, keeping any pending request. */
  reset(): void
  {
    this.generation += 1;
    this.request?.abort();
    this.assistantsValue.set([]);
    this.assistantStateValue.set(ChildAssistantState.Loading);
    this.selectedAssistantValue.set('');
    this.sourceValue.set(undefined);
    this.reviewValue.set(undefined);
    this.audienceValue.set([]);
    this.sourceAudience = [];
    this.payingGroupNameValue.set('');
    this.noticeValue.set('');
    this.busyValue.set(false);
    this.clearOpener();
  }

  /** Forget the member and pending request when permission ends. */
  clearAccess(): void
  {
    this.reset();
    this.memberName = currentMemberName;
    this.pendingValue.set(undefined);
    sessionStorage.removeItem(pendingKey);
  }

  /** Check current access and resume a pending request only for this group. */
  async loadAssistants(conversationId: string): Promise<void>
  {
    const generation = ++this.generation;
    this.request?.abort();
    this.request = new AbortController();
    this.assistantStateValue.set(ChildAssistantState.Loading);
    try
    {
      const response = await fetch(assistantListPath, {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (generation !== this.generation)
        return;
      if (response.status === 401 || response.status === 403)
      {
        this.accessChanged();
        return;
      }
      if (!response.ok)
        throw new Error('Assistant list unavailable');
      const parsed = sessionAssistantListSchema.parse(await response.json());
      if (generation !== this.generation)
        return;
      const eligible = parsed.rows.filter(eligibleSessionAssistant);
      this.assistantsValue.set(eligible);
      this.assistantStateValue.set(ChildAssistantState.Ready);
      this.selectedAssistantValue.set(eligible[0]?.assistantId ?? noAssistant);
      const pending = this.pending();
      if (pending?.conversationId === conversationId)
        await this.checkStatus(conversationId);
    }
    catch
    {
      if (generation === this.generation)
      {
        this.assistantsValue.set([]);
        this.assistantStateValue.set(ChildAssistantState.Failed);
      }
    }
  }

  /** Offer review only for the member’s own group message with an assistant available. */
  canOpen(row: ChatRow, conversation: ChatConversation | undefined, memberId: string): boolean
  {
    if (conversation?.mode !== ConversationMode.Group || row.type !== ConversationEvent.Posted)
      return false;
    if (row.data['authorId'] !== memberId || this.assistants().length === 0)
      return false;
    return !this.pending();
  }

  /** Remember which message and audience the member chose before requesting a review. */
  async open(row: ChatRow, conversation: ChatConversation, history: ChatRow[],
    rememberOpener: () => void): Promise<void>
  {
    if (this.busy() || conversation.mode !== ConversationMode.Group)
      return;
    rememberOpener();
    this.sourceValue.set(row);
    this.noticeValue.set('');
    this.sourceAudience = audienceAtSource(row, conversation, history);
    this.audienceValue.set([...this.sourceAudience]);
    await this.requestReview(conversation);
  }

  /** Cancel outstanding reads unless a start is still awaiting its first reply. */
  close(): void
  {
    if (this.busy() && this.pending() && this.source())
      return;
    this.generation += 1;
    this.request?.abort();
    this.sourceValue.set(undefined);
    this.reviewValue.set(undefined);
    if (!this.pending())
      this.noticeValue.set('');
    this.busyValue.set(false);
    this.clearOpener();
  }

  /** Replace the selected assistant before asking for a new signed review. */
  selectAssistant(assistantId: string, conversation: ChatConversation): Promise<void>
  {
    this.selectedAssistantValue.set(assistantId);
    return this.requestReview(conversation);
  }

  /** Request a fresh review whenever the member changes who can see the work. */
  async chooseAudience(conversation: ChatConversation, memberId: string, onlyMe: boolean):
    Promise<void>
  {
    if (conversation.mode !== ConversationMode.Group)
      return;
    this.audienceValue.set(onlyMe ? [memberId] : [...this.sourceAudience]);
    this.reviewValue.set(undefined);
    await this.requestReview(conversation);
  }

  /** Use a new id and show only the reply matching the current selection. */
  async requestReview(conversation: ChatConversation): Promise<void>
  {
    const source = this.source();
    const assistantId = this.selectedAssistant();
    if (!source || !assistantId || this.busy())
      return;
    const generation = ++this.generation;
    this.request?.abort();
    this.request = new AbortController();
    this.busyValue.set(true);
    this.reviewValue.set(undefined);
    this.noticeValue.set('Checking this request…');
    const body = { requestId: crypto.randomUUID(), sourceMessageId: source.id,
      assistantId, participantIds: this.audience() };
    try
    {
      const response = await fetch(childUrl(conversation.conversationId, 'child-review'), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: this.request.signal,
      });
      if (generation !== this.generation)
        return;
      if (response.status === 401 || response.status === 403)
      {
        this.accessChanged();
        return;
      }
      if (!response.ok)
        throw new Error('Review unavailable');
      const review = childReviewResponseSchema.parse(await response.json());
      if (generation !== this.generation)
        return;
      this.checkReviewBinding(review, source.id, body.requestId, assistantId);
      this.reviewValue.set(review);
      this.noticeValue.set('');
      void this.loadPayingGroupName(review.payingGroupId, generation);
    }
    catch
    {
      if (generation === this.generation)
        this.noticeValue.set('Review unavailable. Try again.');
    }
    finally
    {
      if (generation === this.generation)
        this.busyValue.set(false);
    }
  }

  /** Show the payer name only if the group and the current review still match. */
  private async loadPayingGroupName(groupId: string, generation: number): Promise<void>
  {
    this.payingGroupNameValue.set('');
    try
    {
      const response = await fetch(`/api/chat/groups/${encodeURIComponent(groupId)}`, {
        headers: { accept: 'application/json' }, signal: this.request?.signal ?? null,
      });
      if (!response.ok)
        return;
      const group = chatGroupSnapshotSchema.parse(await response.json());
      if (generation !== this.generation || group.groupId !== groupId)
        return;
      this.payingGroupNameValue.set(group.name.trim());
    }
    catch
    {
      // Keep a neutral label when the checked group name cannot be read.
    }
  }

  /** Refuse a review for a different message, request or assistant. */
  private checkReviewBinding(review: ReviewedChild, sourceMessageId: string,
    requestId: string, assistantId: string): void
  {
    if (review.sourceMessageId !== sourceMessageId || review.requestId !== requestId ||
        review.assistantId !== assistantId)
      throw new Error('Review mismatch');
  }

  /** Save the request id before submitting so a lost reply never requires another start. */
  async start(conversation: ChatConversation, memberId: string): Promise<void>
  {
    if (conversation.mode !== ConversationMode.Group)
      return;
    const conversationId = conversation.conversationId;
    const review = this.review();
    if (!review || this.busy() || this.pending())
      return;
    if (review.expiresAt <= Date.now())
    {
      this.reviewValue.set(undefined);
      this.resetChoices();
      this.noticeValue.set('This review expired. Review the request again.');
      return;
    }
    const source = this.source();
    if (!source || source.id !== review.sourceMessageId)
      return;
    const pending = { memberId, conversationId,
      sourceMessageId: source.id, requestId: review.requestId };
    this.pendingValue.set(pending);
    sessionStorage.setItem(pendingKey, JSON.stringify(pending));
    this.busyValue.set(true);
    this.noticeValue.set('Starting the child thread…');
    const generation = ++this.generation;
    try
    {
      const response = await fetch(childUrl(conversationId, 'children'), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: review.requestId, sourceMessageId: source.id,
          review: review.review }),
      });
      if (generation !== this.generation)
        return;
      const queued = await this.handleStartResponse(response, pending, generation);
      if (!queued || generation !== this.generation)
        return;
      this.sourceValue.set(undefined);
      this.reviewValue.set(undefined);
      this.noticeValue.set('Child thread queued. Check status for updates.');
    }
    catch
    {
      if (generation === this.generation)
      {
        this.sourceValue.set(undefined);
        this.reviewValue.set(undefined);
        this.noticeValue.set('Start not confirmed. Check the same request status.');
      }
    }
    finally
    {
      if (generation === this.generation)
        this.busyValue.set(false);
    }
  }

  /** Return to the original audience and first assistant after expiry or changed access. */
  private resetChoices(): void
  {
    this.audienceValue.set([...this.sourceAudience]);
    this.selectedAssistantValue.set(this.assistants()[0]?.assistantId ?? noAssistant);
  }

  /** Distinguish an expired permission check from a start that may have succeeded. */
  private async handleStartResponse(response: Response, pending: PendingChild, generation: number):
    Promise<boolean>
  {
    if (response.status === 401 || response.status === 403)
    {
      this.accessChanged();
      return false;
    }
    if (response.status === 409)
    {
      const stale = staleChildReviewSchema.safeParse(await response.json());
      if (generation !== this.generation)
        return false;
      if (stale.success)
      {
        this.pendingValue.set(undefined);
        sessionStorage.removeItem(pendingKey);
        this.reviewValue.set(undefined);
        this.resetChoices();
        this.noticeValue.set('Access changed. Review the request again.');
        return false;
      }
    }
    if (!response.ok)
      throw new Error('Start status unavailable');
    const result = childRequestStatusSchema.parse(await response.json());
    if (generation !== this.generation)
      return false;
    if (result.state !== ChildRequestState.Queued || result.requestId !== pending.requestId)
    {
      throw new Error('Start status unavailable');
    }
    return true;
  }

  /** Look up the original request without submitting the reviewed work again. */
  async checkStatus(conversationId: string): Promise<void>
  {
    const pending = this.pending();
    if (!pending || pending.conversationId !== conversationId || this.busy())
      return;
    this.busyValue.set(true);
    const generation = this.generation;
    try
    {
      const response = await fetch(childUrl(conversationId,
        `children/${encodeURIComponent(pending.requestId)}`),
        {
        headers: { accept: 'application/json' },
      });
      if (generation !== this.generation)
        return;
      if (response.status === 401 || response.status === 403)
      {
        this.accessChanged();
        return;
      }
      if (!response.ok)
        throw new Error('Status unavailable');
      const status = childRequestStatusSchema.parse(await response.json());
      if (generation !== this.generation)
        return;
      if (status.state === ChildRequestState.Queued)
        this.noticeValue.set('Child thread queued.');
      else if (status.state === ChildRequestState.Failed)
        this.noticeValue.set('The child thread could not start.');
      else
        this.noticeValue.set('Start not confirmed. Check the same request status.');
    }
    catch
    {
      if (generation === this.generation)
        this.noticeValue.set('Status unavailable. Try again.');
    }
    finally
    {
      if (generation === this.generation)
        this.busyValue.set(false);
    }
  }
}

/** Exclude people who joined or rejoined after the source message. */
function audienceAtSource(source: ChatRow, conversation: ChatConversation,
  history: ChatRow[]): string[]
{
  if (conversation.mode !== ConversationMode.Group)
    return [];
  const joinedLater = new Set<string>();
  for (const row of history)
  {
    if (row.type !== ParticipantEvent.Added || row.position <= source.position)
      continue;
    if (typeof row.data['participantId'] === 'string')
      joinedLater.add(row.data['participantId']);
  }
  // A later join, including a rejoin, cannot read the source message.
  const audience: string[] = [];
  for (const participantId of conversation.participantIds)
  {
    if (!joinedLater.has(participantId))
      audience.push(participantId);
  }
  return audience;
}

/** Keep the request under the selected parent conversation. */
function childUrl(conversationId: string, suffix: string): string
{
  return `/api/conversations/${encodeURIComponent(conversationId)}/${suffix}`;
}
