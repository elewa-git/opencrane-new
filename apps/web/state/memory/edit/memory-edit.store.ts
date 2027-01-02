/** @file Track the draft and confirm a correction against the fact revision the member saw. */
import { computed, signal } from '@angular/core';
import type { MemoryCorrectionCommand } from '@opencrane/protocol-memory-changes/types';
import { memoryCorrectionResultSchema } from '@opencrane/protocol-memory-receipts';
import type { MemoryCorrectionResult } from '@opencrane/protocol-memory-receipts/types';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import type { MemoryFact } from '@opencrane/protocol-memory-reads/types';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import { changeUrl, followsReview, requestChange } from '../requests/memory-change';
import { ChangeStatus } from '../requests/memory-change.types';
import { EditState, type CorrectionReceipt, type EditorContext } from './memory-edit.types';
import { detailUrl, readDetail, waitForRetry } from '../requests/memory-panel-reads';
import { ReadOutcome, type DetailRead } from '../requests/memory-panel-reads.types';
import { storeValidation } from '../memory-panel-store-input';

const emptyMessage = '';
const revisionWaitMs = 5_000;
const revisionRetrySeconds = 0.25;

/** Keep the draft and original command until a correction is confirmed or abandoned. */
export class MemoryEditStore
{
  private readonly stateValue = signal<EditState>(EditState.Closed);
  private readonly draftValue = signal('');
  private readonly errorValue = signal(emptyMessage);
  private readonly receiptValue = signal<CorrectionReceipt | undefined>(undefined);
  private readonly refreshingValue = signal(false);
  private readonly awaitingRevision = signal(false);
  private readonly missingReasonValue = signal(emptyMessage);
  private readonly revisionValue = signal<MemoryFact | undefined>(undefined);
  private readonly context: EditorContext;
  private commandId = '';
  private alive = true;
  private refreshController: AbortController | undefined;

  /** Show the draft, a pending request or the outcome of a correction. */
  readonly state = this.stateValue.asReadonly();
  /** Keep unsaved text local to this editor. */
  readonly draft = this.draftValue.asReadonly();
  /** Explain a rejected correction without exposing a server response. */
  readonly error = this.errorValue.asReadonly();
  /** Retain the acceptance for the reviewed fact while the detail catches up. */
  readonly receipt = this.receiptValue.asReadonly();
  /** Disable repeated detail requests while one is in progress. */
  readonly refreshing = this.refreshingValue.asReadonly();
  /** Explain why the reviewed fact is no longer visible. */
  readonly missingReason = this.missingReasonValue.asReadonly();
  /** Keep the fact snapshot used for the next revision check. */
  readonly revision = this.revisionValue.asReadonly();
  /** Report any reason why the current text cannot be submitted. */
  readonly validation = computed(this.checkText.bind(this));
  /** Block competing edits and removals while waiting for updated detail. */
  readonly changePending = computed(this.stillWaiting.bind(this));

  /** Read the current fact only after the panel has supplied its inputs. */
  constructor(context: EditorContext)
  {
    this.context = context;
  }

  /** Prevent a late correction reply from restarting a read after the panel closes. */
  dispose(): void
  {
    this.alive = false;
    this.refreshController?.abort();
    this.clearDraft();
  }

  /** Keep Edit and Forget disabled until the accepted revision is visible. */
  private stillWaiting(): boolean
  {
    return this.refreshing() || this.awaitingRevision();
  }

  /** Start with the exact fact shown to the person. */
  open(): boolean
  {
    if (!this.alive || this.changePending() || !this.context.enabled())
      return false;
    if (this.state() !== EditState.Closed && this.state() !== EditState.Accepted)
      return false;
    const fact = this.context.fact();
    this.revisionValue.set(fact);
    this.draftValue.set(fact.text);
    this.errorValue.set(emptyMessage);
    this.receiptValue.set(undefined);
    this.stateValue.set(EditState.Editing);
    return true;
  }

  /** A pending command cannot be discarded before its outcome is checked. */
  cancel(): void
  {
    const state = this.state();
    if (state !== EditState.Editing && state !== EditState.Conflict && state !== EditState.Missing)
      return;
    this.clearDraft();
    this.stateValue.set(EditState.Closed);
  }

  /** Remove private text when the editor no longer needs it. */
  private clearDraft(): void
  {
    this.draftValue.set('');
    this.revisionValue.set(undefined);
  }

  /** Check a correction against the same limits as a new personal fact. */
  private checkText(): string
  {
    return storeValidation(this.draft(), this.context.fact().kind, MemoryScopeKind.Person);
  }

  /** Keep the reviewed text stable once a request is in flight. */
  changeText(value: string): void
  {
    if (this.state() === EditState.Editing)
      this.draftValue.set(value);
  }

  /** Submit one correction for the reviewed revision and preserve all other choices. */
  async save(): Promise<void>
  {
    const fact = this.revision();
    if (!this.alive || this.state() !== EditState.Editing || this.validation() || !fact)
      return;
    this.commandId = `mem_${crypto.randomUUID()}`;
    const command: MemoryCorrectionCommand = {
      commandId: this.commandId,
      expectedRevision: fact.revision,
      text: this.draft(),
      kind: fact.kind,
      pinned: fact.pinned,
      expiresAt: fact.expiresAt,
    };
    const path = detailUrl(this.context.scopeId(), fact.memoryId);
    await this.send(`${path}/correct`, command);
  }

