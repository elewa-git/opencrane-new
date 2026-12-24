/** @file Resume the saved welcome and check access before offering an assistant chat. */
import { signal } from '@angular/core';
import {
  chatContextSchema, savedWelcomeSchema, welcomeProgressSchema, welcomeReceiptSchema,
  unknownSurveyStatusSchema, type ChatContext, type SavedWelcome, type WelcomeCommand,
} from '@opencrane/protocol';
import { postOnboardingCommand } from '../requests/onboarding-command';
import { readOnboardingReply } from '../requests/onboarding-reply';
import { OnboardingProgressStore } from '../progress/onboarding-progress.store';
import { WelcomeArchiveStore } from './welcome-archive.store';

type ScreenState = 'loading' | 'checking_chat' | 'chat_setup' | 'start' | 'survey' | 'persona'
  | 'active' | 'saving' | 'unknown' | 'pending' | 'completed' | 'changed' | 'unavailable'
  | 'signed_out' | 'refused';
type WelcomeRead = 'entry' | 'continue' | 'changed';
type ChatReadiness = { kind: 'ready'; firstChatReady: boolean } |
  { kind: 'blocked'; issue: NonNullable<ChatContext['personalChatIssue']>; role?: ChatContext['role'] };

/** Keep survey, persona and no-assistant welcomes independent of the chat context. */
function needsChatCheck(saved: SavedWelcome): boolean {
  if (saved.status === 'not_started') {
    return saved.assistantAssigned && saved.requiredStep === null;
  }
  return saved.variant === 'assistant';
}

/** Track one visit through setup, a saved answer and confirmation of completion. */
export class WelcomeChatStore {
  private readonly onboarding = new OnboardingProgressStore(welcomeProgressSchema);
  private completionTimer: ReturnType<typeof setTimeout> | null = null;
  private completionChecks = 0;
  private startedHere = false;
  private request = new AbortController();
  private pending: Pick<WelcomeCommand, 'commandId' | 'operation'> | null = null;

  private readonly stateValue = signal<ScreenState>('loading');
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
  close(): void {
    this.clearCompletionTimer();
    this.request.abort();
    this.clearPrivateWords();
  }

  /** Read the saved welcome after the first render. */
  begin(): Promise<void> {
    return this.load();
  }

  /**
   * Remove personal answers, saved history and chat readiness when the welcome state is cleared.
   */
  private clearPrivateWords(): void {
    this.savedValue.set(null);
    this.draftValue.set('');
    this.onboarding.clear();
    this.assignedValue.set(null);
    this.archive.clear();
    this.chatReadinessValue.set(null);
  }

  /** Clear saved words and stop later replies when the session or permission ends. */
  private denied(status: number): boolean {
    if (status !== 401 && status !== 403) return false;
    this.clearCompletionTimer();
    this.request.abort();
    this.clearPrivateWords();
    this.pending = null;
    this.stateValue.set(status === 401 ? 'signed_out' : 'refused');
    return true;
  }

