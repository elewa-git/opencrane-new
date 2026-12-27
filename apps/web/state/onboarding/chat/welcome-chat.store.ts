/** @file Resume the saved welcome and check access before offering an assistant chat. */
import { signal } from '@angular/core';
import { chatContextSchema } from '@opencrane/protocol-chat-context';
import {
  savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema,
} from '@opencrane/protocol-agents-welcome';
import { welcomeStartSchema } from '@opencrane/protocol-agents-welcome/commands';
import type { SavedWelcome, WelcomeCommand } from '@opencrane/protocol-agents-welcome/types';
import { unknownSurveyStatusSchema } from '@opencrane/protocol-agents-survey';
import { WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';
import { surveyStepCount } from '@opencrane/protocol-agents-survey/choices';
import { WelcomeEvent, WelcomeVariant } from '@opencrane/protocol-agents-welcome/choices';
import { maximumAnswerBytes } from '../onboarding.types';
import { ProgressKind } from '../progress/onboarding-progress.types';
import { SetupAction } from '../requests/onboarding-command.types';
import { postOnboardingCommand } from '../requests/onboarding-command';
import { readOnboardingReply } from '../requests/onboarding-reply';
import { OnboardingProgressStore } from '../progress/onboarding-progress.store';
import { WorkspaceAddress } from '../../navigation/workspace/workspace-addresses';
import { WelcomeArchiveStore } from './welcome-archive.store';
import {
  OnboardingRoute,
  onboardingReceiptPath,
} from '@opencrane/protocol-agents-onboarding/routes';
import {
  ChatAccess, type ChatReadiness, type PendingWelcome, WelcomeRead,
  WelcomeState,
} from './welcome-chat.types';

const chatTimeoutMs = 15_000;
const maximumCompletionChecks = 6;
const completionDelayMs = 2_500;
const welcomeRequired = 'welcome';
const chatUnavailable = WelcomeState.Unavailable;
const firstWelcomeScript = welcomeStartSchema.shape.scriptVersion.value;

/** Keep survey, persona and no-assistant welcomes independent of the chat context. */
function needsChatCheck(saved: SavedWelcome): boolean
{
  if (saved.status === WelcomeStatus.NotStarted) {
    return saved.assistantAssigned && saved.requiredStep === null;
  }
  return saved.variant === WelcomeVariant.Assistant;
}

/** Track one visit through setup, a saved answer and confirmation of completion. */
export class WelcomeChatStore
{
  private readonly onboarding = new OnboardingProgressStore(welcomeProgressSchema);
  private completionTimer: ReturnType<typeof setTimeout> | null = null;
  private completionChecks = 0;
  private startedHere = false;
  private request = new AbortController();
  private pending: PendingWelcome | null = null;

  private readonly stateValue = signal<WelcomeState>(WelcomeState.Loading);
  private readonly savedValue = signal<SavedWelcome | null>(null);
  private readonly draftValue = signal('');
  private readonly navigationOpenValue = signal(false);
  private readonly assignedValue = signal<boolean | null>(null);
  private readonly resumedValue = signal(false);
  private readonly chatReadinessValue = signal<ChatReadiness | null>(null);
  private readonly stillSavingValue = signal(false);

  /** Choose which step, recovery action or completed view to display. */
  readonly state = this.stateValue.asReadonly();
  /** Expose the last checked welcome record while access is valid. */
  readonly saved = this.savedValue.asReadonly();
  /** Keep the current answer in memory until submission or cancellation. */
  readonly draft = this.draftValue.asReadonly();
  /** Indicate whether the member has opened the navigation menu. */
  readonly navigationOpen = this.navigationOpenValue.asReadonly();
  /** Show whether an assistant is assigned once the check completes. */
  readonly assigned = this.assignedValue.asReadonly();
  /** Welcome the member back when reopening an existing question. */
  readonly resumed = this.resumedValue.asReadonly();
  /** Offer a first chat only after the required access check. */
  readonly chatReadiness = this.chatReadinessValue.asReadonly();
  /** Indicate when confirmation is taking longer than expected. */
  readonly stillSaving = this.stillSavingValue.asReadonly();
  /** Handle archive choices separately from the saved answer. */
  readonly archive = new WelcomeArchiveStore(this.denied.bind(this));

  /** Cancel pending checks and clear private answers when leaving the welcome page. */
  close(): void
  {
    this.clearCompletionTimer();
    this.request.abort();
    this.clearPrivateWords();
  }

  /** Read the saved welcome after the first render. */
  begin(): Promise<void>
  {
    return this.load();
  }

  /**
   * Remove personal answers, saved history and chat readiness when the welcome state is cleared.
   */
  private clearPrivateWords(): void
  {
    this.savedValue.set(null);
    this.draftValue.set('');
    this.onboarding.clear();
    this.assignedValue.set(null);
    this.archive.clear();
    this.chatReadinessValue.set(null);
  }

  /** Clear saved words and stop later replies when the session or permission ends. */
  private denied(status: number): boolean
  {
    if (status !== 401 && status !== 403)
      return false;
    this.clearCompletionTimer();
    this.request.abort();
    this.clearPrivateWords();
    this.pending = null;
    this.stateValue.set(status === 401 ? WelcomeState.SignedOut : WelcomeState.Refused);
    return true;
  }

  /** Check enrolment before exposing saved words or opening the next welcome step. */
  private async load(reason: WelcomeRead = WelcomeRead.Entry): Promise<void>
  {
    const previousReadiness = this.chatReadiness();
    this.clearCompletionTimer();
    this.request.abort();
    const request = new AbortController();
    this.request = request;
    this.clearPrivateWords();
    this.stateValue.set(WelcomeState.Loading);
    try {
      const response = await fetch(OnboardingRoute.Welcome, {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || this.denied(response.status))
        return;
      if (!response.ok)
        throw new Error('Welcome read unavailable');
      const saved = savedWelcomeSchema.parse(await response.json());
      if (request.signal.aborted)
        return;
      const previous = reason === WelcomeRead.Continue ? previousReadiness : null;
      if (!await this.allowWelcome(saved, request, previous) || request.signal.aborted)
        return;
      await this.loadExtra(saved, request);
      if (request.signal.aborted)
        return;
      this.showSaved(saved, reason === WelcomeRead.Changed);
    } catch {
      if (!request.signal.aborted)
        this.stateValue.set(WelcomeState.Unavailable);
    }
  }

  /**
   * Reuse the first check while saving or polling this welcome. Check again at completion
   * because permission to open a first chat may have changed.
   */
  private async allowWelcome(saved: SavedWelcome, request: AbortController,
    previous: ChatReadiness | null): Promise<boolean>
  {
    if (!needsChatCheck(saved))
      return true;
    const carried = previous?.kind === ChatAccess.Ready && saved.status !== WelcomeStatus.Completed;
    const readiness = carried ? previous : await this.readChat(request);
    if (request.signal.aborted || !readiness)
      return false;
    this.chatReadinessValue.set(readiness);
    if (readiness.kind === ChatAccess.Ready)
      return true;
    this.stateValue.set(WelcomeState.Setup);
    return false;
  }

  /** Obtain the generation for an active question or the assignment for a new welcome. */
  private async loadExtra(saved: SavedWelcome, request: AbortController): Promise<void>
  {
    if (saved.status === WelcomeStatus.Active)
      await this.loadGeneration(saved, request);
    if (saved.status === WelcomeStatus.NotStarted)
      this.assignedValue.set(saved.assistantAssigned);
  }

  /** Use the recorded generation if the saved question already includes it. */
  private async loadGeneration(saved: SavedWelcome,
    request: AbortController): Promise<void>
  {
    if (saved.status !== WelcomeStatus.Active || saved.generation)
      return;
    await this.readProgress(request);
  }

  /** Ignore a cancelled reply before deciding whether access has ended. */
  private async readProgress(request: AbortController)
  {
    const reply = await this.onboarding.refresh(request.signal);
    if (request.signal.aborted || reply.kind === ProgressKind.Cancelled)
      return;
    if (reply.kind === ProgressKind.Refused) {
      if (this.denied(reply.status))
        return;
      throw new Error('Progress unavailable');
    }
    return reply.progress;
  }

  /** Resume the saved step and poll only while the server is still completing setup. */
  private showSaved(saved: SavedWelcome, changed: boolean): void
  {
    this.savedValue.set(saved);
    this.resumedValue.set(saved.status === WelcomeStatus.Active && !this.startedHere);
    if (changed)
      this.stateValue.set(WelcomeState.Changed);
    else if (saved.status === WelcomeStatus.NotStarted) {
      this.stateValue.set(saved.requiredStep ?? WelcomeState.Start);
    }
    else if (saved.status === WelcomeStatus.Completed)
      this.stateValue.set(WelcomeState.Completed);
    else if (saved.status === WelcomeStatus.Pending)
      this.stateValue.set(WelcomeState.Pending);
    else
      this.stateValue.set(WelcomeState.Active);
    if (this.state() === WelcomeState.Pending)
      this.scheduleCompletionCheck();
    else {
      this.clearCompletionTimer();
      this.completionChecks = 0;
      this.stillSavingValue.set(false);
    }
    if (saved.status === WelcomeStatus.Completed) {
      void this.archive.load(saved.welcomeId, this.request.signal);
    }
  }

  /** Allow the welcome only when the assigned assistant is ready or welcome is due. */
  private async readChat(request: AbortController): Promise<ChatReadiness | undefined>
  {
    this.stateValue.set(WelcomeState.CheckingChat);
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(chatTimeoutMs)]);
      const response = await fetch('/api/chat', { cache: 'no-store', signal });
      if (request.signal.aborted || this.denied(response.status))
        return;
      if (!response.ok)
        throw new Error('Chat setup unavailable');
      const context = chatContextSchema.parse(await response.json());
      if (request.signal.aborted)
        return;
      const issue = context.personalChatIssue;
      if (context.assistantId && (!issue || issue === welcomeRequired)) {
        return { kind: ChatAccess.Ready, firstChatReady: !issue };
      }
      const reason = issue && issue !== welcomeRequired ? issue : chatUnavailable;
      return { kind: ChatAccess.Blocked, issue: reason, role: context.role };
    } catch (error) {
      if (request.signal.aborted)
        return;
      const cause = error instanceof Error ? error.name : typeof error;
      console.warn('Could not check personal chat', { cause });
      return { kind: ChatAccess.Blocked, issue: chatUnavailable };
    }
  }

  /** Wait for the server to record completion before offering the next action. */
  private scheduleCompletionCheck(): void
  {
    if (this.completionChecks >= maximumCompletionChecks) {
      this.stillSavingValue.set(true);
      return;
    }
    this.completionTimer = setTimeout(this.checkCompletion.bind(this), completionDelayMs);
  }

  /** Poll only for the result of the saved answer and keep its checked chat access. */
  private checkCompletion(): void
  {
    this.completionChecks += 1;
    void this.load(WelcomeRead.Continue);
  }

  /** Prevent a delayed check from reopening a finished or abandoned welcome. */
  private clearCompletionTimer(): void
  {
    if (this.completionTimer === null) {
      return;
    }
    clearTimeout(this.completionTimer);
    this.completionTimer = null;
  }

  /** Return to the conversation list that contains this saved welcome. */
  listHref(): string
  {
    const row = this.archive.row();
    return row?.archived ? WorkspaceAddress.Archived : WorkspaceAddress.Conversations;
  }

  /** Request the opposite archive choice against the saved welcome row. */
  changeArchive(): void
  {
    void this.archive.change(this.request.signal);
  }

  /** Check a pending archive change without sending it again. */
  checkArchive(): void
  {
    void this.archive.check(this.request.signal);
  }

  /** Refresh the archive choice only for a completed welcome. */
  reloadArchive(): void
  {
    const saved = this.saved();
    if (saved?.status !== WelcomeStatus.Completed)
      return;
    void this.archive.load(saved.welcomeId, this.request.signal);
  }

  /** Keep the typed answer ready for an explicit submission. */
  edit(text: string): void
  {
    this.draftValue.set(text);
  }

  /** Show or dismiss workspace navigation without losing the typed answer. */
  setNavigationOpen(open: boolean): void
  {
    this.navigationOpenValue.set(open);
  }

  /** Start only after enrolment and assistant readiness have both been checked. */
  async start(variant: WelcomeVariant): Promise<void>
  {
    if (this.state() !== WelcomeState.Start)
      return;
    if (variant === WelcomeVariant.Assistant && this.chatReadiness()?.kind !== ChatAccess.Ready)
      return;
    this.stateValue.set(WelcomeState.Saving);
    const request = this.request;
    try {
      const progress = await this.readProgress(request);
      if (!progress || request.signal.aborted)
        return;
      if (progress.survey.steps.length !== surveyStepCount) {
        this.stateValue.set(WelcomeState.Survey);
        return;
      }
      const body: WelcomeCommand = { operation: SetupAction.Start,
        commandId: crypto.randomUUID(), generation: progress.survey.generation,
        expectedPosition: progress.survey.position, scriptVersion: firstWelcomeScript, variant };
      if (variant === WelcomeVariant.Assistant) {
        const approval = progress.approval;
        if (!approval) {
          this.stateValue.set(WelcomeState.Persona);
          return;
        }
        body.revision = approval.revision;
        body.revisionId = approval.revisionId;
      }
      await this.send(body);
    } catch {
      if (!request.signal.aborted)
        this.stateValue.set(WelcomeState.Unavailable);
    }
  }

  /** Submit one bounded answer for the saved question and survey generation. */
  submit(): void
  {
    const saved = this.saved();
    if (this.state() !== WelcomeState.Active || !saved || saved.status !== WelcomeStatus.Active)
      return;
    const generation = saved.generation ?? this.onboarding.progress()?.survey.generation;
    if (!saved.nextStep || !saved.question || !generation)
      return;
    const draft = this.draft();
    const answer = saved.variant === WelcomeVariant.WithoutAssistant ? saved.question : draft.trim();
    if (!answer)
      return;
    const encoder = new TextEncoder();
    const bytes = encoder.encode(answer);
    if (bytes.byteLength > maximumAnswerBytes)
      return;
    const body: WelcomeCommand = { operation: SetupAction.Answer, commandId: crypto.randomUUID(),
      generation, expectedPosition: saved.position,
      scriptVersion: saved.scriptVersion, welcomeId: saved.welcomeId,
      stepId: saved.nextStep, stepNumber: 1, answer };
    this.stateValue.set(WelcomeState.Saving);
    void this.send(body);
  }

  /** Send one welcome command and keep its reference if the outcome is uncertain. */
  private async send(body: WelcomeCommand): Promise<void>
  {
    const request = this.request;
    // Keep only the receipt reference. An answer can contain private text.
    this.pending = { commandId: body.commandId, operation: body.operation };
    try {
      const response = await postOnboardingCommand(body, request.signal);
      if (request.signal.aborted || this.denied(response.status))
        return;
      if (response.status === 409) {
        this.pending = null;
        await this.load(WelcomeRead.Changed);
        return;
      }
      if (response.ok) {
        await this.confirm(response, request);
        return;
      }
      // An unreadable reply leaves the outcome uncertain. A readable refusal ends the check.
      const unconfirmed = unknownSurveyStatusSchema.safeParse(await response.json());
      if (request.signal.aborted)
        return;
      this.stateValue.set(unconfirmed.success ? WelcomeState.Unconfirmed : WelcomeState.Unavailable);
    } catch {
      if (!request.signal.aborted)
        this.stateValue.set(WelcomeState.Unconfirmed);
    }
  }

  /** Use only a receipt for the current command to reopen the saved welcome. */
  private async confirm(response: Response, request: AbortController): Promise<void>
  {
    const receipt = await readOnboardingReply(response, welcomeReceiptSchema);
    if (request.signal.aborted)
      return;
    const pending = this.pending;
    const expected = pending?.operation === SetupAction.Start ? WelcomeEvent.Started
      : WelcomeEvent.Answered;
    if (!receipt || !pending || receipt.commandId !== pending.commandId ||
        receipt.operation !== expected) {
      this.stateValue.set(WelcomeState.Unconfirmed);
      return;
    }
    if (pending.operation === SetupAction.Start)
      this.startedHere = true;
    this.pending = null;
    await this.load(WelcomeRead.Continue);
  }

  /** Read the original command after an uncertain result without sending it again. */
  async checkStatus(): Promise<void>
  {
    const commandId = this.pending?.commandId;
    if (this.state() !== WelcomeState.Unconfirmed || !commandId)
      return;
    const request = this.request;
    this.stateValue.set(WelcomeState.Saving);
    try {
      const response = await fetch(onboardingReceiptPath(commandId), {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || this.denied(response.status))
        return;
      if (!response.ok) {
        this.stateValue.set(WelcomeState.Unconfirmed);
        return;
      }
      await this.confirm(response, request);
    } catch {
      if (!request.signal.aborted)
        this.stateValue.set(WelcomeState.Unconfirmed);
    }
  }

  /** Recheck something the visitor requested without sending another answer. */
  refresh(): void
  {
    void this.load(this.state() === WelcomeState.Pending ? WelcomeRead.Continue : WelcomeRead.Entry);
  }
}
