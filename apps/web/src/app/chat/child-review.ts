import { signal } from '@angular/core';
import { z } from 'zod';
import {
  chatGroupSnapshotSchema, childRequestStatusSchema, childReviewResponseSchema,
  sessionAssistantListSchema, staleChildReviewSchema,
  type ChatConversation, type ChatRow, type SessionAssistant,
} from '@opencrane/protocol';
import type { Colleague } from '../../../state/conversations/recipient-picker.types';
import {
  ChildRequestState, type PendingChild, type ReviewedChild,
} from '../../../state/conversations/direct/child-review.types';
import {
  assistantListPath, eligibleSessionAssistant,
} from '../../../state/conversations/session-assistants';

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
export class ChildReview {
  readonly assistants = signal<SessionAssistant[]>([]);
  readonly assistantState = signal<'loading' | 'ready' | 'failed'>('loading');
  readonly selectedAssistant = signal('');
  readonly source = signal<ChatRow | undefined>(undefined);
  readonly review = signal<ReviewedChild | undefined>(undefined);
  readonly audience = signal<string[]>([]);
  readonly payingGroupName = signal('');
  private sourceAudience: string[] = [];
  readonly notice = signal('');
  readonly busy = signal(false);
  readonly pending = signal<PendingChild | undefined>(savedPending());
  private request: AbortController | undefined;
  // Ignore replies from an older chat after the current view or access changes.
  private generation = 0;
  readonly opener = signal<HTMLButtonElement | undefined>(undefined);
  private memberName = 'You';
  private readonly accessChanged: () => void;

  /** Let the page clear private conversation state when access ends. */
  constructor(accessChanged: () => void) {
    this.accessChanged = accessChanged;
  }

  /** Keep a pending request only for the member who made it. */
  setMember(memberId: string, name: string | null | undefined): void {
    this.memberName = name ?? 'You';
    const pending = this.pending();
    if (pending && pending.memberId !== memberId) {
      this.pending.set(undefined);
      sessionStorage.removeItem(pendingKey);
    }
  }

  /** Display a known assistant name without exposing an id as a fallback. */
  assistantName(assistantId: string): string {
    const assistant = this.assistants().find(candidate => candidate.assistantId === assistantId);
    return assistant?.name?.trim() || 'Shared assistant';
  }

  /** Name the checked audience in order, including the member who asked. */
  audienceNames(participantIds: string[], memberId: string,
    colleagues: Colleague[]): string {
    const names: string[] = [];
    for (const participantId of participantIds) {
      if (participantId === memberId) {
        names.push(this.memberName);
        continue;
      }
      const person = colleagues.find(candidate => candidate.memberId === participantId);
      names.push(person?.displayName?.trim() || 'Participant');
    }
    return names.join(', ');
  }

  /** Offer shared assistants only in a group conversation. */
  async loadForConversation(conversation: ChatConversation): Promise<void> {
    if (conversation.mode === 'group') await this.loadAssistants(conversation.conversationId);
  }

  /** Stop earlier reads before switching conversations, keeping any pending request. */
  reset(): void {
    this.generation += 1;
    this.request?.abort();
    this.assistants.set([]);
    this.assistantState.set('loading');
    this.selectedAssistant.set('');
    this.source.set(undefined);
    this.review.set(undefined);
    this.audience.set([]);
    this.sourceAudience = [];
    this.payingGroupName.set('');
    this.notice.set('');
    this.busy.set(false);
    this.opener.set(undefined);
  }

  /** Forget the member and pending request when permission ends. */
  clearAccess(): void {
    this.reset();
    this.memberName = 'You';
    this.pending.set(undefined);
    sessionStorage.removeItem(pendingKey);
  }

  /** Check current access and resume a pending request only for this group. */
  async loadAssistants(conversationId: string): Promise<void> {
    const generation = ++this.generation;
    this.request?.abort();
    this.request = new AbortController();
    this.assistantState.set('loading');
    try {
      const response = await fetch(assistantListPath, {
        headers: { accept: 'application/json' }, signal: this.request.signal,
      });
      if (generation !== this.generation) return;
      if (response.status === 401 || response.status === 403) {
        this.accessChanged();
        return;
      }
      if (!response.ok) throw new Error('Assistant list unavailable');
      const parsed = sessionAssistantListSchema.parse(await response.json());
      if (generation !== this.generation) return;
      const eligible = parsed.rows.filter(eligibleSessionAssistant);
      this.assistants.set(eligible);
      this.assistantState.set('ready');
      this.selectedAssistant.set(eligible[0]?.assistantId ?? '');
      const pending = this.pending();
      if (pending?.conversationId === conversationId) await this.checkStatus(conversationId);
    } catch {
      if (generation === this.generation) {
        this.assistants.set([]);
        this.assistantState.set('failed');
      }
    }
  }

