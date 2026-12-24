/** @file Guide one member through the survey and confirm each saved answer. */
import { computed, signal } from '@angular/core';
import {
  progressSchema, savedName, savedWork, savedStyle, savedTasks, surveyReceiptSchema,
  unknownSurveyStatusSchema, type Progress, type SurveyAction, type SurveyCommand,
  type WorkAnswers,
} from '@opencrane/protocol';
import { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';
import type { Navigate } from '../../../src/app/core/navigate';
import { postOnboardingCommand } from '../requests/onboarding-command';
import { readOnboardingReply } from '../requests/onboarding-reply';
import { OnboardingProgressStore } from '../progress/onboarding-progress.store';
import { SurveyChoices, sameStyleAnswers, sameTaskAnswers } from './drafts/survey-choices.store';
import { SurveyName } from './drafts/survey-name.store';
import { checkedWorkDescription, groupIdFromRow, readCurrentGroups, sameGroupIds,
  sameWorkAnswers, type GroupRow } from './survey-work';

type ScreenState = 'loading' | 'ready' | 'read_failed' | 'saving' | 'failed' | 'unknown'
  | 'unavailable' | 'access_applying' | 'conflict' | 'recovered' | 'signed_out' | 'refused';

/** Resume the first unfinished step and protect drafts until Server confirms the result. */
export class SurveyStore {
  private readonly navigate: Navigate;
  private readonly focusHeading: () => void;
  private readonly stateValue = signal<ScreenState>('loading');
  private readonly onboarding = new OnboardingProgressStore(progressSchema);
  private readonly currentStepValue = signal(1);
  /** Keep the member’s chosen name separate from account suggestions. */
  readonly nameDraft = new SurveyName();
  private readonly workDescriptionValue = signal('');
  private readonly workErrorValue = signal('');
  private readonly workConfirmationValue = signal(false);
  /** Keep style and task edits until a save or reset. */
  readonly choices = new SurveyChoices();
  private readonly groupsValue = signal<GroupRow[]>([]);
  private readonly groupsStateValue = signal<'loading' | 'ready' | 'failed'>('loading');
  private readonly hasMoreGroupsValue = signal(false);
  private readonly announcementValue = signal('');

  /** Show only the answers confirmed by the progress request. */
  readonly progress = this.onboarding.progress;
  /** Choose between the form, recovery actions and access messages. */
  readonly state = this.stateValue.asReadonly();
  /** Identify the survey step on screen. */
  readonly currentStep = this.currentStepValue.asReadonly();
  /** Hold the editable description of the member’s work. */
  readonly workDescription = this.workDescriptionValue.asReadonly();
  /** Explain why the work answer cannot be saved. */
  readonly workError = this.workErrorValue.asReadonly();
  /** Ask before replacing answers that depend on earlier work details. */
  readonly workConfirmation = this.workConfirmationValue.asReadonly();
  /** Show the groups returned for the current visit to the work step. */
  readonly groups = this.groupsValue.asReadonly();
  /** Tell the member when the group list can be used or retried. */
  readonly groupsState = this.groupsStateValue.asReadonly();
  /** Warn when the first page cannot show every group. */
  readonly hasMoreGroups = this.hasMoreGroupsValue.asReadonly();
  /** Give screen readers a message when a save or recovery changes the form. */
  readonly announcement = this.announcementValue.asReadonly();

  /** Expose the latest saved step’s timestamp. */
  readonly savedTime = computed(this.lastSavedTime.bind(this));
  /** Show the saved time in UTC across devices. */
  readonly formattedTime = computed(this.formatSavedTime.bind(this));
  /** Give the current step a readable heading. */
  readonly stepLabel = computed(this.currentStepLabel.bind(this));
  /** Warn when current membership differs from the saved work answer. */
  readonly currentGroupsChanged = computed(this.compareGroups.bind(this));
  /** Show the saved name alongside an unsaved draft after recovery. */
  readonly recoveredName = computed(this.readRecoveredName.bind(this));

  private pendingCommand: SurveyCommand | null = null;
  private request = new AbortController();
  private identityLoaded = false;
  private draftWithoutProgress = false;
  private groupRead = 0;

  /** Keep navigation and heading focus with the screen that created this draft. */
  constructor(navigate: Navigate, focusHeading: () => void) {
    this.navigate = navigate;
    this.focusHeading = focusHeading;
  }

  /** Start loading from the Angular render callback. */
  startLoad(): void {
    void this.load();
  }

  /** Cancel outstanding requests when the person leaves the survey. */
  close(): void {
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
    const identity = sessionIdentitySchema.parse(await response.json());
    if (request.signal.aborted || request !== this.request) return;
    if (!identity.authenticated) {
      this.clearAccess();
      this.stateValue.set('signed_out');
      return;
    }
    if (this.progress()?.survey.steps.length) return;
    this.nameDraft.prefill(identity.user?.name ?? '');
  }

  /** Load confirmed steps and keep local edits when checking for a conflict. */
  private async readProgress(keepDraft: boolean): Promise<void> {
    this.stateValue.set('loading');
    const request = this.request;
    try {
      const reply = await this.onboarding.refresh(request.signal);
      if (request.signal.aborted || request !== this.request || reply.kind === 'cancelled') return;
      if (reply.kind === 'refused') {
        this.refuseRead(reply.status);
        return;
      }
      const parsed = reply.progress;
      this.draftWithoutProgress = false;
      if (!keepDraft) {
        this.restoreConfirmedAnswers(parsed);
        this.openStep(parsed.survey.nextStep ?? 4);
      }
      this.stateValue.set('ready');
      this.announcementValue.set('Your survey progress is ready.');
    } catch {
      if (request.signal.aborted || request !== this.request) return;
      this.stateValue.set('read_failed');
      this.announcementValue.set("Couldn't load your survey progress.");
    }
  }

  /** Clear private answers if access ends and offer a retry for other errors. */
  private refuseRead(status: number): void {
    if (status === 401) {
      this.clearAccess();
      this.stateValue.set('signed_out');
    }
    else if (status === 403) this.clearAccess();
    else this.stateValue.set('read_failed');
  }

  /** Leave the description blank when there is no valid second answer. */
  private restoreSavedWork(progress: Progress): void {
    const secondStep = savedWork.safeParse(progress.survey.steps[1]?.answers);
    if (!secondStep.success) {
      this.workDescriptionValue.set('');
      return;
    }
    this.workDescriptionValue.set(secondStep.data.workDescription);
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
    this.onboarding.clear();
    this.nameDraft.clear();
    this.workDescriptionValue.set('');
    this.choices.clear();
    this.groupsValue.set([]);
    this.groupRead += 1;
    this.pendingCommand = null;
    this.stateValue.set('refused');
    this.announcementValue.set('Access changed. Your survey details were cleared.');
  }

  /** Reset checks for the new step and focus its heading after rendering. */
  private openStep(step: number): void {
    this.currentStepValue.set(step);
    this.workConfirmationValue.set(false);
    this.choices.resetStep();
    this.nameDraft.resetErrors();
    this.workErrorValue.set('');
    if (step === 2) void this.loadGroups();
    else this.groupRead += 1;
    setTimeout(this.focusHeading.bind(this), 0);
  }

  /** Use only the latest group list but honour access refusals on any step. */
  private async loadGroups(): Promise<void> {
    this.groupRead += 1;
    const read = this.groupRead;
    const request = this.request;
    this.groupsStateValue.set('loading');
    this.groupsValue.set([]);
    this.hasMoreGroupsValue.set(false);
    this.workConfirmationValue.set(false);
    const result = await readCurrentGroups(request);
    if (request.signal.aborted || request !== this.request) return;
    // A refused protected read clears answers even after the person leaves this step.
    if (result.kind === 'refused') {
      this.refuseRead(result.status);
      return;
    }
    if (read !== this.groupRead || this.currentStep() !== 2) return;
    if (result.kind === 'failed') {
      this.groupsStateValue.set('failed');
      return;
    }
    this.groupsValue.set(result.rows);
    this.hasMoreGroupsValue.set(result.hasMore);
    this.groupsStateValue.set('ready');
  }

  /** Request a fresh group list without losing the work description. */
  tryGroupsAgain(): void {
    void this.loadGroups();
  }

  /** Return the timestamp of the most recently listed saved step. */
  private lastSavedTime(): string | undefined {
    const steps = this.progress()?.survey.steps;
    return steps?.at(-1)?.time;
  }

  /** Name the current step for the survey progress display. */
  private currentStepLabel(): string {
    const step = this.currentStep();
    if (step === 1) return 'Name';
    if (step === 2) return 'Your work';
    if (step === 3) return 'Style';
    return 'Tasks';
  }

  /** Show the last save in UTC so its time stays consistent across devices. */
  private formatSavedTime(): string {
    const time = this.savedTime();
    if (!time) return '';
    return new Date(time).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', hourCycle: 'h23',
    }) + ' UTC';
  }

  /** Discard any earlier confirmation when the work description changes. */
  changeWork(value: string): void {
    this.workDescriptionValue.set(value);
    this.workErrorValue.set('');
    this.workConfirmationValue.set(false);
  }

  /** Compare group membership once both current and saved groups are known. */
  private compareGroups(): boolean {
    if (this.groupsState() !== 'ready') return false;
    const saved = savedWork.safeParse(this.progress()?.survey.steps[1]?.answers);
    if (!saved.success) return false;
    const currentIds = this.groups().map(groupIdFromRow);
    return !sameGroupIds(saved.data.groupIds, currentIds);
  }

  /** Reopen the final answer after the survey has reached review. */
  editTasks(): void {
    this.choices.editTasks();
    this.openStep(4);
  }

  /** Check the active step and recover existing progress before saving a new name. */
  async continue(): Promise<void> {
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
        this.stateValue.set('recovered');
        this.announcementValue.set('Saved survey progress was found. Choose how to continue.');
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
      this.workErrorValue.set('Enter 1–4,096 UTF-8 bytes of text. Emoji and some letters count '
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
      this.workConfirmationValue.set(true);
      return;
    }
    this.workConfirmationValue.set(false);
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
      this.choices.askToReplaceLaterAnswers();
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
      this.choices.finishEditingTasks();
      return;
    }
    await this.submit({ operation: 'save_step', answers });
  }

  /** Allow a skip only when the latest progress explicitly offers it. */
  async skip(): Promise<void> {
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
    this.stateValue.set('saving');
    const request = this.request;
    try {
      const response = await postOnboardingCommand(command, request.signal);
      if (request.signal.aborted || request !== this.request) return;
      if (response.ok) {
        await this.confirmSave(response, request);
        return;
      }
      if (response.status === 503)
      {
        const unconfirmed = await readOnboardingReply(response, unknownSurveyStatusSchema);
        if (request.signal.aborted || request !== this.request)
          return;
        this.stateValue.set(unconfirmed ? 'unknown' : 'unavailable');
        return;
      }
      this.handleWriteRefusal(response.status);
    } catch {
      if (request.signal.aborted || request !== this.request) return;
      this.stateValue.set('unknown');
    }
  }

  /** Distinguish changed access, competing edits and uncertain saves before retrying. */
  private handleWriteRefusal(status: number): void
  {
    if (status === 401) {
      this.clearAccess();
      this.stateValue.set('signed_out');
    }
    else if (status === 403)
      this.clearAccess();
    else if (status === 409)
      void this.reviewConflict();
    else if (status === 425)
      this.stateValue.set('access_applying');
    else
      this.stateValue.set('failed');
  }

  /** Distinguish a survey answer from a skip choice in the status message. */
  saveSubject(): 'answer' | 'choice' {
    if (this.pendingCommand?.operation === 'save_step') {
      return 'answer';
    }
    return 'choice';
  }

  /** Read the complete receipt before opening another step or leaving the page. */
  private async confirmSave(response: Response, request: AbortController): Promise<void> {
    const receipt = surveyReceiptSchema.parse(await response.json());
    if (request.signal.aborted || request !== this.request) return;
    if (receipt.status !== 'confirmed') {
      this.stateValue.set('unknown');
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
    this.stateValue.set('conflict');
  }

  /** Recover an uncertain result without repeating the save or skip command. */
  async checkStatus(): Promise<void> {
    const command = this.pendingCommand;
    if (this.state() !== 'unknown' || !command) {
      return;
    }
    this.stateValue.set('saving');
    const request = this.request;
    try {
      const response = await fetch(`/api/personal/changes/${command.commandId}`, {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || request !== this.request) return;
      if (response.status === 401) {
        this.clearAccess();
        this.stateValue.set('signed_out');
      }
      else if (response.status === 403) this.clearAccess();
      else if (!response.ok) this.stateValue.set('unknown');
      else await this.confirmSave(response, request);
    } catch {
      if (!request.signal.aborted) this.stateValue.set('unknown');
    }
  }

  /** Return to the form after a failed save without sending another request. */
  retry(): void {
    this.pendingCommand = null;
    this.stateValue.set('ready');
  }

  /** Reopen the current step so the person can check a conflicting edit. */
  review(): void {
    this.pendingCommand = null;
    this.stateValue.set('ready');
    this.openStep(this.currentStep());
  }

  /** Let the person draft a name while progress still needs checking. */
  startAgain(): void {
    this.draftWithoutProgress = true;
    this.stateValue.set('ready');
    this.openStep(1);
  }

  /** Repeat the progress check after a failed read. */
  tryLoadingAgain(): void {
    void this.load();
  }

  /** Show the saved name when asking which answers to keep. */
  private readRecoveredName(): string {
    const saved = savedName.safeParse(this.progress()?.survey.steps[0]?.answers);
    if (!saved.success) return '';
    return saved.data.preferredName;
  }

  /** Resume the saved step and replace the local draft with confirmed answers. */
  keepSavedProgress(): void {
    const progress = this.progress();
    if (this.state() !== 'recovered' || !progress) return;
    this.restoreConfirmedAnswers(progress);
    this.openStep(progress.survey.nextStep ?? 4);
    this.stateValue.set('ready');
  }

  /** Return to the first draft so the person can compare it with the saved name. */
  editRecoveredStep(): void {
    if (this.state() !== 'recovered') return;
    this.stateValue.set('ready');
    this.openStep(1);
  }

  /** Reopen the previous step without saving any edits. */
  back(): void {
    if (this.currentStep() > 1) this.openStep(this.currentStep() - 1);
  }
}