  /** Resolve an uncertain result without posting the correction again. */
  async checkStatus(): Promise<void>
  {
    if (this.alive && this.state() === EditState.Unconfirmed)
      await this.send(changeUrl(this.context.scopeId(), this.commandId));
  }

  /** Keep access refusal separate from an invalid draft or a stale revision. */
  private async send(url: string, command?: MemoryCorrectionCommand): Promise<void>
  {
    this.stateValue.set(EditState.Sending);
    const reply = await requestChange(url, memoryCorrectionResultSchema, command);
    if (!this.alive || this.receipt())
      return;
    switch (reply.status)
    {
      case ChangeStatus.AccessLost:
        this.context.accessLost();
        return;
      case ChangeStatus.Conflict:
        this.stateValue.set(EditState.Conflict);
        return;
      case ChangeStatus.Invalid:
        this.errorValue.set('Nothing was saved');
        this.stateValue.set(EditState.Editing);
        return;
      case ChangeStatus.Checked:
        await this.applyBody(reply.body);
        return;
      case ChangeStatus.Busy:
      case ChangeStatus.Unconfirmed:
        this.stateValue.set(EditState.Unconfirmed);
    }
  }

  /** Never confirm another fact or accept a delayed reply for an earlier change. */
  private async applyBody(body: MemoryCorrectionResult): Promise<void>
  {
    if (this.receipt())
      return;
    if (body.outcome === MemoryChangeOutcome.Conflict)
    {
      this.stateValue.set(EditState.Conflict);
      return;
    }

    const fact = this.revision();
    if (!fact || body.outcome !== MemoryChangeOutcome.Accepted)
    {
      this.stateValue.set(EditState.Unconfirmed);
      return;
    }
    const review = {
      scopeId: this.context.scopeId(),
      memoryId: fact.memoryId,
      revision: fact.revision,
    };
    if (!followsReview(review, body))
    {
      this.stateValue.set(EditState.Unconfirmed);
      return;
    }
    this.receiptValue.set(body);
    this.awaitingRevision.set(true);
    this.clearDraft();
    this.stateValue.set(EditState.Accepted);
    await this.refresh();
  }

  /** A manual refresh waits for the read model without ever sending a new correction. */
  async refresh(): Promise<void>
  {
    if (!this.alive || this.refreshing())
      return;
    if (this.state() !== EditState.Conflict && this.state() !== EditState.Accepted)
      return;

    const accepted = this.state() === EditState.Accepted;
    if (!accepted)
      this.stateValue.set(EditState.Reading);
    const controller = new AbortController();
    this.refreshController = controller;
    this.refreshingValue.set(true);
    this.errorValue.set(emptyMessage);
    const abort = controller.abort.bind(controller);
    const timeout = window.setTimeout(abort, revisionWaitMs);
    const result = await this.readRevision(controller.signal);
    window.clearTimeout(timeout);
    if (!this.alive)
      return;
    this.refreshingValue.set(false);
    this.showRevision(result, accepted);
  }

  /** Keep a draft on conflict and clear it if the fact has been removed. */
  private showRevision(result: DetailRead, accepted: boolean): void
  {
    if (result.kind === ReadOutcome.AccessLost)
    {
      this.context.accessLost();
      return;
    }
    if (result.kind === ReadOutcome.Unavailable)
    {
      this.errorValue.set('Details are unavailable right now. Try refreshing again.');
      if (!accepted)
        this.stateValue.set(EditState.Conflict);
      return;
    }

    this.awaitingRevision.set(false);
    if (result.kind === ReadOutcome.Missing)
    {
      this.missingReasonValue.set(result.reason);
      this.clearDraft();
      this.stateValue.set(EditState.Missing);
    }
    else if (!accepted && result.detail.canCorrect)
    {
      this.revisionValue.set(result.detail.fact);
      this.stateValue.set(EditState.Editing);
    }
    else if (!accepted)
      this.stateValue.set(EditState.Conflict);
    this.context.refreshed(result);
  }

  /** A saved receipt can arrive before the new text reaches the read model. */
  private async readRevision(signal: AbortSignal): Promise<DetailRead>
  {
    const scopeId = this.context.scopeId();
    const memoryId = this.context.fact().memoryId;
    const savedRevision = this.receipt()?.revision;
    while (!signal.aborted)
    {
      const result = await readDetail(scopeId, memoryId, signal);
      if (signal.aborted)
        break;
      if (savedRevision === undefined || result.kind === ReadOutcome.AccessLost ||
          result.kind === ReadOutcome.Missing)
        return result;
      if (result.kind === ReadOutcome.Checked && result.detail.fact.revision >= savedRevision)
        return result;
      const wait = waitForRetry.bind(null, revisionRetrySeconds);
      await new Promise<void>(wait);
    }
    return { kind: ReadOutcome.Unavailable };
  }
}
