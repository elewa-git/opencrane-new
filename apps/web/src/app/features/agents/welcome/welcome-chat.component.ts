import { afterRenderEffect, afterNextRender, ChangeDetectionStrategy, Component,
  ElementRef, signal, viewChild, type OnDestroy }
  from '@angular/core';
import { ChatSetup } from '../../../ui/chat-setup';
import { BrandMark } from '../../../ui/brand-mark';
import { chatContextSchema, type ChatContext } from '@opencrane/protocol';
import { DatePipe } from '@angular/common';
import { z } from 'zod';
import { NavigationMenu } from '../../../ui/navigation-menu';
import { WelcomeArchive } from '../../../../../state/onboarding/welcome-archive.store';

const savedWelcomeSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('not_started'), nextStep: z.null(), answered: z.literal(0),
    assistantAssigned: z.boolean(), requiredStep: z.enum(['survey', 'persona']).nullable() }),
  z.object({
    status: z.enum(['welcome_active', 'completion_pending', 'completed']),
    welcomeId: z.string(), scriptVersion: z.literal('welcome-v1'),
    variant: z.enum(['assistant', 'no_assistant']),
    assignmentStatus: z.string(), generation: z.number().int().positive().optional(),
    position: z.number().int().nonnegative(), answered: z.number().int(),
    nextStep: z.enum(['weekly_help', 'continue_to_workspace']).nullable(),
    question: z.string().nullable(), answer: z.string().nullable(),
    startedAt: z.iso.datetime(), completedAt: z.iso.datetime().nullable(),
  }),
]);
const progressSchema = z.object({
  survey: z.object({ generation: z.number().int().positive(),
    position: z.number().int().nonnegative(), steps: z.array(z.unknown()) }),
  approval: z.object({ revision: z.number().int().positive(),
    revisionId: z.string() }).nullable(),
});
const receiptSchema = z.object({ status: z.enum(['confirmed', 'completion_pending']),
  commandId: z.string(), operation: z.enum(['onboarding.welcome_started',
    'onboarding.welcome_answer_recorded']) });
type SavedWelcome = z.infer<typeof savedWelcomeSchema>;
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