  /** Offer review only for the member’s own group message with an assistant available. */
  canOpen(row: ChatRow, conversation: ChatConversation | undefined, memberId: string): boolean {
    if (conversation?.mode !== 'group' || row.type !== 'message.posted') return false;
    if (row.data['authorId'] !== memberId || this.assistants().length === 0) return false;
    return !this.pending();
  }

  /** Remember which message and audience the member chose before requesting a review. */
  async open(row: ChatRow, conversation: ChatConversation, history: ChatRow[],
    action: EventTarget | null): Promise<void> {
    if (!(action instanceof HTMLButtonElement) || this.busy() ||
        conversation.mode !== 'group') return;
    this.opener.set(action);
    this.source.set(row);
    this.notice.set('');
    this.sourceAudience = audienceAtSource(row, conversation, history);
    this.audience.set([...this.sourceAudience]);
    await this.requestReview(conversation);
  }

  /** Cancel outstanding reads unless a start is still awaiting its first reply. */
  close(): void {
    if (this.busy() && this.pending() && this.source()) return;
    this.generation += 1;
    this.request?.abort();
    this.source.set(undefined);
    this.review.set(undefined);
    if (!this.pending()) this.notice.set('');
    this.busy.set(false);
    this.opener.set(undefined);
  }

  /** Request a fresh review whenever the member changes who can see the work. */
  async chooseAudience(conversation: ChatConversation, memberId: string, onlyMe: boolean):
    Promise<void> {
    if (conversation.mode !== 'group') return;
    this.audience.set(onlyMe ? [memberId] : [...this.sourceAudience]);
    this.review.set(undefined);
    await this.requestReview(conversation);
  }

