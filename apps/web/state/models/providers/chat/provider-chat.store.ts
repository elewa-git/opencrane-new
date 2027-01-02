/** @file Check the chat default, pause new calls and switch on a provider for member chats. */

import { signal, type Signal } from '@angular/core';
import {
  providerChatBindingsSchema as bindingsSchema,
  providerDrainStatusSchema as drainSchema,
} from '@opencrane/protocol-models-chat-default';
import { providerForbiddenReason } from '@opencrane/protocol-models-providers/refusals';
import { ProviderAction, ProviderStatus } from '@opencrane/protocol-models-providers/settings';
import { readJson, readProviderChange, sendProviderCommand } from '../requests/provider-api';
import { ProviderResult, type ApiResult, type ProviderFailure } from '../requests/provider-api.types';
import { ProviderOperation, type ChatPositions, type ChatSelection } from '../requests/provider-command.types';
import { ChatPath, type Drain, type Bindings } from './provider-chat.types';
import { CheckOutcome } from '../setup/provider-setup.types';
import { isSettledOutcome } from '../setup/provider-display';
import type { ProviderRow } from '../requests/provider.types';

/** Explain whether the viewer needs to refresh access or retry reading the chat default. */
function bindingReadMessage(kind: ProviderFailure['kind']): string
{
  if (kind === ProviderResult.Access || kind === ProviderResult.Forbidden)
  {
    return 'You no longer have access to read the chat default. Refresh Settings.';
  }
  return 'Could not read the chat default. Select chat default again.';
}

/** Explain whether the admin needs an initial test, a repeat test or a budget review first. */
function pricedTestStep(provider: ProviderRow): string
{
  const test = 'Agree to one request and select Run priced test.';
  const answer = provider.modelAnswer;
  if (answer?.revision !== provider.revision || !isSettledOutcome(answer.outcome))
  {
    return 'Open this connection and run the priced test on the Verify step. ' + test;
  }
  const repeat = 'Open this connection. Select Test again on the Verify step. ' + test;
  if (answer.outcome === CheckOutcome.BudgetRefused)
  {
    return 'Review the budget in Spending, then return here. ' + repeat;
  }
  return repeat;
}

/** Give a recovery step specific to the change that was refused. */
function chatChangeRefusal(path: ChatPath, result: ProviderFailure): string
{
  if (result.kind === ProviderResult.Failed && result.status === 425)
  {
    return 'Your access is still being updated. Try this action again when it is ready.';
  }
  if (path !== ChatPath.Bindings)
  {
    return 'Change refused. Check chat setup before continuing.';
  }
  if (result.kind === ProviderResult.Conflict)
  {
    return 'Provider setup changed. Select Refresh, then select the chat default again.';
  }
  if (result.kind === ProviderResult.Forbidden)
  {
    switch (result.reason)
    {
      case providerForbiddenReason.connection_not_ready:
        return 'This connection is not ready for member chats. Select Refresh for the next step.';
      case providerForbiddenReason.model_not_enabled:
        return 'Choose a supported model enabled on this connection. Select Refresh for the list.';
      case providerForbiddenReason.permission_denied:
      case undefined:
        return 'You need permission to manage the connections for this choice.';
    }
  }
  if (result.kind === ProviderResult.Access)
  {
    return 'Sign in again to select the chat default.';
  }
  return 'Chat default could not be saved. Refresh Models & providers before trying again.';
}

/** Keep the selected model and any unconfirmed chat command with one provider row. */
export class ProviderChatStore
{
  private readonly chosenModel = signal('');
  private readonly busyValue = signal(false);
  private readonly pending = signal<string | undefined>(undefined);
  private readonly statusValue = signal<Drain | undefined>(undefined);
  private readonly messageValue = signal('Chat setup has not been checked.');
  private readonly controller = new AbortController();

