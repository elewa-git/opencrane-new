/** @file Keep the payer and creation receipt together until a shared session opens. */

import { computed, signal } from '@angular/core';

import { chatChangeSchema } from '@opencrane/protocol-chat-changes';
import { sessionAssistantListSchema } from '@opencrane/protocol-agents-shared';
import type { SessionAssistant } from '@opencrane/protocol-agents-shared/types';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';

import { RequestProblem } from '../../connection/reads/request-problem.types';
import { bothProjectionsCurrent } from '../../projections';
import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { ConversationMode } from '../list/conversation-list.types';
import { assistantListPath, eligibleSessionAssistant } from './session-assistants';
import { SessionStage, type PendingSession, type SharedSessionControls } from './shared-session.types';

const conversationPath = '/api/conversations';

/** Keep the selected payer and both ids through a lost reply or delayed access. */
export class SharedSessionStore
{
  private readonly request = new AbortController();
  private readonly choices = signal<readonly SessionAssistant[]>([]);
  private readonly hasLoaded = signal(false);
  private readonly reading = signal(false);
  private readonly refused = signal(false);
  private readonly readFailed = signal(false);
  private readonly selected = signal<SessionAssistant | undefined>(undefined);
  private readonly active = signal<PendingSession | undefined>(undefined);
  private readonly message = signal('');

  /** Offer only assistants for which the server returned a current payer. */
  readonly eligible = this.choices.asReadonly();
  /** Keep the last checked list visible during later refreshes. */
  readonly loaded = this.hasLoaded.asReadonly();
  /** Stop offering private choices once access has been lost. */
  readonly accessChanged = this.refused.asReadonly();
  /** Allow another read after a network error or unreadable list. */
  readonly failed = this.readFailed.asReadonly();
  /** Show the exact assistant and payer awaiting confirmation. */
  readonly selection = this.selected.asReadonly();
  /** Reuse the same command and conversation while the result is uncertain. */
  readonly pending = this.active.asReadonly();
  /** Tell the member which result is known and what to do next. */
  readonly notice = this.message.asReadonly();
  /** Show the initial loading state before there is a usable list. */
  readonly loading = computed(this.initialRead.bind(this));
  /** Keep the previous list on screen while checking it again. */
  readonly refreshing = computed(this.refreshingList.bind(this));
  /** Prevent a second selection while checking the list, command or access. */
  readonly blocked = computed(this.selectionBlocked.bind(this));

  private readonly controls: SharedSessionControls;

  /** Delegate focus and navigation to the screen that owns this request. */
  constructor(controls: SharedSessionControls)
  {
    this.controls = controls;
  }

  /** Distinguish an empty list from one we have yet to receive. */
  private initialRead(): boolean
  {
    return this.reading() && !this.loaded();
  }

  /** Preserve the last successful result during a refresh. */
  private refreshingList(): boolean
  {
    return this.reading() && this.loaded();
  }

  /** Accept a choice only while this list can safely start the next session. */
  private selectionBlocked(): boolean
  {
    return this.reading() || !!this.pending() || this.accessChanged();
  }

  /** Keep the previous list after a failed refresh unless the member lost access. */
  async load(): Promise<void>
  {
    if (this.blocked() || this.request.signal.aborted)
      return;
    const refreshing = this.loaded();
    if (this.failed() && !refreshing)
      this.controls.focusHeading();
    this.reading.set(true);
    this.readFailed.set(false);
    this.message.set('');
    try
    {
      const response = await this.read(assistantListPath);
      if (this.request.signal.aborted)
        return;
      if (response.status === 401 || response.status === 403)
      {
        this.clearAccess();
        return;
      }
      if (!response.ok)
        throw new Error('Assistant list unavailable');
      const list = sessionAssistantListSchema.parse(await response.json());
      if (this.request.signal.aborted)
        return;
      const eligible = list.rows.filter(eligibleSessionAssistant);
      this.choices.set(eligible);
      this.hasLoaded.set(true);
      if (refreshing)
        this.message.set('Shared assistant list refreshed.');
    }
    catch (error)
    {
      if (this.request.signal.aborted)
        return;
      const cause = error instanceof SyntaxError
        ? RequestProblem.InvalidJson
        : RequestProblem.RequestFailed;
      console.warn('Shared assistant list unavailable', { cause });
      this.readFailed.set(true);
      const refreshFailure = 'Could not refresh the shared assistants. Showing the last list we read.';
      const loadFailure = 'Could not load shared assistants.';
      const message = refreshing ? refreshFailure : loadFailure;
      this.message.set(message);
    }
    finally
    {
      this.reading.set(false);
    }
  }

  /** Only a choice on the current list can open the confirmation sheet. */
  select(assistant: SessionAssistant): void
  {
    if (this.blocked())
      return;
    const choices = this.choices();
    if (choices.includes(assistant))
      this.selected.set(assistant);
  }

  /** Dismiss the sheet without sending a request. */
  cancelSelection(): void
  {
    this.selected.set(undefined);
  }

  /** Start a private conversation with the payer the member just confirmed. */
  async startSession(): Promise<void>
  {
    const assistant = this.selection();
    if (this.blocked() || !assistant?.payingGroupId)
      return;
    const pending: PendingSession = {
      assistantId: assistant.assistantId,
      conversationId: crypto.randomUUID(),
      commandId: crypto.randomUUID(),
      payingGroupId: assistant.payingGroupId,
      stage: SessionStage.Sending,
    };
    this.selected.set(undefined);
    this.message.set('Starting your private session…');
    await this.send(pending);
  }