  /** Use a new id and show only the reply matching the current selection. */
  async requestReview(conversation: ChatConversation): Promise<void> {
    const source = this.source();
    const assistantId = this.selectedAssistant();
    if (!source || !assistantId || this.busy()) return;
    const generation = ++this.generation;
    this.request?.abort();
    this.request = new AbortController();
    this.busy.set(true);
    this.review.set(undefined);
    this.notice.set('Checking this request…');
    const body = { requestId: crypto.randomUUID(), sourceMessageId: source.id,
      assistantId, participantIds: this.audience() };
    try {
      const response = await fetch(childUrl(conversation.conversationId, 'child-review'), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: this.request.signal,
      });
      if (generation !== this.generation) return;
      if (response.status === 401 || response.status === 403) {
        this.accessChanged();
        return;
      }
      if (!response.ok) throw new Error('Review unavailable');
      const review = childReviewResponseSchema.parse(await response.json());
      if (generation !== this.generation) return;
      this.checkReviewBinding(review, source.id, body.requestId, assistantId);
      this.review.set(review);
      this.notice.set('');
      void this.loadPayingGroupName(review.payingGroupId, generation);
    } catch {
      if (generation === this.generation) this.notice.set('Review unavailable. Try again.');
    } finally {
      if (generation === this.generation) this.busy.set(false);
    }
  }

  /** Show the payer name only if the group and the current review still match. */
  private async loadPayingGroupName(groupId: string, generation: number): Promise<void> {
    this.payingGroupName.set('');
    try {
      const response = await fetch(`/api/chat/groups/${encodeURIComponent(groupId)}`, {
        headers: { accept: 'application/json' }, signal: this.request?.signal ?? null,
      });
      if (!response.ok) return;
      const group = chatGroupSnapshotSchema.parse(await response.json());
      if (generation !== this.generation || group.groupId !== groupId) return;
      this.payingGroupName.set(group.name.trim());
    } catch {
      // Keep a neutral label when the checked group name cannot be read.
    }
  }

  /** Refuse a review for a different message, request or assistant. */
  private checkReviewBinding(review: ReviewedChild, sourceMessageId: string,
    requestId: string, assistantId: string): void {
    if (review.sourceMessageId !== sourceMessageId || review.requestId !== requestId ||
        review.assistantId !== assistantId) throw new Error('Review mismatch');
  }

  /** Save the request id before submitting so a lost reply never requires another start. */
  async start(conversation: ChatConversation, memberId: string): Promise<void> {
    if (conversation.mode !== 'group') return;
    const conversationId = conversation.conversationId;
    const review = this.review();
    if (!review || this.busy() || this.pending()) return;
    if (review.expiresAt <= Date.now()) {
      this.review.set(undefined);
      this.resetChoices();
      this.notice.set('This review expired. Review the request again.');
      return;
    }
    const source = this.source();
    if (!source || source.id !== review.sourceMessageId) return;
    const pending = { memberId, conversationId,
      sourceMessageId: source.id, requestId: review.requestId };
    this.pending.set(pending);
    sessionStorage.setItem(pendingKey, JSON.stringify(pending));
    this.busy.set(true);
    this.notice.set('Starting the child thread…');
    const generation = ++this.generation;
    try {
      const response = await fetch(childUrl(conversationId, 'children'), {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ requestId: review.requestId, sourceMessageId: source.id,
          review: review.review }),
      });
      if (generation !== this.generation) return;
      const queued = await this.handleStartResponse(response, pending, generation);
      if (!queued || generation !== this.generation) return;
      this.source.set(undefined);
      this.review.set(undefined);
      this.notice.set('Child thread queued. Check status for updates.');
    } catch {
      if (generation === this.generation) {
        this.source.set(undefined);
        this.review.set(undefined);
        this.notice.set('Start not confirmed. Check the same request status.');
      }
    } finally {
      if (generation === this.generation) this.busy.set(false);
    }
  }

  /** Return to the original audience and first assistant after expiry or changed access. */
  private resetChoices(): void {
    this.audience.set([...this.sourceAudience]);
    this.selectedAssistant.set(this.assistants()[0]?.assistantId ?? '');
  }

  /** Distinguish an expired permission check from a start that may have succeeded. */
  private async handleStartResponse(response: Response, pending: PendingChild, generation: number):
    Promise<boolean> {
    if (response.status === 401 || response.status === 403) {
      this.accessChanged();
      return false;
    }
    if (response.status === 409) {
      const stale = staleChildReviewSchema.safeParse(await response.json());
      if (generation !== this.generation)
        return false;
      if (stale.success) {
        this.pending.set(undefined);
        sessionStorage.removeItem(pendingKey);
        this.review.set(undefined);
        this.resetChoices();
        this.notice.set('Access changed. Review the request again.');
        return false;
      }
    }
    if (!response.ok) throw new Error('Start status unavailable');
    const result = childRequestStatusSchema.parse(await response.json());
    if (generation !== this.generation) return false;
    if (result.state !== ChildRequestState.Queued || result.requestId !== pending.requestId) {
      throw new Error('Start status unavailable');
    }
    return true;
  }

  /** Look up the original request without submitting the reviewed work again. */
  async checkStatus(conversationId: string): Promise<void> {
    const pending = this.pending();
    if (!pending || pending.conversationId !== conversationId || this.busy()) return;
    this.busy.set(true);
    const generation = this.generation;
    try {
      const response = await fetch(childUrl(conversationId,
        `children/${encodeURIComponent(pending.requestId)}`), {
        headers: { accept: 'application/json' },
      });
      if (generation !== this.generation) return;
      if (response.status === 401 || response.status === 403) {
        this.accessChanged();
        return;
      }
      if (!response.ok) throw new Error('Status unavailable');
      const status = childRequestStatusSchema.parse(await response.json());
      if (generation !== this.generation) return;
      if (status.state === ChildRequestState.Queued) this.notice.set('Child thread queued.');
      else if (status.state === ChildRequestState.Failed) this.notice.set('The child thread could not start.');
      else this.notice.set('Start not confirmed. Check the same request status.');
    } catch {
      if (generation === this.generation) this.notice.set('Status unavailable. Try again.');
    } finally {
      if (generation === this.generation) this.busy.set(false);
    }
  }
}

/** Exclude people who joined or rejoined after the source message. */
function audienceAtSource(source: ChatRow, conversation: ChatConversation,
  history: ChatRow[]): string[] {
  if (conversation.mode !== 'group') return [];
  const joinedLater = new Set<string>();
  for (const row of history) {
    if (row.type !== 'participant.added' || row.position <= source.position) continue;
    if (typeof row.data['participantId'] === 'string')
      joinedLater.add(row.data['participantId']);
  }
  // A later join, including a rejoin, cannot read the source message.
  const audience: string[] = [];
  for (const participantId of conversation.participantIds) {
    if (!joinedLater.has(participantId)) audience.push(participantId);
  }
  return audience;
}

/** Keep the request under the selected parent conversation. */
function childUrl(conversationId: string, suffix: string): string {
  return `/api/conversations/${encodeURIComponent(conversationId)}/${suffix}`;
}