  /** Prevent another change until the first submission finishes. */
  readonly busy = this.busyValue.asReadonly();
  /** Use the last checked pause state to decide which buttons are available. */
  readonly status = this.statusValue.asReadonly();
  /** Explain a refusal or a lost receipt for this connection alone. */
  readonly message = this.messageValue.asReadonly();

  private readonly provider: Signal<ProviderRow>;
  private readonly connectionLocked: Signal<boolean>;
  private readonly canStartOver: Signal<boolean>;

  /** Read the latest settings for this provider row before making a choice. */
  constructor(
    provider: Signal<ProviderRow>, connectionLocked: Signal<boolean>, canStartOver: Signal<boolean>,
  )
  {
    this.provider = provider;
    this.connectionLocked = connectionLocked;
    this.canStartOver = canStartOver;
  }

  /** Use the first enabled model until the admin explicitly chooses another. */
  model(): string
  {
    return this.chosenModel() || this.provider().enabledModels[0] || '';
  }
  /** Explain which prerequisite still prevents using this connection in chat. */
  nextStep(): string
  {
    const provider = this.provider();
    if (provider.status === ProviderStatus.Retired)
    {
      return 'Choose another connection for member chats.';
    }
    if (this.canStartOver())
    {
      return 'Select Start over beside this connection, then open it to try the check again.';
    }
    if (this.connectionLocked())
    {
      return 'Select Check status beside this connection before continuing.';
    }
    if (provider.status === ProviderStatus.NeedsKey)
    {
      return 'Open this connection and save a key.';
    }
    if (provider.status === ProviderStatus.Saved)
    {
      return 'Open this connection. Select Check provider reachability on the Verify step.';
    }
    if (provider.enabledModels.length === 0)
    {
      return 'Open this connection, select Next on Verify and enable a model on the Models step. '
        + 'Select Next to save it.';
    }
    return provider.status === ProviderStatus.Ready ? '' : pricedTestStep(provider);
  }
  /** Block overlapping changes and requests made before setup is ready. */
  changeBlocked(): boolean
  {
    return this.busy() || !!this.pending() || !!this.nextStep();
  }
  /** Keep the admin’s explicit model selection for the chat default. */
  chooseModel(model: string): void
  {
    this.chosenModel.set(model);
  }
  /** Address chat setup requests to the specific provider being reviewed. */
  private route(): string
  {
    return `/api/org/providers/${encodeURIComponent(this.provider().providerId)}`;
  }
  /** Clear stale readiness information on failure without replacing a pending change message. */
  private async readStatus(): Promise<Drain | undefined>
  {
    const result = await readJson(`${this.route()}/${ChatPath.Drain}`, drainSchema, this.controller.signal);
    if (result.kind !== ProviderResult.Ok)
    {
      this.statusValue.set(undefined);
      if (!this.pending())
      {
        this.messageValue.set('Chat setup is unavailable. Check access and refresh.');
      }
      return undefined;
    }
    this.statusValue.set(result.value);
    return result.value;
  }
  /** Retry a transient read once in case the first default was saved during the lookup. */
  private async readBindings(): Promise<ApiResult<Bindings>>
  {
    const url = `${this.route()}/${ChatPath.Bindings}`;
    const signal = this.controller.signal;
    const result = await readJson(url, bindingsSchema, signal);
    // Read once more because saving the first default can change the positions during this read.
    if (result.kind === ProviderResult.Failed && result.status === 503 && !signal.aborted)
    {
      return readJson(url, bindingsSchema, signal);
    }
    return result;
  }
  /** Bind a change to the provider and pause state the admin just checked. */
  private positions(status: Drain): ChatPositions
  {
    return {
      expectedRevision: status.revision,
      expectedProviderSequence: status.expectedProviderSequence,
      expectedDrainSequence: status.sequence,
    };
  }
  /** Keep the command reference available if saving a chat setting loses its reply. */
  private async send(path: ChatPath, body: ChatSelection): Promise<void>
  {
    const commandId = crypto.randomUUID();
    this.pending.set(commandId);
    const command = { ...body, commandId };
    const result = await sendProviderCommand(`${this.route()}/${path}`,
      command, this.controller.signal);
    if (result.kind === ProviderResult.Ok)
    {
      this.pending.set(undefined);
      const message = path === ChatPath.Bindings
        ? 'Chat default saved.'
        : 'Change recorded. Check chat setup to read its current status.';
      this.messageValue.set(message);
      await this.readStatus();
    }
    else if (result.kind === ProviderResult.Failed && result.status !== 425)
    {
      this.messageValue.set('Outcome unknown. Check chat setup before sending another change.');
    }
    else
    {
      this.pending.set(undefined);
      this.statusValue.set(undefined);
      this.messageValue.set(chatChangeRefusal(path, result));
    }
  }
  /** Read current bindings before asking to change the default for member chats. */
  async selectDefault(): Promise<void>
  {
    if (this.changeBlocked())
    {
      return;
    }
    this.busyValue.set(true);
    try
    {
      const result = await this.readBindings();
      if (result.kind !== ProviderResult.Ok)
      {
        this.messageValue.set(bindingReadMessage(result.kind));
        return;
      }
      const previous = result.value.chatDefault;
      // Send zero for the first choice so the server can detect a competing save.
      const command: ChatSelection = {
        action: ProviderAction.SelectChatDefault,
        model: this.model(),
        expectedRevision: this.provider().revision,
        expectedProviderSequence: result.value.expectedProviderSequence,
        expectedBindingSequence: previous?.position ?? 0,
        expectedSourceRevision: previous?.sourceRevision,
      };
      await this.send(ChatPath.Bindings, command);
    }
    finally
    {
      this.busyValue.set(false);
    }
  }
  /** Request a pause in new turns before enabling managed chat calls. */
  async startDrain(): Promise<void>
  {
    if (this.changeBlocked() || this.status()?.enabled)
    {
      return;
    }
    this.busyValue.set(true);
    try
    {
      const status = await this.readStatus();
      if (status && !status.enabled && !status.draining)
      {
        const command: ChatPositions = {
          ...this.positions(status), action: ProviderAction.StartDrain,
        };
        await this.send(ChatPath.Drain, command);
      }
    }
    finally
    {
      this.busyValue.set(false);
    }
  }
  /** Check the current pause state before switching chat to managed calls. */
  async switchOn(): Promise<void>
  {
    if (this.changeBlocked() || this.status()?.enabled)
    {
      return;
    }
    this.busyValue.set(true);
    try
    {
      const status = await this.readStatus();
      if (status?.draining && !status.enabled)
      {
        const command = this.positions(status);
        await this.send(ChatPath.SwitchOn, command);
      }
    }
    finally
    {
      this.busyValue.set(false);
    }
  }
  /** Look up the original command so a lost reply does not prompt a duplicate provider change. */
  async checkStatus(): Promise<void>
  {
    if (this.busy())
    {
      return;
    }
    this.busyValue.set(true);
    try
    {
      const commandId = this.pending();
      if (commandId)
      {
        const result = await readProviderChange(this.provider().providerId, commandId,
          this.controller.signal);
        if (result.kind === ProviderResult.Ok)
        {
          this.pending.set(undefined);
          const message = result.value.operation === ProviderOperation.BindingSaved
            ? 'Chat default saved.' : 'Change recorded.';
          this.messageValue.set(message);
        }
      }
      const status = await this.readStatus();
      // A status read cannot tell us whether an earlier change was recorded.
      if (status && !commandId)
      {
        this.messageValue.set(status.enabled ? 'Member chats are on.' : 'Member chats are off.');
      }
    }
    finally
    {
      this.busyValue.set(false);
    }
  }
  /** Stop pending provider reads and changes when the setup view closes. */
  close(): void
  {
    this.controller.abort();
  }
}