@Component({
  selector: 'oc-welcome-chat',
  imports: [DatePipe, NavigationMenu, ChatSetup, BrandMark],
  templateUrl: './welcome-chat.component.html',
  styleUrl: './welcome-chat.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WelcomeChat implements OnDestroy {
  protected readonly state = signal<ScreenState>('loading');
  protected readonly saved = signal<SavedWelcome | null>(null);
  protected readonly draft = signal('');
  protected readonly archive = new WelcomeArchive(this.denied.bind(this));
  protected readonly navigationOpen = signal(false);
  protected readonly navigationOpener = viewChild<ElementRef<HTMLButtonElement>>('menuOpener');
  protected readonly assigned = signal<boolean | null>(null);
  protected readonly resumed = signal(false);
  protected readonly chatReadiness = signal<ChatReadiness | null>(null);
  protected readonly setupPage = viewChild<ElementRef<HTMLElement>>('setupPage');
  protected readonly stillSaving = signal(false);
  private readonly answer = viewChild<ElementRef<HTMLTextAreaElement>>('answer');
  private completionTimer: ReturnType<typeof setTimeout> | null = null;
  private completionChecks = 0;
  private startedHere = false;
  private request = new AbortController();
  private commandId: string | null = null;
  private operation: 'start' | 'answer' | null = null;
  private generation: number | null = null;

  /** Wait for the welcome view to render before starting the survey or focusing an answer. */
  constructor() {
    afterNextRender(this.begin.bind(this));
    afterRenderEffect(this.focusComposer.bind(this));
  }

  /**
   * Place the cursor in a newly rendered answer field without scrolling the question out of view.
   */
  private focusComposer(): void {
    // Only focus a newly rendered question so Escape can return to the menu button.
    this.answer()?.nativeElement.focus({ preventScroll: true });
  }

  /** Cancel pending checks and clear private answers when leaving the welcome page. */
  ngOnDestroy(): void {
    this.clearCompletionTimer();
    this.request.abort();
    this.clearPrivateWords();
  }

  /** Read the saved welcome after the first render. */
  private begin(): void {
    void this.load();
  }

  /**
   * Remove personal answers, saved history and chat readiness when the welcome state is cleared.
   */
  private clearPrivateWords(): void {
    this.saved.set(null);
    this.draft.set('');
    this.generation = null;
    this.assigned.set(null);
    this.archive.clear();
    this.chatReadiness.set(null);
  }

  /** Clear saved words and stop later replies when the session or permission ends. */
  private denied(status: number): boolean {
    if (status !== 401 && status !== 403) return false;
    this.clearCompletionTimer();
    this.request.abort();
    this.clearPrivateWords();
    this.commandId = null;
    this.operation = null;
    this.state.set(status === 401 ? 'signed_out' : 'refused');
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
    this.state.set('loading');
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
      if (!request.signal.aborted) this.state.set('unavailable');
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
    this.chatReadiness.set(readiness);
    if (readiness.kind === 'ready') return true;
    this.state.set('chat_setup');
    return false;
  }

  /** Obtain the generation for an active question or the assignment for a new welcome. */
  private async loadExtra(saved: SavedWelcome, request: AbortController): Promise<void> {
    if (saved.status === 'welcome_active') await this.loadGeneration(saved, request);
    if (saved.status === 'not_started') this.assigned.set(saved.assistantAssigned);
  }

  /** Recover the saved survey generation before allowing an answer to be sent. */
  private async loadGeneration(saved: SavedWelcome,
    request: AbortController): Promise<void> {
    if (saved.status !== 'welcome_active') return;
    if (saved.generation) {
      this.generation = saved.generation;
      return;
    }
    const response = await fetch('/api/onboarding', { cache: 'no-store', signal: request.signal });
    if (request.signal.aborted || this.denied(response.status)) return;
    if (!response.ok) throw new Error('Progress unavailable');
    const progress = progressSchema.parse(await response.json());
    if (!request.signal.aborted) this.generation = progress.survey.generation;
  }

  /** Resume the saved step and poll only while the server is still completing setup. */
  private showSaved(saved: SavedWelcome, changed: boolean): void {
    this.saved.set(saved);
    this.resumed.set(saved.status === 'welcome_active' && !this.startedHere);
    if (changed) this.state.set('changed');
    else if (saved.status === 'not_started') {
      this.state.set(saved.requiredStep ?? 'start');
    }
    else if (saved.status === 'completed') this.state.set('completed');
    else if (saved.status === 'completion_pending') this.state.set('pending');
    else this.state.set('active');
    if (this.state() === 'pending') this.scheduleCompletionCheck();
    else {
      this.clearCompletionTimer();
      this.completionChecks = 0;
      this.stillSaving.set(false);
    }
    if (saved.status === 'completed') {
      void this.archive.load(saved.welcomeId, this.request.signal);
    }
  }

  /** Allow the welcome only when the assigned assistant is ready or welcome is due. */
  private async readChat(request: AbortController): Promise<ChatReadiness | undefined> {
    this.state.set('checking_chat');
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
      this.stillSaving.set(true);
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
  protected listHref(): string {
    return this.archive.row()?.archived
      ? '/workspace/conversations?section=archived' : '/workspace/conversations';
  }

  /** Request the opposite archive choice against the saved welcome row. */
  protected changeArchive(): void {
    void this.archive.change(this.request.signal);
  }

  /** Check a pending archive change without sending it again. */
  protected checkArchive(): void {
    void this.archive.check(this.request.signal);
  }

  /** Refresh the archive choice only for a completed welcome. */
  protected reloadArchive(): void {
    const saved = this.saved();
    if (saved?.status !== 'completed') return;
    void this.archive.load(saved.welcomeId, this.request.signal);
  }

  /** Keep the typed answer ready for an explicit submission. */
  protected updateDraft(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLTextAreaElement) this.draft.set(target.value);
  }

  /** Start only after enrolment and assistant readiness have both been checked. */
  protected async start(variant: 'assistant' | 'no_assistant'): Promise<void> {
    if (this.state() !== 'start') return;
    if (variant === 'assistant' && this.chatReadiness()?.kind !== 'ready') return;
    this.state.set('saving');
    const request = this.request;
    try {
      const response = await fetch('/api/onboarding', {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || this.denied(response.status)) return;
      if (!response.ok) throw new Error('Progress unavailable');
      const progress = progressSchema.parse(await response.json());
      if (request.signal.aborted) return;
      if (progress.survey.steps.length !== 4) {
        this.state.set('survey');
        return;
      }
      const body: Record<string, unknown> = { operation: 'start',
        commandId: crypto.randomUUID(), generation: progress.survey.generation,
        expectedPosition: progress.survey.position, scriptVersion: 'welcome-v1', variant };
      if (variant === 'assistant') {
        const approval = progress.approval;
        if (!approval) {
          this.state.set('persona');
          return;
        }
        body['revision'] = approval.revision;
        body['revisionId'] = approval.revisionId;
      }
      await this.send(body, 'start');
    } catch {
      if (!request.signal.aborted) this.state.set('unavailable');
    }
  }

  /** Submit one bounded answer for the saved question and survey generation. */
  protected submit(event: Event): void {
    event.preventDefault();
    const saved = this.saved();
    if (this.state() !== 'active' || !saved || saved.status !== 'welcome_active') return;
    if (!saved.nextStep || !saved.question || !this.generation) return;
    const answer = saved.variant === 'no_assistant' ? saved.question : this.draft().trim();
    if (!answer || new TextEncoder().encode(answer).length > 4096) return;
    const body = { operation: 'answer', commandId: crypto.randomUUID(),
      generation: this.generation, expectedPosition: saved.position,
      scriptVersion: saved.scriptVersion, welcomeId: saved.welcomeId,
      stepId: saved.nextStep, stepNumber: 1, answer };
    this.state.set('saving');
    void this.send(body, 'answer');
  }

  /** Send one welcome command and keep its reference if the outcome is uncertain. */
  private async send(body: Record<string, unknown>, operation: 'start' | 'answer'): Promise<void> {
    const request = this.request;
    this.commandId = String(body['commandId']);
    this.operation = operation;
    try {
      const response = await fetch('/api/onboarding/welcome', {
        method: 'POST', cache: 'no-store', signal: request.signal,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      if (request.signal.aborted || this.denied(response.status)) return;
      if (response.status === 409) {
        this.commandId = null;
        await this.load('changed');
        return;
      }
      if (response.ok) {
        await this.confirm(response, request);
        return;
      }
      const result: unknown = await response.json();
      if (request.signal.aborted) return;
      const unknown = z.object({ status: z.literal('unknown') }).safeParse(result);
      this.state.set(unknown.success ? 'unknown' : 'unavailable');
    } catch {
      if (!request.signal.aborted) this.state.set('unknown');
    }
  }

  /** Use only a receipt for the current command to reopen the saved welcome. */
  private async confirm(response: Response, request: AbortController): Promise<void> {
    const result = receiptSchema.safeParse(await response.json());
    if (request.signal.aborted) return;
    const expected = this.operation === 'start' ? 'onboarding.welcome_started'
      : 'onboarding.welcome_answer_recorded';
    if (!result.success || result.data.commandId !== this.commandId ||
        result.data.operation !== expected) {
      this.state.set('unknown');
      return;
    }
    if (this.operation === 'start') this.startedHere = true;
    this.commandId = null;
    this.operation = null;
    await this.load('continue');
  }

  /** Read the original command after an uncertain result without sending it again. */
  protected async checkStatus(): Promise<void> {
    const commandId = this.commandId;
    if (this.state() !== 'unknown' || !commandId) return;
    const request = this.request;
    this.state.set('saving');
    try {
      const response = await fetch(`/api/personal/changes/${commandId}`, {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || this.denied(response.status)) return;
      if (!response.ok) {
        this.state.set('unknown');
        return;
      }
      await this.confirm(response, request);
    } catch {
      if (!request.signal.aborted) this.state.set('unknown');
    }
  }

  /** Recheck something the visitor requested without sending another answer. */
  protected refresh(): void {
    void this.load(this.state() === 'pending' ? 'continue' : 'entry');
  }

  /** Keep keyboard focus in welcome while a setup result is being replaced. */
  protected refreshSetup(): void {
    this.setupPage()?.nativeElement.focus({ preventScroll: true });
    this.refresh();
  }
}
