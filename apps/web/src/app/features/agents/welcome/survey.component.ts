import {
  afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, signal, ViewChild,
  type OnDestroy,
} from '@angular/core';
import { z } from 'zod';
import { NAVIGATE } from '../../../core/navigate';
import { SharedState } from '../../../shared-state/shared-state';
import {
  savedName, savedWork, savedStyle, savedTasks,
  type NameAnswers, type WorkAnswers, type StyleAnswers, type TaskAnswers,
} from '@opencrane/protocol';
import { SurveyChoices, sameStyleAnswers, sameTaskAnswers } from '../../../../../state/onboarding/survey-choices.store';
import { SurveyName } from '../../../../../state/onboarding/survey-name.store';
import { checkedWorkDescription, groupIdFromRow, readCurrentGroups, sameGroupIds,
  sameWorkAnswers, type GroupRow } from '../../../../../state/onboarding/survey-work';

const savedStep = z.object({
  time: z.iso.datetime(),
  answers: z.object({ step: z.number() }).passthrough(),
});
const progressSchema = z.object({
  state: z.enum(['not_started', 'survey', 'review', 'welcome_active',
    'completion_pending', 'completed']),
  allowedActions: z.array(z.string()).optional(),
  survey: z.object({
    generation: z.number().int().positive(),
    position: z.number().int().nonnegative(),
    nextStep: z.number().int().min(1).max(4).nullable(),
    steps: z.array(savedStep),
  }),
});
type Progress = z.infer<typeof progressSchema>;
type SurveyAnswers = NameAnswers | WorkAnswers | StyleAnswers | TaskAnswers;
type SurveyAction = { operation: 'skip' } | { operation: 'save_step'; answers: SurveyAnswers };
type SurveyCommand = SurveyAction & { commandId: string; generation: number;
  expectedPosition: number };
type ScreenState = 'loading' | 'ready' | 'read_failed' | 'saving' | 'failed' | 'unknown'
  | 'unavailable' | 'access_applying' | 'conflict' | 'recovered' | 'signed_out' | 'refused';

