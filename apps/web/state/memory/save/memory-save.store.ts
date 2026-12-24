/** @file Keep a draft and its receipt together until the save is confirmed or access changes. */
import { computed, signal } from '@angular/core';
import { memorySaveResultSchema } from '@opencrane/protocol-memory-receipts';
import type { MemorySaveResult } from '@opencrane/protocol-memory-receipts/types';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import type { MemoryFact, MemorySourceReference } from '@opencrane/protocol-memory-reads/types';
import { MemoryFactKind } from '@opencrane/protocol-memory-reads/values';
import { changeUrl, requestChange } from '../requests/memory-change';
import { ChangeStatus } from '../requests/memory-change.types';
import { firstTrustedSource, waitForRetry } from '../requests/memory-panel-reads';
import {
  storeBytes,
  storePayload,
  storeSourceLabel,
  storeValidation,
} from '../memory-panel-store-input';
import { SaveState, type PendingSave, type SaveContext } from './memory-save.types';

const noCommandId = '';

/** Hold the private draft and one save command only for the current visit. */
export class MemorySaveStore
{
  private readonly openValue = signal(false);
  private readonly textValue = signal('');
  private readonly kindValue = signal<MemoryFact['kind']>(MemoryFactKind.Fact);
  private readonly stateValue = signal<SaveState>(SaveState.Editing);
  private readonly errorValue = signal('');
  private readonly commandValue = signal<PendingSave | undefined>(undefined);
  private readonly retryAfterValue = signal(1);
  private readonly sourceValue = signal<MemorySourceReference | undefined>(undefined);
  private readonly context = signal<SaveContext | undefined>(undefined);
  private readonly accessLost: () => void;

  /** Show the form while this visit has an open draft or receipt. */
  readonly visible = this.openValue.asReadonly();
  /** Hold unsaved text in page memory. */
  readonly text = this.textValue.asReadonly();
  /** Choose whether the draft describes a fact or a personal preference. */
  readonly kind = this.kindValue.asReadonly();
  /** Select the editing, waiting or result controls for this save. */
  readonly state = this.stateValue.asReadonly();
  /** Explain when a rejected draft can be corrected. */
  readonly error = this.errorValue.asReadonly();
  /** Show the delay in seconds before retrying a busy save. */
  readonly retryAfter = this.retryAfterValue.asReadonly();
  /** Identify the permitted source attached to this draft, if any. */
  readonly source = this.sourceValue.asReadonly();
  /** Identify the original save when checking a missing reply. */
  readonly commandId = computed(this.currentCommandId.bind(this));
  /** Keep the form open while its command could still be accepted. */
  readonly dismissDisabled = computed(this.awaitingConfirmation.bind(this));
  /** Report why this combination of text, kind and collection cannot be saved. */
  readonly validation = computed(this.validate.bind(this));
  /** Show validation feedback only once the person has entered text. */
  readonly inputError = computed(this.visibleError.bind(this));
  /** Display the source label only while its reference remains readable. */
  readonly sourceLabel = computed(this.describeSource.bind(this));
  /** Measure the current draft in UTF-8 bytes for the input limit. */
  readonly bytes = computed(this.measureDraft.bind(this));

  /** Clear all protected detail, including the list, if Server refuses a write. */
  constructor(accessLost: () => void)
  {
    this.accessLost = accessLost;
  }

  /** Bind a new draft to the scope and permitted source visible when the form opens. */
  open(context: SaveContext): void
  {
    if (this.dismissDisabled())
      return;
    this.clear();
    this.context.set(context);
    this.sourceValue.set(firstTrustedSource(context.sources));
    this.openValue.set(true);
  }

  /** Prevent the person from losing the only id that can recover a missing reply. */
  private awaitingConfirmation(): boolean
  {
    return this.state() === SaveState.Saving || this.state() === SaveState.Unconfirmed;
  }

  /** Keep drafts private when the person cancels. */
  cancel(): void
  {
    if (!this.dismissDisabled())
      this.clear();
  }

  /** A scope or requester change also invalidates any outstanding reply. */
  clear(): void
  {
    this.openValue.set(false);
    this.textValue.set('');
    this.kindValue.set(MemoryFactKind.Fact);
    this.stateValue.set(SaveState.Editing);
    this.errorValue.set('');
    this.commandValue.set(undefined);
    this.retryAfterValue.set(1);
    this.sourceValue.set(undefined);
    this.context.set(undefined);
  }

  /** Allow correction of a rejected draft before another command is created. */
  edit(): void
  {
    this.stateValue.set(SaveState.Editing);
    this.errorValue.set('');
  }

