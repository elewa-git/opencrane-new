/** @file Guide one member through the survey and confirm each saved answer. */
import { computed, signal } from '@angular/core';
import { OnboardingState, progressSchema } from '@opencrane/protocol-agents-onboarding/progress';
import type { Progress } from '@opencrane/protocol-agents-onboarding/types';
import {
  savedName, savedStyle, savedTasks, surveyReceiptSchema, unknownSurveyStatusSchema,
} from '@opencrane/protocol-agents-survey';
import { SurveySaveStatus, SurveyStep } from '@opencrane/protocol-agents-survey/choices';
import type { SurveyAction, SurveyCommand } from '@opencrane/protocol-agents-survey/types';
import { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';
import type { Navigate } from '../../../src/app/core/navigate';
import { emptyDraft } from '../onboarding.types';
import { ProgressKind } from '../progress/onboarding-progress.types';
import { SetupAction } from '../requests/onboarding-command.types';
import { postOnboardingCommand } from '../requests/onboarding-command';
import { readOnboardingReply } from '../requests/onboarding-reply';
import { OnboardingProgressStore } from '../progress/onboarding-progress.store';
import { SurveyChoicesStore, sameStyleAnswers, sameTaskAnswers } from './drafts/survey-choices.store';
import { SurveyNameStore } from './drafts/survey-name.store';
import { SurveyWorkStore } from './drafts/survey-work.store';
import { onboardingReceiptPath } from '@opencrane/protocol-agents-onboarding/routes';
import { SaveSubject, SurveyState, WorkDecision } from './survey.types';


/** Resume the first unfinished step and protect drafts until Server confirms the result. */
export class SurveyStore
{
  private readonly navigate: Navigate;
  private readonly focusHeading: () => void;
  private readonly stateValue = signal<SurveyState>(SurveyState.Loading);
  private readonly onboarding = new OnboardingProgressStore(progressSchema);
  private readonly currentStepValue = signal<number>(SurveyStep.Name);
  /** Keep the member’s chosen name separate from account suggestions. */
  readonly nameDraft = new SurveyNameStore();
  /** Keep the description and the current membership check in the same draft. */
  readonly work = new SurveyWorkStore(this.onboarding.progress);
  /** Keep style and task edits until a save or reset. */
  readonly choices = new SurveyChoicesStore();
  private readonly announcementValue = signal('');

  /** Show only the answers confirmed by the progress request. */
  readonly progress = this.onboarding.progress;
  /** Choose between the form, recovery actions and access messages. */
  readonly state = this.stateValue.asReadonly();
  /** Identify the survey step on screen. */
  readonly currentStep = this.currentStepValue.asReadonly();
  /** Give screen readers a message when a save or recovery changes the form. */
  readonly announcement = this.announcementValue.asReadonly();

  /** Expose the latest saved step’s timestamp. */
  readonly savedTime = computed(this.lastSavedTime.bind(this));
  /** Show the saved time in UTC across devices. */
  readonly formattedTime = computed(this.formatSavedTime.bind(this));
  /** Give the current step a readable heading. */
  readonly stepLabel = computed(this.currentStepLabel.bind(this));
  /** Show the saved name alongside an unsaved draft after recovery. */
  readonly recoveredName = computed(this.readRecoveredName.bind(this));

  private pendingCommand: SurveyCommand | null = null;
  private request = new AbortController();
  private identityLoaded = false;
  private draftWithoutProgress = false;

  /** Keep navigation and heading focus with the screen that created this draft. */
  constructor(navigate: Navigate, focusHeading: () => void)
  {
    this.navigate = navigate;
    this.focusHeading = focusHeading;
  }

  /** Start loading from the Angular render callback. */
  startLoad(): void
  {
    void this.load();
  }

  /** Cancel outstanding requests when the person leaves the survey. */
  close(): void
  {
    this.request.abort();
  }

  /** Read progress first so a suggested name cannot replace a saved one. */
  private async load(): Promise<void>
  {
    await this.readProgress(false);
    if (this.state() !== SurveyState.Ready || this.identityLoaded)
      return;
    this.identityLoaded = true;
    await this.readIdentity();
  }

  /** Look up a name once and leave the form usable if the lookup fails. */
  private async readIdentity(): Promise<void>
  {
    const request = this.request;
    try {
      const response = await fetch('/auth/me', {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || request !== this.request)
        return;
      if (response.status === 401 || response.status === 403) {
        this.refuseRead(response.status);
        return;
      }
      if (!response.ok)
        return;
      await this.applyIdentity(response, request);
    } catch {
      // A missing identity name leaves the form empty; the progress read still decides saving.
    }
  }

  /** Suggest a name only while this request is current and no answer is saved. */
  private async applyIdentity(response: Response, request: AbortController): Promise<void>
  {
    const identity = sessionIdentitySchema.parse(await response.json());
    if (request.signal.aborted || request !== this.request)
      return;
    if (!identity.authenticated) {
      this.clearAccess();
      this.stateValue.set(SurveyState.SignedOut);
      return;
    }
    if (this.progress()?.survey.steps.length)
      return;
    this.nameDraft.prefill(identity.user?.name ?? emptyDraft);
  }

  /** Load confirmed steps and keep local edits when checking for a conflict. */
  private async readProgress(keepDraft: boolean): Promise<void>
  {
    this.stateValue.set(SurveyState.Loading);
    const request = this.request;
    try {
      const reply = await this.onboarding.refresh(request.signal);
      if (request.signal.aborted || request !== this.request || reply.kind === ProgressKind.Cancelled)
        return;
      if (reply.kind === ProgressKind.Refused) {
        this.refuseRead(reply.status);
        return;
      }
      const parsed = reply.progress;
      this.draftWithoutProgress = false;
      if (!keepDraft) {
        this.restoreConfirmedAnswers(parsed);
        this.openStep(parsed.survey.nextStep ?? SurveyStep.Tasks);
      }
      this.stateValue.set(SurveyState.Ready);
      this.announcementValue.set('Your survey progress is ready.');
    } catch {
      if (request.signal.aborted || request !== this.request)
        return;
      this.stateValue.set(SurveyState.ReadFailed);
      this.announcementValue.set("Couldn't load your survey progress.");
    }
  }

  /** Clear private answers if access ends and offer a retry for other errors. */
  private refuseRead(status: number): void
  {
    if (status === 401) {
      this.clearAccess();
      this.stateValue.set(SurveyState.SignedOut);
    }
    else if (status === 403)
      this.clearAccess();
    else
      this.stateValue.set(SurveyState.ReadFailed);
  }

  /** Fill each draft from the same set of saved answers. */
  private restoreConfirmedAnswers(progress: Progress): void
  {
    this.nameDraft.restore(progress.survey.steps[0]?.answers);
    this.work.restore(progress);
    this.choices.restore(progress.survey.steps);
  }

  /** Discard private answers and invalidate late replies after access changes. */
  private clearAccess(): void
  {
    this.request.abort();
    this.request = new AbortController();
    this.onboarding.clear();
    this.nameDraft.clear();
    this.work.clear();
    this.choices.clear();
    this.pendingCommand = null;
    this.stateValue.set(SurveyState.Refused);
    this.announcementValue.set('Access changed. Your survey details were cleared.');
  }

  /** Reset checks for the new step and focus its heading after rendering. */
  private openStep(step: number): void
  {
    this.currentStepValue.set(step);
    this.work.resetStep();
    this.choices.resetStep();
    this.nameDraft.resetErrors();
    if (step === SurveyStep.Work)
      this.tryGroupsAgain();
    setTimeout(this.focusHeading.bind(this), 0);
  }

  /** Request a fresh group list without losing the work description. */
  tryGroupsAgain(): void
  {
    if (this.currentStep() !== SurveyStep.Work)
      return;
    const refused = this.refuseRead.bind(this);
    void this.work.loadGroups(this.request, refused);
  }

  /** Return the timestamp of the most recently listed saved step. */
  private lastSavedTime(): string | undefined
  {
    const steps = this.progress()?.survey.steps;
    return steps?.at(-1)?.time;
  }

  /** Name the current step for the survey progress display. */
  private currentStepLabel(): string
  {
    const step = this.currentStep();
    if (step === SurveyStep.Name)
      return 'Name';
    if (step === SurveyStep.Work)
      return 'Your work';
    if (step === SurveyStep.Style)
      return 'Style';
    return 'Tasks';
  }

  /** Show the last save in UTC so its time stays consistent across devices. */
  private formatSavedTime(): string
  {
    const time = this.savedTime();
    if (!time)
      return '';
    return new Date(time).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
      timeZone: 'UTC', hourCycle: 'h23',
    }) + ' UTC';
  }

  /** Show the review link only after a confirmed survey and outside the task editor. */
  canReview(): boolean
  {
    return this.progress()?.state === OnboardingState.Review && !this.choices.editingCompletedTasks();
  }

  /** Reopen the final answer after the survey has reached review. */
  editTasks(): void
  {
    this.choices.editTasks();
    this.openStep(SurveyStep.Tasks);
  }

  /** Check the active step and recover existing progress before saving a new name. */
  async continue(): Promise<void>
  {
    if (this.state() !== SurveyState.Ready)
      return;
    if (this.currentStep() === SurveyStep.Work) {
      await this.continueWork();
      return;
    }
    if (this.currentStep() > SurveyStep.Work) {
      await this.continueChoiceStep();
      return;
    }
    const answers = this.nameDraft.checkedAnswers();
    if (!answers) {
      return;
    }
    if (!this.progress() || this.draftWithoutProgress) {
      await this.readProgress(true);
      if (this.state() !== SurveyState.Ready)
        return;
      if (this.progress()?.survey.steps.length) {
        this.stateValue.set(SurveyState.Recovered);
        this.announcementValue.set('Saved survey progress was found. Choose how to continue.');
        return;
      }
    }
    const saved = savedName.safeParse(this.progress()?.survey.steps[0]?.answers);
    if (saved.success && saved.data.preferredName === answers.preferredName &&
        saved.data.pronouns === answers.pronouns) {
      this.openStep(SurveyStep.Work);
      return;
    }
    await this.submit({ operation: SetupAction.SaveAnswer, answers });
  }

  /** Submit one step even if the save immediately opens the next one. */
  private async continueChoiceStep(): Promise<void>
  {
    // Keep this submission on one step even when the confirmed save opens the next one.
    const step = this.currentStep();
    if (step === SurveyStep.Style) {
      await this.continueStyle();
      return;
    }
    if (step === SurveyStep.Tasks)
      await this.continueTasks();
  }

  /** Advance without a write when the work answer still matches the saved one. */
  private async continueWork(): Promise<void>
  {
    const checked = this.work.checkedAnswers();
    if (checked.state === WorkDecision.Wait)
      return;
    if (checked.state === WorkDecision.Unchanged)
    {
      this.openStep(SurveyStep.Style);
      return;
    }
    const answers = checked.answers;
    await this.submit({ operation: SetupAction.SaveAnswer, answers });
  }

  /** Ask before a changed writing style clears an existing task answer. */
  private async continueStyle(): Promise<void>
  {
    const answers = this.choices.styleAnswers();
    const saved = savedStyle.safeParse(this.progress()?.survey.steps[2]?.answers);
    if (saved.success && sameStyleAnswers(saved.data, answers)) {
      this.openStep(SurveyStep.Tasks);
      return;
    }
    if (saved.success && (this.progress()?.survey.steps.length ?? 0) > 3 &&
        !this.choices.laterAnswersConfirmation()) {
      this.choices.askToReplaceLaterAnswers();
      return;
    }
    await this.submit({ operation: SetupAction.SaveAnswer, answers });
  }

  /** Return to review without a new save when the chosen tasks are unchanged. */
  private async continueTasks(): Promise<void>
  {
    const answers = this.choices.checkedTaskAnswers();
    if (!answers) {
      return;
    }
    const saved = savedTasks.safeParse(this.progress()?.survey.steps[3]?.answers);
    if (saved.success && sameTaskAnswers(saved.data, answers)) {
      this.choices.finishEditingTasks();
      return;
    }
    await this.submit({ operation: SetupAction.SaveAnswer, answers });
  }

  /** Let the button and its action use the same confirmed permission to skip. */
  canSkip(): boolean
  {
    const allowedActions = this.progress()?.allowedActions;
    return this.state() === SurveyState.Ready && !!allowedActions?.includes(SetupAction.Skip);
  }

  /** Allow a skip only when the latest progress explicitly offers it. */
  async skip(): Promise<void>
  {
    if (!this.canSkip())
      return;
    await this.submit({ operation: SetupAction.Skip });
  }

  /** Keep the command ID and survey position together for a later status check. */
  private async submit(action: SurveyAction): Promise<void>
  {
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
  private async postSurvey(command: SurveyCommand): Promise<void>
  {
    this.stateValue.set(SurveyState.Saving);
    const request = this.request;
    try {
      const response = await postOnboardingCommand(command, request.signal);
      if (request.signal.aborted || request !== this.request)
        return;
      if (response.ok) {
        await this.confirmSave(response, request);
        return;
      }
      if (response.status === 503)
      {
        const unconfirmed = await readOnboardingReply(response, unknownSurveyStatusSchema);
        if (request.signal.aborted || request !== this.request)
          return;
        this.stateValue.set(unconfirmed ? SurveyState.Unconfirmed : SurveyState.Unavailable);
        return;
      }
      this.handleWriteRefusal(response.status);
    } catch {
      if (request.signal.aborted || request !== this.request)
        return;
      this.stateValue.set(SurveyState.Unconfirmed);
    }
  }

  /** Distinguish changed access, competing edits and uncertain saves before retrying. */
  private handleWriteRefusal(status: number): void
  {
    if (status === 401) {
      this.clearAccess();
      this.stateValue.set(SurveyState.SignedOut);
    }
    else if (status === 403)
      this.clearAccess();
    else if (status === 409)
      void this.reviewConflict();
    else if (status === 425)
      this.stateValue.set(SurveyState.Applying);
    else
      this.stateValue.set(SurveyState.Failed);
  }

  /** Distinguish a survey answer from a skip choice in the status message. */
  saveSubject(): SaveSubject
  {
    if (this.pendingCommand?.operation === SetupAction.SaveAnswer) {
      return SaveSubject.Answer;
    }
    return SaveSubject.Choice;
  }

  /** Read the complete receipt before opening another step or leaving the page. */
  private async confirmSave(response: Response, request: AbortController): Promise<void>
  {
    const receipt = surveyReceiptSchema.parse(await response.json());
    if (request.signal.aborted || request !== this.request)
      return;
    if (receipt.status !== SurveySaveStatus.Confirmed) {
      this.stateValue.set(SurveyState.Unconfirmed);
      return;
    }
    if (this.pendingCommand?.operation === SetupAction.Skip) {
      this.navigate('/workspace');
      return;
    }
    await this.readProgress(false);
    if (this.state() === SurveyState.Ready) {
      this.pendingCommand = null;
    }
  }

  /** Keep the draft beside fresh progress after a competing save. */
  private async reviewConflict(): Promise<void>
  {
    await this.readProgress(true);
    if (this.state() !== SurveyState.Ready)
      return;
    if (this.progress()?.survey.nextStep === 1) {
      this.openStep(SurveyStep.Name);
    }
    this.stateValue.set(SurveyState.Conflict);
  }

  /** Recover an uncertain result without repeating the save or skip command. */
  async checkStatus(): Promise<void>
  {
    const command = this.pendingCommand;
    if (this.state() !== SurveyState.Unconfirmed || !command) {
      return;
    }
    this.stateValue.set(SurveyState.Saving);
    const request = this.request;
    try {
      const response = await fetch(onboardingReceiptPath(command.commandId), {
        cache: 'no-store', signal: request.signal,
      });
      if (request.signal.aborted || request !== this.request)
        return;
      if (response.status === 401) {
        this.clearAccess();
        this.stateValue.set(SurveyState.SignedOut);
      }
      else if (response.status === 403)
        this.clearAccess();
      else if (!response.ok)
        this.stateValue.set(SurveyState.Unconfirmed);
      else
        await this.confirmSave(response, request);
    } catch {
      if (!request.signal.aborted)
        this.stateValue.set(SurveyState.Unconfirmed);
    }
  }

  /** Return to the form after a failed save without sending another request. */
  retry(): void
  {
    this.pendingCommand = null;
    this.stateValue.set(SurveyState.Ready);
  }

  /** Reopen the current step so the person can check a conflicting edit. */
  review(): void
  {
    this.pendingCommand = null;
    this.stateValue.set(SurveyState.Ready);
    this.openStep(this.currentStep());
  }

  /** Let the person draft a name while progress still needs checking. */
  startAgain(): void
  {
    this.draftWithoutProgress = true;
    this.stateValue.set(SurveyState.Ready);
    this.openStep(SurveyStep.Name);
  }

  /** Repeat the progress check after a failed read. */
  tryLoadingAgain(): void
  {
    void this.load();
  }

  /** Show the saved name when asking which answers to keep. */
  private readRecoveredName(): string
  {
    const saved = savedName.safeParse(this.progress()?.survey.steps[0]?.answers);
    if (!saved.success)
      return '';
    return saved.data.preferredName;
  }

  /** Resume the saved step and replace the local draft with confirmed answers. */
  keepSavedProgress(): void
  {
    const progress = this.progress();
    if (this.state() !== SurveyState.Recovered || !progress)
      return;
    this.restoreConfirmedAnswers(progress);
    this.openStep(progress.survey.nextStep ?? SurveyStep.Tasks);
    this.stateValue.set(SurveyState.Ready);
  }

  /** Return to the first draft so the person can compare it with the saved name. */
  editRecoveredStep(): void
  {
    if (this.state() !== SurveyState.Recovered)
      return;
    this.stateValue.set(SurveyState.Ready);
    this.openStep(SurveyStep.Name);
  }

  /** Reopen the previous step without saving any edits. */
  back(): void
  {
    if (this.currentStep() > SurveyStep.Name)
      this.openStep(this.currentStep() - 1);
  }
}
