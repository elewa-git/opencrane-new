/** @file Follow one request to forget a fact until its cleanup result is known. */
import { computed, signal } from '@angular/core';
import type { MemoryForgetCommand } from '@opencrane/protocol-memory-changes/types';
import { memoryForgetResultSchema } from '@opencrane/protocol-memory-receipts';
import type { MemoryForgetResult } from '@opencrane/protocol-memory-receipts/types';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import { changeUrl, followsReview, requestChange } from '../requests/memory-change';
import { ChangeStatus, type ChangeResponse, type MemoryRevision } from '../requests/memory-change.types';
import { ForgetState, type ForgetActions, type ForgetReview } from './memory-forget.types';
import { detailUrl } from '../requests/memory-panel-reads';

/** Keep each pending removal independent from the active detail and other removals. */
export class MemoryForgetStore
{
  private readonly stateValue = signal<ForgetState>(ForgetState.Review);
  private readonly forgottenAtValue = signal('');
  private readonly statusReadingValue = signal(false);
  private readonly actions: ForgetActions;
  private review: ForgetReview | undefined;
  private acceptedOnce = false;

  /** Select the current review, confirmation or cleanup message. */
  readonly state = this.stateValue.asReadonly();
  /** Show the recorded removal time once cleanup is complete. */
  readonly forgottenAt = this.forgottenAtValue.asReadonly();
  /** Prevent two status requests for the same removal from racing. */
  readonly statusReading = this.statusReadingValue.asReadonly();
  /** Keep the review open while the person still needs a decision or reply. */
  readonly reviewing = computed(this.isReviewing.bind(this));

  /** Notify the panel only after the reviewed removal or access loss is confirmed. */
  constructor(actions: ForgetActions)
  {
    this.actions = actions;
  }

  /** Ignore the response and release the pending command when the review leaves the screen. */
  dispose(): void
  {
    this.review = undefined;
  }

  /** Keep dismissal disabled until the person can act on an uncertain result. */
  private isReviewing(): boolean
  {
    const state = this.state();
    return state === ForgetState.Review || state === ForgetState.Sending ||
      state === ForgetState.Unconfirmed || state === ForgetState.Conflict;
  }

  /** Capture only the identifiers and revision. No fact text or DOM reference is retained. */
  async confirm(target: MemoryRevision): Promise<void>
  {
    if (this.state() !== ForgetState.Review)
      return;
    const { scopeId, memoryId, revision } = target;
    const commandId = `mem_${crypto.randomUUID()}`;
    const review = { commandId, target: { scopeId, memoryId, revision } };
    this.review = review;
    this.stateValue.set(ForgetState.Sending);
    const url = `${detailUrl(scopeId, memoryId)}/forget`;
    const command: MemoryForgetCommand = { commandId, expectedRevision: revision };
    const reply = await requestChange(url, memoryForgetResultSchema, command);
    if (this.review === review)
      this.apply(reply, review.target);
  }

  /** Never repeat a removal when Server may already have accepted it. */
  async checkStatus(): Promise<void>
  {
    const review = this.review;
    if (!review || this.state() === ForgetState.Sending || this.statusReading())
      return;

    this.statusReadingValue.set(true);
    if (!this.acceptedOnce)
      this.stateValue.set(ForgetState.Sending);

    const url = changeUrl(review.target.scopeId, review.commandId);
    const reply = await requestChange(url, memoryForgetResultSchema);
    if (this.review !== review)
      return;
    this.statusReadingValue.set(false);
    this.apply(reply, review.target);
  }

  /** Refusing access clears the panel even after Server has hidden the fact. */
  private apply(reply: ChangeResponse<MemoryForgetResult>, target: MemoryRevision): void
  {
    if (reply.status === ChangeStatus.AccessLost)
    {
      this.actions.accessLost();
      return;
    }
    if (reply.status === ChangeStatus.Checked)
    {
      const result = reply.body;
      if (result.outcome === MemoryChangeOutcome.Accepted && followsReview(target, result))
      {
        this.accept(result);
        return;
      }
    }

    if (this.acceptedOnce)
      return;
    if (reply.status === ChangeStatus.Conflict ||
        (reply.status === ChangeStatus.Checked && reply.body.outcome === MemoryChangeOutcome.Conflict))
      this.stateValue.set(ForgetState.Conflict);
    else
      this.stateValue.set(ForgetState.Unconfirmed);
  }

  /** Keep terminal cleanup evidence if a delayed status read still says pending. */
  private accept(
    result: Extract<MemoryForgetResult, { outcome: typeof MemoryChangeOutcome.Accepted }>,
  ): void
  {
    const state = this.state();
    if (state === ForgetState.Forgotten || state === ForgetState.Unavailable)
      return;
    if (result.cleanupStatus === ForgetState.Forgotten)
      this.forgottenAtValue.set(result.forgottenAt);
    this.stateValue.set(result.cleanupStatus);
    if (this.acceptedOnce)
      return;
    this.acceptedOnce = true;
    this.actions.accepted();
  }
}