  /** Clear an earlier rejection once the draft changes. */
  changeText(text: string): void
  {
    this.textValue.set(text);
    this.errorValue.set('');
  }

  /** Keep the chosen kind available for validation against the current scope. */
  changeKind(kind: MemoryFact['kind']): void
  {
    this.kindValue.set(kind);
  }

  /** Show the id needed to check the original request. */
  private currentCommandId(): string
  {
    return this.commandValue()?.payload.commandId ?? noCommandId;
  }

  /** Count UTF-8 bytes, including multi-byte characters. */
  private measureDraft(): number
  {
    return storeBytes(this.text());
  }

  /** Refuse a preference outside the person's own memory. */
  private validate(): string
  {
    return storeValidation(this.text(), this.kind(), this.context()?.scopeKind);
  }

  /** Leave a new draft blank until the person enters some text. */
  private visibleError(): string
  {
    if (!this.text())
      return '';
    return this.validation();
  }

  /** Show the source that will be attached to this command. */
  private describeSource(): string
  {
    return storeSourceLabel(this.source(), this.context()?.sources ?? []);
  }

  /** Keep the original text and id together for a possible busy retry. */
  async save(): Promise<void>
  {
    const context = this.context();
    if (!context || this.dismissDisabled())
      return;
    if (this.state() !== SaveState.Editing && this.state() !== SaveState.Failed)
      return;
    const validation = this.validation();
    if (validation)
    {
      this.errorValue.set(validation);
      return;
    }
    const commandId = `mem_${crypto.randomUUID()}`;
    const payload = storePayload(commandId, this.text(), this.kind(), this.source());
    const command = { scopeId: context.scopeId, payload };
    this.commandValue.set(command);
    this.errorValue.set('');
    this.stateValue.set(SaveState.Saving);
    await this.send(command);
  }

  /** Repeat a write only when Server explicitly reported it was too busy to save. */
  async retryBusy(): Promise<void>
  {
    const command = this.commandValue();
    if (!command || this.state() !== SaveState.Busy)
      return;
    this.stateValue.set(SaveState.Saving);
    const wait = waitForRetry.bind(null, this.retryAfter());
    await new Promise<void>(wait);
    if (this.commandValue() === command)
      await this.send(command);
  }

  /** Write exactly the captured command, never a later edit or a different scope. */
  private async send(command: PendingSave): Promise<void>
  {
    const url = `/api/memory/${encodeURIComponent(command.scopeId)}/facts`;
    const reply = await requestChange(url, memorySaveResultSchema, command.payload);
    if (command !== this.commandValue())
      return;
    switch (reply.status)
    {
      case ChangeStatus.AccessLost:
        this.accessLost();
        return;
      case ChangeStatus.Checked:
        this.applyResult(reply.body, command);
        return;
      case ChangeStatus.Invalid:
      case ChangeStatus.Conflict:
        this.rejectDraft();
        return;
      case ChangeStatus.Busy:
        this.retryAfterValue.set(reply.retryAfter);
        this.stateValue.set(SaveState.Busy);
        return;
      case ChangeStatus.Unconfirmed:
        this.stateValue.set(SaveState.Unconfirmed);
    }
  }

  /** Keep a lost reply recoverable without sending the command again. */
  async checkStatus(): Promise<void>
  {
    const command = this.commandValue();
    if (!command || this.state() !== SaveState.Unconfirmed)
      return;
    const url = changeUrl(command.scopeId, command.payload.commandId);
    const reply = await requestChange(url, memorySaveResultSchema);
    if (command !== this.commandValue() || this.state() !== SaveState.Unconfirmed)
      return;
    if (reply.status === ChangeStatus.AccessLost)
      this.accessLost();
    else if (reply.status === ChangeStatus.Checked)
      this.applyResult(reply.body, command);
  }

  /** A receipt from another scope must never confirm this save. */
  private applyResult(result: MemorySaveResult, command: PendingSave): void
  {
    if (result.outcome === MemoryChangeOutcome.Failed)
      this.rejectDraft();
    else if (result.outcome === MemoryChangeOutcome.Saved && result.scopeId === command.scopeId)
      this.stateValue.set(SaveState.Saved);
    else
      this.stateValue.set(SaveState.Unconfirmed);
  }

  /** Let the person fix a rejected draft without reusing its command id. */
  private rejectDraft(): void
  {
    this.stateValue.set(SaveState.Failed);
    this.errorValue.set('Nothing was saved. Check the fact and try again.');
    this.commandValue.set(undefined);
  }
}