@Component({
  selector: 'oc-survey-screen',
  imports: [SharedState],
  templateUrl: './survey.component.html',
  styleUrl: './survey.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SurveyScreen implements OnDestroy {
  private readonly navigate = inject(NAVIGATE);
  @ViewChild('stepHeading') private stepHeading?: ElementRef<HTMLHeadingElement>;
  protected readonly state = signal<ScreenState>('loading');
  protected readonly progress = signal<Progress | null>(null);
  protected readonly currentStep = signal(1);
  protected readonly nameDraft = new SurveyName();
  protected readonly workDescription = signal('');
  protected readonly workError = signal('');
  protected readonly workConfirmation = signal(false);
  protected readonly choices = new SurveyChoices();
  protected readonly groups = signal<GroupRow[]>([]);
  protected readonly groupsState = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly hasMoreGroups = signal(false);
  protected readonly announcement = signal('');
  private pendingCommand: SurveyCommand | null = null;
  private request = new AbortController();
  private identityLoaded = false;
  private draftWithoutProgress = false;
  private groupRead = 0;

  /** Wait for the first render before reading private progress. */
  constructor() {
    afterNextRender(this.startLoad.bind(this));
  }

  /** Start loading from the Angular render callback. */
  private startLoad(): void {
    void this.load();
  }

  /** Cancel outstanding requests when the person leaves the survey. */
  ngOnDestroy(): void {
    this.request.abort();
  }

  /** Read progress first so a suggested name cannot replace a saved one. */
  private async load(): Promise<void> {
    await this.readProgress(false);
    if (this.state() !== 'ready' || this.identityLoaded) return;
    this.identityLoaded = true;
    await this.readIdentity();
  }

  /** Look up a name once and leave the form usable if the lookup fails. */
  private async readIdentity(): Promise<void> {
    const request = this.request;
    try {
      const response = await fetch('/auth/me', {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || request !== this.request) return;
      if (response.status === 401 || response.status === 403) {
        this.refuseRead(response.status);
        return;
      }
      if (!response.ok) return;
      await this.applyIdentity(response, request);
    } catch {
      // A missing identity name leaves the form empty; the progress read still decides saving.
    }
  }

  /** Suggest a name only while this request is current and no answer is saved. */
  private async applyIdentity(response: Response, request: AbortController): Promise<void> {
    const identity = z.object({
      authenticated: z.boolean(),
      user: z.object({ name: z.string().optional() }).nullable(),
    }).parse(await response.json());
    if (request.signal.aborted || request !== this.request) return;
    if (!identity.authenticated) {
      this.clearAccess();
      this.state.set('signed_out');
      return;
    }
    if (this.progress()?.survey.steps.length) return;
    this.nameDraft.prefill(identity.user?.name ?? '');
  }

  /** Load confirmed steps and keep local edits when checking for a conflict. */
  private async readProgress(keepDraft: boolean): Promise<void> {
    this.state.set('loading');
    const request = this.request;
    try {
      const response = await fetch('/api/onboarding', {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || request !== this.request) return;
      if (!response.ok) {
        this.refuseRead(response.status);
        return;
      }
      const parsed = progressSchema.parse(await response.json());
      if (request.signal.aborted || request !== this.request) return;
      this.progress.set(parsed);
      this.draftWithoutProgress = false;
      if (!keepDraft) {
        this.restoreConfirmedAnswers(parsed);
        this.openStep(parsed.survey.nextStep ?? 4);
      }
      this.state.set('ready');
      this.announcement.set('Your survey progress is ready.');
    } catch {
      if (request.signal.aborted || request !== this.request) return;
      this.state.set('read_failed');
      this.announcement.set("Couldn't load your survey progress.");
    }
  }

  /** Clear private answers if access ends and offer a retry for other errors. */
  private refuseRead(status: number): void {
    if (status === 401) {
      this.clearAccess();
      this.state.set('signed_out');
    }
    else if (status === 403) this.clearAccess();
    else this.state.set('read_failed');
  }

  /** Leave the description blank when there is no valid second answer. */
  private restoreSavedWork(progress: Progress): void {
    const secondStep = savedWork.safeParse(progress.survey.steps[1]?.answers);
    if (!secondStep.success) {
      this.workDescription.set('');
      return;
    }
    this.workDescription.set(secondStep.data.workDescription);
  }

  /** Fill each draft from the same set of saved answers. */
  private restoreConfirmedAnswers(progress: Progress): void {
    this.nameDraft.restore(progress.survey.steps[0]?.answers);
    this.restoreSavedWork(progress);
    this.choices.restore(progress.survey.steps);
  }

  /** Discard private answers and invalidate late replies after access changes. */
  private clearAccess(): void {
    this.request.abort();
    this.request = new AbortController();
    this.progress.set(null);
    this.nameDraft.clear();
    this.workDescription.set('');
    this.choices.clear();
    this.groups.set([]);
    this.groupRead += 1;
    this.pendingCommand = null;
    this.state.set('refused');
    this.announcement.set('Access changed. Your survey details were cleared.');
  }

  /** Reset checks for the new step and focus its heading after rendering. */
  private openStep(step: number): void {
    this.currentStep.set(step);
    this.workConfirmation.set(false);
    this.choices.resetStep();
    this.nameDraft.resetErrors();
    this.workError.set('');
    if (step === 2) void this.loadGroups();
    else this.groupRead += 1;
    setTimeout(this.focusHeading.bind(this), 0);
  }

  /** Use only the latest group list but honour access refusals on any step. */
  private async loadGroups(): Promise<void> {
    this.groupRead += 1;
    const read = this.groupRead;
    const request = this.request;
    this.groupsState.set('loading');
    this.groups.set([]);
    this.hasMoreGroups.set(false);
    this.workConfirmation.set(false);
    const result = await readCurrentGroups(request);
    if (request.signal.aborted || request !== this.request) return;
    // A refused protected read clears answers even after the person leaves this step.
    if (result.kind === 'refused') {
      this.refuseRead(result.status);
      return;
    }
    if (read !== this.groupRead || this.currentStep() !== 2) return;
    if (result.kind === 'failed') {
      this.groupsState.set('failed');
      return;
    }
    this.groups.set(result.rows);
    this.hasMoreGroups.set(result.hasMore);
    this.groupsState.set('ready');
  }

  /** Request a fresh group list without losing the work description. */
  protected tryGroupsAgain(): void {
    void this.loadGroups();
  }

  /** Move keyboard focus to the new step once its heading is available. */
  private focusHeading(): void {
    this.stepHeading?.nativeElement.focus();
  }

  /** Return the timestamp of the most recently listed saved step. */
  protected savedTime(): string | undefined {
    const steps = this.progress()?.survey.steps;
    return steps?.at(-1)?.time;
  }

  /** Name the current step for the survey progress display. */
  protected stepLabel(): string {
    const step = this.currentStep();
    if (step === 1) return 'Name';
    if (step === 2) return 'Your work';
    if (step === 3) return 'Style';
    return 'Tasks';
  }

  /** Show the last save in UTC so its time stays consistent across devices. */
  protected formattedTime(): string {
    const time = this.savedTime();
    if (!time) return '';
    return new Date(time).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', hourCycle: 'h23',
    }) + ' UTC';
  }

  /** Discard any earlier confirmation when the work description changes. */
  protected changeWork(event: Event): void {
    const field = event.target;
    if (!(field instanceof HTMLTextAreaElement)) return;
    this.workDescription.set(field.value);
    this.workError.set('');
    this.workConfirmation.set(false);
  }

  /** Compare group membership once both current and saved groups are known. */
  protected currentGroupsChanged(): boolean {
    if (this.groupsState() !== 'ready') return false;
    const saved = savedWork.safeParse(this.progress()?.survey.steps[1]?.answers);
    if (!saved.success) return false;
    const currentIds = this.groups().map(groupIdFromRow);
    return !sameGroupIds(saved.data.groupIds, currentIds);
  }

  /** Reopen the final answer after the survey has reached review. */
  protected editTasks(): void {
    this.choices.editingCompletedTasks.set(true);
    this.openStep(4);
  }

  /** Check the active step and recover existing progress before saving a new name. */
  protected async continue(event: Event): Promise<void> {
    event.preventDefault();
    if (this.state() !== 'ready') return;
    if (this.currentStep() === 2) {
      await this.continueWork();
      return;
    }
    if (this.currentStep() > 2) {
      await this.continueChoiceStep();
      return;
    }
    const answers = this.nameDraft.checkedAnswers();
    if (!answers) {
      return;
    }
    if (!this.progress() || this.draftWithoutProgress) {
      await this.readProgress(true);
      if (this.state() !== 'ready') return;
      if (this.progress()?.survey.steps.length) {
        this.state.set('recovered');
        this.announcement.set('Saved survey progress was found. Choose how to continue.');
        return;
      }
    }
    const saved = savedName.safeParse(this.progress()?.survey.steps[0]?.answers);
    if (saved.success && saved.data.preferredName === answers.preferredName &&
        saved.data.pronouns === answers.pronouns) {
      this.openStep(2);
      return;
    }
    await this.submit({ operation: 'save_step', answers });
  }

  /** Submit one step even if the save immediately opens the next one. */
  private async continueChoiceStep(): Promise<void> {
    // Keep this submission on one step even when the confirmed save opens the next one.
    const step = this.currentStep();
    if (step === 3) {
      await this.continueStyle();
      return;
    }
    if (step === 4) await this.continueTasks();
  }

  /** Confirm changes that replace saved groups or clear later answers. */
  private async continueWork(): Promise<void> {
    if (this.groupsState() !== 'ready') return;
    const description = checkedWorkDescription(this.workDescription());
    if (description === null) {
      this.workError.set('Enter 1–4,096 UTF-8 bytes of text. Emoji and some letters count '
        + 'as more than one byte. Tabs and new lines are allowed; other control characters are not.');
      return;
    }
    const answers: WorkAnswers = { step: 2, workDescription: description,
      groupIds: this.groups().map(groupIdFromRow) };
    const saved = savedWork.safeParse(this.progress()?.survey.steps[1]?.answers);
    if (saved.success && sameWorkAnswers(saved.data, answers)) {
      this.openStep(3);
      return;
    }
    const laterStepsSaved = (this.progress()?.survey.steps.length ?? 0) > 2;
    const groupsChanged = saved.success && !sameGroupIds(saved.data.groupIds, answers.groupIds);
    if (saved.success && (laterStepsSaved || groupsChanged) && !this.workConfirmation()) {
      this.workConfirmation.set(true);
      return;
    }
    this.workConfirmation.set(false);
    await this.submit({ operation: 'save_step', answers });
  }

  /** Ask before a changed writing style clears an existing task answer. */
  private async continueStyle(): Promise<void> {
    const answers = this.choices.styleAnswers();
    const saved = savedStyle.safeParse(this.progress()?.survey.steps[2]?.answers);
    if (saved.success && sameStyleAnswers(saved.data, answers)) {
      this.openStep(4);
      return;
    }
    if (saved.success && (this.progress()?.survey.steps.length ?? 0) > 3 &&
        !this.choices.laterAnswersConfirmation()) {
      this.choices.laterAnswersConfirmation.set(true);
      return;
    }
    await this.submit({ operation: 'save_step', answers });
  }

  /** Return to review without a new save when the chosen tasks are unchanged. */
  private async continueTasks(): Promise<void> {
    const answers = this.choices.checkedTaskAnswers();
    if (!answers) {
      return;
    }
    const saved = savedTasks.safeParse(this.progress()?.survey.steps[3]?.answers);
    if (saved.success && sameTaskAnswers(saved.data, answers)) {
      this.choices.editingCompletedTasks.set(false);
      return;
    }
    await this.submit({ operation: 'save_step', answers });
  }

  /** Allow a skip only when the latest progress explicitly offers it. */
  protected async skip(): Promise<void> {
    const allowedActions = this.progress()?.allowedActions;
    if (this.state() !== 'ready' || !allowedActions?.includes('skip')) {
      return;
    }
    await this.submit({ operation: 'skip' });
  }

  /** Keep the command ID and survey position together for a later status check. */
  private async submit(action: SurveyAction): Promise<void> {
    const progress = this.progress();
    if (!progress) {
      return;
    }
    const command = { ...action, commandId: crypto.randomUUID(),
      generation: progress.survey.generation, expectedPosition: progress.survey.position };
    this.pendingCommand = command;
    await this.postSurvey(command);
  }

  /** Send the choice once and keep its command id if the reply is lost. */
  private async postSurvey(command: SurveyCommand): Promise<void> {
    this.state.set('saving');
    const request = this.request;
    try {
      const response = await fetch('/api/onboarding/survey', {
        method: 'POST', cache: 'no-store', signal: request.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command),
      });
      if (request.signal.aborted || request !== this.request) return;
      if (response.ok) {
        await this.confirmSave(response, request);
        return;
      }
      if (response.status === 401 || response.status === 403) {
        this.handleWriteRefusal(response.status, null);
        return;
      }
      /** Use the HTTP status alone when the response body cannot be read. */
      function unavailableReason() {
        return null;
      }
      const body = response.json();
      const refusal: unknown = await body.catch(unavailableReason);
      if (request.signal.aborted || request !== this.request) return;
      this.handleWriteRefusal(response.status, refusal);
    } catch {
      if (request.signal.aborted || request !== this.request) return;
      this.state.set('unknown');
    }
  }

  /** Distinguish changed access, competing edits and uncertain saves before retrying. */
  private handleWriteRefusal(status: number, body: unknown): void {
    if (status === 401) {
      this.clearAccess();
      this.state.set('signed_out');
    }
    else if (status === 403) this.clearAccess();
    else if (status === 409) void this.reviewConflict();
    else if (status === 425) this.state.set('access_applying');
    else if (status === 503 && z.object({ status: z.literal('unknown') }).safeParse(body).success) {
      this.state.set('unknown');
    } else if (status === 503) this.state.set('unavailable');
    else this.state.set('failed');
  }

  /** Distinguish a survey answer from a skip choice in the status message. */
  protected saveSubject(): 'answer' | 'choice' {
    if (this.pendingCommand?.operation === 'save_step') {
      return 'answer';
    }
    return 'choice';
  }

  /** Read the complete receipt before opening another step or leaving the page. */
  private async confirmSave(response: Response, request: AbortController): Promise<void> {
    const receipt = z.object({ status: z.string() }).parse(await response.json());
    if (request.signal.aborted || request !== this.request) return;
    if (receipt.status !== 'confirmed') {
      this.state.set('unknown');
      return;
    }
    if (this.pendingCommand?.operation === 'skip') {
      this.navigate('/workspace');
      return;
    }
    await this.readProgress(false);
    if (this.state() === 'ready') {
      this.pendingCommand = null;
    }
  }

  /** Keep the draft beside fresh progress after a competing save. */
  private async reviewConflict(): Promise<void> {
    await this.readProgress(true);
    if (this.state() !== 'ready') return;
    if (this.progress()?.survey.nextStep === 1) {
      this.openStep(1);
    }
    this.state.set('conflict');
  }

  /** Recover an uncertain result without repeating the save or skip command. */
  protected async checkStatus(): Promise<void> {
    const command = this.pendingCommand;
    if (this.state() !== 'unknown' || !command) {
      return;
    }
    this.state.set('saving');
    const request = this.request;
    try {
      const response = await fetch(`/api/personal/changes/${command.commandId}`, {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || request !== this.request) return;
      if (response.status === 401) {
        this.clearAccess();
        this.state.set('signed_out');
      }
      else if (response.status === 403) this.clearAccess();
      else if (!response.ok) this.state.set('unknown');
      else await this.confirmSave(response, request);
    } catch {
      if (!request.signal.aborted) this.state.set('unknown');
    }
  }

  /** Return to the form after a failed save without sending another request. */
  protected retry(): void {
    this.pendingCommand = null;
    this.state.set('ready');
  }

  /** Reopen the current step so the person can check a conflicting edit. */
  protected review(): void {
    this.pendingCommand = null;
    this.state.set('ready');
    this.openStep(this.currentStep());
  }

  /** Let the person draft a name while progress still needs checking. */
  protected startAgain(): void {
    this.draftWithoutProgress = true;
    this.state.set('ready');
    this.openStep(1);
  }

  /** Repeat the progress check after a failed read. */
  protected tryLoadingAgain(): void {
    void this.load();
  }

  /** Show the saved name when asking which answers to keep. */
  protected recoveredName(): string {
    const saved = savedName.safeParse(this.progress()?.survey.steps[0]?.answers);
    if (!saved.success) return '';
    return saved.data.preferredName;
  }

  /** Resume the saved step and replace the local draft with confirmed answers. */
  protected keepSavedProgress(): void {
    const progress = this.progress();
    if (this.state() !== 'recovered' || !progress) return;
    this.restoreConfirmedAnswers(progress);
    this.openStep(progress.survey.nextStep ?? 4);
    this.state.set('ready');
  }

  /** Return to the first draft so the person can compare it with the saved name. */
  protected editRecoveredStep(): void {
    if (this.state() !== 'recovered') return;
    this.state.set('ready');
    this.openStep(1);
  }

  /** Reopen the previous step without saving any edits. */
  protected back(): void {
    if (this.currentStep() > 1) this.openStep(this.currentStep() - 1);
  }
}