  /** Check enrolment before exposing saved words or opening the next welcome step. */
  private async load(reason: WelcomeRead = 'entry'): Promise<void> {
    const previousReadiness = this.chatReadiness();
    this.clearCompletionTimer();
    this.request.abort();
    const request = new AbortController();
    this.request = request;
    this.clearPrivateWords();
    this.stateValue.set('loading');
    try {
      const response = await fetch('/api/onboarding/welcome', {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || this.denied(response.status)) return;
      if (!response.ok) throw new Error('Welcome read unavailable');
      const saved = savedWelcomeSchema.parse(await response.json());
      if (request.signal.aborted) return;
      const previous = reason === 'continue' ? previousReadiness : null;
      if (!await this.allowWelcome(saved, request, previous) || request.signal.aborted) return;
      await this.loadExtra(saved, request);
      if (request.signal.aborted) return;
      this.showSaved(saved, reason === 'changed');
    } catch {
      if (!request.signal.aborted) this.stateValue.set('unavailable');
    }
  }

  /**
   * Reuse the first check while saving or polling this welcome. Check again at completion
   * because permission to open a first chat may have changed.
   */
  private async allowWelcome(saved: SavedWelcome, request: AbortController,
    previous: ChatReadiness | null): Promise<boolean> {
    if (!needsChatCheck(saved)) return true;
    const carried = previous?.kind === 'ready' && saved.status !== 'completed';
    const readiness = carried ? previous : await this.readChat(request);
    if (request.signal.aborted || !readiness) return false;
    this.chatReadinessValue.set(readiness);
    if (readiness.kind === 'ready') return true;
    this.stateValue.set('chat_setup');
    return false;
  }

  /** Obtain the generation for an active question or the assignment for a new welcome. */
  private async loadExtra(saved: SavedWelcome, request: AbortController): Promise<void> {
    if (saved.status === 'welcome_active') await this.loadGeneration(saved, request);
    if (saved.status === 'not_started') this.assignedValue.set(saved.assistantAssigned);
  }

  /** Use the recorded generation if the saved question already includes it. */
  private async loadGeneration(saved: SavedWelcome,
    request: AbortController): Promise<void> {
    if (saved.status !== 'welcome_active' || saved.generation) return;
    await this.readProgress(request);
  }

  /** Ignore a cancelled reply before deciding whether access has ended. */
  private async readProgress(request: AbortController) {
    const reply = await this.onboarding.refresh(request.signal);
    if (request.signal.aborted || reply.kind === 'cancelled') return;
    if (reply.kind === 'refused') {
      if (this.denied(reply.status)) return;
      throw new Error('Progress unavailable');
    }
    return reply.progress;
  }

  /** Resume the saved step and poll only while the server is still completing setup. */
  private showSaved(saved: SavedWelcome, changed: boolean): void {
    this.savedValue.set(saved);
    this.resumedValue.set(saved.status === 'welcome_active' && !this.startedHere);
    if (changed) this.stateValue.set('changed');
    else if (saved.status === 'not_started') {
      this.stateValue.set(saved.requiredStep ?? 'start');
    }
    else if (saved.status === 'completed') this.stateValue.set('completed');
    else if (saved.status === 'completion_pending') this.stateValue.set('pending');
    else this.stateValue.set('active');
    if (this.state() === 'pending') this.scheduleCompletionCheck();
    else {
      this.clearCompletionTimer();
      this.completionChecks = 0;
      this.stillSavingValue.set(false);
    }
    if (saved.status === 'completed') {
      void this.archive.load(saved.welcomeId, this.request.signal);
    }
  }

  /** Allow the welcome only when the assigned assistant is ready or welcome is due. */
  private async readChat(request: AbortController): Promise<ChatReadiness | undefined> {
    this.stateValue.set('checking_chat');
    try {
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
      const response = await fetch('/api/chat', { cache: 'no-store', signal });
      if (request.signal.aborted || this.denied(response.status)) return;
      if (!response.ok) throw new Error('Chat setup unavailable');
      const context = chatContextSchema.parse(await response.json());
      if (request.signal.aborted) return;
      const issue = context.personalChatIssue;
      if (context.assistantId && (!issue || issue === 'welcome')) {
        return { kind: 'ready', firstChatReady: !issue };
      }
      const reason = issue && issue !== 'welcome' ? issue : 'unavailable';
      return { kind: 'blocked', issue: reason, role: context.role };
    } catch (error) {
      if (request.signal.aborted) return;
      const cause = error instanceof Error ? error.name : 'Unknown';
      console.warn('Could not check personal chat', { cause });
      return { kind: 'blocked', issue: 'unavailable' };
    }
  }

  /** Wait for the server to record completion before offering the next action. */
  private scheduleCompletionCheck(): void {
    if (this.completionChecks >= 6) {
      this.stillSavingValue.set(true);
      return;
    }
    this.completionTimer = setTimeout(this.checkCompletion.bind(this), 2500);
  }

  /** Poll only for the result of the saved answer and keep its checked chat access. */
  private checkCompletion(): void {
    this.completionChecks += 1;
    void this.load('continue');
  }

  /** Prevent a delayed check from reopening a finished or abandoned welcome. */
  private clearCompletionTimer(): void {
    if (this.completionTimer === null) {
      return;
    }
    clearTimeout(this.completionTimer);
    this.completionTimer = null;
  }

  /** Return to the conversation list that contains this saved welcome. */
  listHref(): string {
    return this.archive.row()?.archived
      ? '/workspace/conversations?section=archived' : '/workspace/conversations';
  }

  /** Request the opposite archive choice against the saved welcome row. */
  changeArchive(): void {
    void this.archive.change(this.request.signal);
  }

  /** Check a pending archive change without sending it again. */
  checkArchive(): void {
    void this.archive.check(this.request.signal);
  }

  /** Refresh the archive choice only for a completed welcome. */
  reloadArchive(): void {
    const saved = this.saved();
    if (saved?.status !== 'completed') return;
    void this.archive.load(saved.welcomeId, this.request.signal);
  }

  /** Keep the typed answer ready for an explicit submission. */
  edit(text: string): void {
    this.draftValue.set(text);
  }

  /** Show or dismiss workspace navigation without losing the typed answer. */
  setNavigationOpen(open: boolean): void {
    this.navigationOpenValue.set(open);
  }

  /** Start only after enrolment and assistant readiness have both been checked. */
  async start(variant: 'assistant' | 'no_assistant'): Promise<void> {
    if (this.state() !== 'start') return;
    if (variant === 'assistant' && this.chatReadiness()?.kind !== 'ready') return;
    this.stateValue.set('saving');
    const request = this.request;
    try {
      const progress = await this.readProgress(request);
      if (!progress || request.signal.aborted) return;
      if (progress.survey.steps.length !== 4) {
        this.stateValue.set('survey');
        return;
      }
      const body: WelcomeCommand = { operation: 'start',
        commandId: crypto.randomUUID(), generation: progress.survey.generation,
        expectedPosition: progress.survey.position, scriptVersion: 'welcome-v1', variant };
      if (variant === 'assistant') {
        const approval = progress.approval;
        if (!approval) {
          this.stateValue.set('persona');
          return;
        }
        body.revision = approval.revision;
        body.revisionId = approval.revisionId;
      }
      await this.send(body);
    } catch {
      if (!request.signal.aborted) this.stateValue.set('unavailable');
    }
  }

  /** Submit one bounded answer for the saved question and survey generation. */
  submit(): void {
    const saved = this.saved();
    if (this.state() !== 'active' || !saved || saved.status !== 'welcome_active') return;
    const generation = saved.generation ?? this.onboarding.progress()?.survey.generation;
    if (!saved.nextStep || !saved.question || !generation) return;
    const answer = saved.variant === 'no_assistant' ? saved.question : this.draft().trim();
    if (!answer || new TextEncoder().encode(answer).length > 4096) return;
    const body: WelcomeCommand = { operation: 'answer', commandId: crypto.randomUUID(),
      generation, expectedPosition: saved.position,
      scriptVersion: saved.scriptVersion, welcomeId: saved.welcomeId,
      stepId: saved.nextStep, stepNumber: 1, answer };
    this.stateValue.set('saving');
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
      if (request.signal.aborted || this.denied(response.status)) return;
      if (response.status === 409) {
        this.pending = null;
        await this.load('changed');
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
      this.stateValue.set(unconfirmed.success ? 'unknown' : 'unavailable');
    } catch {
      if (!request.signal.aborted) this.stateValue.set('unknown');
    }
  }

  /** Use only a receipt for the current command to reopen the saved welcome. */
  private async confirm(response: Response, request: AbortController): Promise<void>
  {
    const receipt = await readOnboardingReply(response, welcomeReceiptSchema);
    if (request.signal.aborted)
      return;
    const pending = this.pending;
    const expected = pending?.operation === 'start' ? 'onboarding.welcome_started'
      : 'onboarding.welcome_answer_recorded';
    if (!receipt || !pending || receipt.commandId !== pending.commandId ||
        receipt.operation !== expected) {
      this.stateValue.set('unknown');
      return;
    }
    if (pending.operation === 'start')
      this.startedHere = true;
    this.pending = null;
    await this.load('continue');
  }

  /** Read the original command after an uncertain result without sending it again. */
  async checkStatus(): Promise<void> {
    const commandId = this.pending?.commandId;
    if (this.state() !== 'unknown' || !commandId) return;
    const request = this.request;
    this.stateValue.set('saving');
    try {
      const response = await fetch(`/api/personal/changes/${commandId}`, {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || this.denied(response.status)) return;
      if (!response.ok) {
        this.stateValue.set('unknown');
        return;
      }
      await this.confirm(response, request);
    } catch {
      if (!request.signal.aborted) this.stateValue.set('unknown');
    }
  }

  /** Recheck something the visitor requested without sending another answer. */
  refresh(): void {
    void this.load(this.state() === 'pending' ? 'continue' : 'entry');
  }
}