  /** Only an explicit retry can send an unconfirmed command again. */
  async resendPending(): Promise<void>
  {
    const pending = this.pending();
    if (pending?.stage !== SessionStage.Unconfirmed)
      return;
    this.message.set('Trying the same private session request again…');
    await this.send({ ...pending, stage: SessionStage.Sending });
  }

  /** Read the original command once. Never repeat the write during a status check. */
  async checkStatus(): Promise<void>
  {
    const pending = this.pending();
    if (!pending || pending.stage === SessionStage.Sending || pending.stage === SessionStage.Checking)
      return;
    this.active.set({ ...pending, stage: SessionStage.Checking });
    const id = encodeURIComponent(pending.conversationId);
    const command = encodeURIComponent(pending.commandId);
    try
    {
      const response = await this.read(`${conversationPath}/${id}/changes/${command}`);
      if (!this.request.signal.aborted)
        await this.applyStatus(response, pending);
    }
    catch (error)
    {
      if (this.request.signal.aborted)
        return;
      const cause = error instanceof SyntaxError
        ? RequestProblem.InvalidJson
        : RequestProblem.RequestFailed;
      console.warn('Shared session status unavailable', { cause });
      this.active.set(pending);
      this.message.set('We could not tell whether the session was recorded. ' +
        'Check again before starting another.');
    }
  }

  /** Cancel outstanding work and remove all private details. */
  close(): void
  {
    this.request.abort();
    this.choices.set([]);
    this.selected.set(undefined);
    this.active.set(undefined);
    this.message.set('');
  }

  /** Both reads belong to this picker and stop when it closes. */
  private read(path: string): Promise<Response>
  {
    const options = { headers: { accept: 'application/json' }, signal: this.request.signal };
    return fetch(path, options);
  }

  /** Check the append before reading the saved change. Neither reply may outlive the screen. */
  private async send(pending: PendingSession): Promise<void>
  {
    this.active.set(pending);
    const command = {
      id: pending.commandId,
      conversationId: pending.conversationId,
      assistantId: pending.assistantId,
      mode: ConversationMode.Assistant,
      payingGroupId: pending.payingGroupId,
    };
    const options: RequestInit = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
      signal: this.request.signal,
    };
    try
    {
      const response = await fetch(conversationPath, options);
      if (this.request.signal.aborted || this.refusedWrite(response.status))
        return;
      if (!response.ok)
        throw new Error('Session receipt unavailable');
      appendReceiptSchema.parse(await response.json());
      if (this.request.signal.aborted)
        return;
      this.active.set({ ...pending, stage: SessionStage.Recorded });
      this.message.set('Your private session was recorded.');
    }
    catch (error)
    {
      if (this.request.signal.aborted)
        return;
      const cause = error instanceof SyntaxError
        ? RequestProblem.InvalidJson
        : RequestProblem.RequestFailed;
      console.warn('Shared session receipt unavailable', { cause });
      this.active.set({ ...pending, stage: SessionStage.Unconfirmed });
      this.message.set('We could not tell whether the session was recorded. ' +
        'Check its status before starting again.');
    }
    if (this.pending()?.stage === SessionStage.Recorded)
      await this.checkStatus();
    if (!this.request.signal.aborted)
      this.controls.focusPendingStatus();
  }

  /** Only a definite refusal permits the member to choose another payer immediately. */
  private refusedWrite(status: number): boolean
  {
    if (status === 401)
    {
      this.clearAccess();
      return true;
    }
    if (status !== 400 && status !== 403 && status !== 409)
      return false;

    this.active.set(undefined);
    const payerChanged =
      'The server refused this session because its paying group no longer matches the assistant. ' +
      'Refresh the list before choosing again.';
    const refusal = 'The server refused this session. Refresh the list and choose again.';
    const message = status === 403 ? payerChanged : refusal;
    this.message.set(message);
    return true;
  }

  /** Open only this creation command once both the conversation and permission are current. */
  private async applyStatus(response: Response, pending: PendingSession): Promise<void>
  {
    if (response.status === 401)
    {
      this.clearAccess();
      return;
    }
    if (response.status === 403 || response.status === 404)
    {
      this.keepMissingSession(pending);
      return;
    }
    if (!response.ok)
      throw new Error('Session status unavailable');
    const change = chatChangeSchema.parse(await response.json());
    if (this.request.signal.aborted)
      return;
    if (change.conversationId !== pending.conversationId ||
        change.commandId !== pending.commandId || change.type !== ConversationEvent.Created)
    {
      this.active.set({ ...pending, stage: SessionStage.Unconfirmed });
      this.message.set('We could not confirm this session. Check its status before starting another.');
      return;
    }
    const projection = change.projection;
    if (!bothProjectionsCurrent(projection))
    {
      this.active.set({ ...pending, stage: SessionStage.Applying });
      this.message.set('Your session is still being applied. Check its status again shortly.');
      return;
    }
    this.active.set(undefined);
    this.message.set('Your private conversation is open.');
    this.controls.openSession(pending.conversationId);
  }

  /** A missing change can mean the read model has yet to catch up with a confirmed append. */
  private keepMissingSession(pending: PendingSession): void
  {
    if (pending.stage === SessionStage.Recorded)
    {
      this.active.set(pending);
      this.message.set('Your private session was recorded, but its status could not be read yet.');
      return;
    }
    this.active.set({ ...pending, stage: SessionStage.Unconfirmed });
    this.message.set('The session change was not recorded. You can send the same request again.');
  }

  /** Drop private details before returning focus to the heading. */
  private clearAccess(): void
  {
    this.close();
    this.refused.set(true);
    this.message.set('Your access changed. Shared assistant details were cleared.');
    this.controls.focusHeading();
  }
}
