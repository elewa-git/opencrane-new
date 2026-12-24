/** @file Check the saved spending stop before showing a recovery notice in the current chat. */

import { effect, signal, type EffectCleanupRegisterFn } from '@angular/core';
import { budgetStopStatusSchema } from '@opencrane/protocol-models-budgets';
import { BudgetStopState } from '@opencrane/protocol-models-spending/values';

import { isChatAccessFailure, requestChat } from '../../../conversations/requests/chat-session-http';
import type { BudgetStopInputs, SavedBudgetStop } from './budget-stop.types';

/** Keep the latest readable stop for one notice and ignore replies from earlier selections. */
export class BudgetStopStore
{
  private readonly inputs: BudgetStopInputs;
  private readonly detailsValue = signal<SavedBudgetStop | undefined>(undefined);
  private readonly unavailableValue = signal(false);
  private readonly accessChangedValue = signal(false);
  private readonly loadingValue = signal(false);
  private readonly notStoppedValue = signal(true);
  private readonly readAtValue = signal('');
  private readVersion = 0;
  private selectedConversationId = '';
  private selectedTurnId = '';

  /** Keep the previous details visible if a refresh temporarily fails. */
  readonly details = this.detailsValue.asReadonly();
  /** Explain why the last known details might be stale. */
  readonly unavailable = this.unavailableValue.asReadonly();
  /** Hide protected details after a refusal or a loss of access. */
  readonly accessChanged = this.accessChangedValue.asReadonly();
  /** Prevent repeated status checks while one is pending. */
  readonly loading = this.loadingValue.asReadonly();
  /** Show a general notice when there is no saved stop for this turn. */
  readonly notStopped = this.notStoppedValue.asReadonly();
  /** Show a reset only after a successful check reaches the new period. */
  readonly readAt = this.readAtValue.asReadonly();

  /** Create the store in the notice's injection context so destruction invalidates its reads. */
  constructor(inputs: BudgetStopInputs)
  {
    this.inputs = inputs;
    effect(this.onInputsChanged.bind(this));
  }

  /** Check the same stop once and ignore extra clicks while a request is in progress. */
  checkStatus(): void
  {
    if (this.loading() || this.accessChanged() || this.inputs.denied())
      return;

    const conversationId = this.inputs.conversationId();
    const turnId = this.inputs.turnId();
    if (!conversationId || !turnId)
      return;

    void this.read(conversationId, turnId, ++this.readVersion);
  }

  /** Clear previous details before requesting a different turn or losing access. */
  private onInputsChanged(onCleanup: EffectCleanupRegisterFn): void
  {
    const conversationId = this.inputs.conversationId();
    const turnId = this.inputs.turnId();
    this.inputs.reconnectedAt();
    this.inputs.endedAt();
    const denied = this.inputs.denied();
    const version = ++this.readVersion;
    onCleanup(this.invalidateRead.bind(this));
    if (denied || !conversationId || !turnId)
    {
      this.detailsValue.set(undefined);
      this.accessChangedValue.set(denied);
      return;
    }
    if (conversationId !== this.selectedConversationId || turnId !== this.selectedTurnId)
      this.detailsValue.set(undefined);

    this.selectedConversationId = conversationId;
    this.selectedTurnId = turnId;
    this.accessChangedValue.set(false);
    void this.read(conversationId, turnId, version);
  }

  /** Prevent a late response from returning private details after the notice changes. */
  private invalidateRead(): void
  {
    this.readVersion += 1;
  }

  /** Check the current spending stop without sending another message or repeating a call. */
  private async read(conversationId: string, turnId: string, version: number): Promise<void>
  {
    this.loadingValue.set(true);
    this.unavailableValue.set(false);
    this.notStoppedValue.set(false);
    this.readAtValue.set('');
    const path = `/api/conversations/${encodeURIComponent(conversationId)}`
      + `/budget-stops?turnId=${encodeURIComponent(turnId)}`;
    try
    {
      const result = await requestChat(path, budgetStopStatusSchema);
      if (!this.current(conversationId, turnId, version))
        return;

      this.detailsValue.set(result.status === BudgetStopState.Stopped ? result : undefined);
      this.notStoppedValue.set(result.status === BudgetStopState.NotStopped);
      this.readAtValue.set(this.inputs.now() || new Date().toISOString());
    }
    catch (error)
    {
      if (!this.current(conversationId, turnId, version))
        return;

      if (error instanceof Error && isChatAccessFailure(error))
      {
        this.detailsValue.set(undefined);
        this.accessChangedValue.set(true);
      }
      else
        this.unavailableValue.set(true);
    }
    finally
    {
      if (this.current(conversationId, turnId, version))
        this.loadingValue.set(false);
    }
  }

  /** Accept replies only for the latest readable turn and conversation. */
  private current(conversationId: string, turnId: string, version: number): boolean
  {
    return version === this.readVersion && !this.inputs.denied()
      && conversationId === this.inputs.conversationId() && turnId === this.inputs.turnId();
  }
}
