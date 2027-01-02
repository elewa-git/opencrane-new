/** @file Track one private persona review from generation through approval or restart. */
import { computed, signal } from '@angular/core';
import {
  personaProgressSchema, personaRevisionListSchema, personaDetailSchema,
  personaApprovalReceiptSchema, personaRevisionReceiptSchema, surveyRestartReceiptSchema,
  welcomeAvailabilitySchema,
} from '@opencrane/protocol-agents-persona';
import { matchesCurrentRevision } from '@opencrane/protocol-agents-persona/review';
import type { PersonaDetail, PersonaProgress } from '@opencrane/protocol-agents-persona/types';
import type { PersonaCommand } from '@opencrane/protocol-agents-survey/types';
import { unknownSurveyStatusSchema } from '@opencrane/protocol-agents-survey';
import { RevisionMode, surveyStepCount } from '@opencrane/protocol-agents-survey/choices';
import { WelcomeStatus } from '@opencrane/protocol-agents-onboarding/entry';
import { emptyDraft } from '../onboarding.types';
import { ProgressKind } from '../progress/onboarding-progress.types';
import { SetupAction } from '../requests/onboarding-command.types';
import { postOnboardingCommand } from '../requests/onboarding-command';
import { readOnboardingReply } from '../requests/onboarding-reply';
import { OnboardingProgressStore } from '../progress/onboarding-progress.store';
import { personaEditError } from './persona-edit-text';
import {
  OnboardingRoute,
  onboardingReceiptPath,
  personaRevisionPath,
} from '@opencrane/protocol-agents-onboarding/routes';
import { pendingStates, PendingKind, ReviewState } from './persona-review.types';

/** Keep the reviewed revision, unsaved words and active command together for one visit. */
export class PersonaReviewStore
{
  private readonly onboarding = new OnboardingProgressStore(personaProgressSchema);
  private readonly focusEdit: () => void;
  private readonly focusRestart: () => void;
  private returnFocus?: () => void;
  private commandId: string | null = null;
  private hasUnsavedConflict = false;
  private request = new AbortController();

  private readonly stateValue = signal<ReviewState>(ReviewState.Loading);
  private readonly detailValue = signal<PersonaDetail | null>(null);
  private readonly changedValue = signal(false);
  private readonly approvalTimeValue = signal<string | null>(null);
  private readonly approvedRevisionValue = signal<number | null>(null);
  private readonly draftValue = signal('');
  private readonly editErrorValue = signal('');

  /** Tell the review screen which action or status is available. */
  readonly state = this.stateValue.asReadonly();
  /** Show the checked version of the persona the member is reviewing. */
  readonly detail = this.detailValue.asReadonly();
  /** Warn when another revision has replaced the one on screen. */
  readonly changed = this.changedValue.asReadonly();
  /** Show when Server recorded approval. */
  readonly approvalTime = this.approvalTimeValue.asReadonly();
  /** Identify the version the member approved. */
  readonly approvedRevision = this.approvedRevisionValue.asReadonly();
  /** Keep an unsaved edit available for comparison after a conflict. */
  readonly draft = this.draftValue.asReadonly();
  /** Explain why the editor cannot submit the current text. */
  readonly editError = this.editErrorValue.asReadonly();
  /** Allow a save only while the editor accepts changes. */
  readonly canSave = computed(this.editIsOpen.bind(this));

  /** Ask the screen to move focus when a dialog opens or needs a correction. */
  constructor(focusEdit: () => void, focusRestart: () => void)
  {
    this.focusEdit = focusEdit;
    this.focusRestart = focusRestart;
  }

  /** Load the saved review once the screen can display it. */
  start(): Promise<void>
  {
    return this.load();
  }

  /** Stop outstanding reads and discard the private draft on leaving review. */
  close(): void
  {
    this.request.abort();
    this.onboarding.clear();
    this.detailValue.set(null);
    this.approvalTimeValue.set(null);
    this.approvedRevisionValue.set(null);
    this.draftValue.set('');
    this.hasUnsavedConflict = false;
  }

  /** Keep private review replies out of caches and honour cancellation. */
  private async read(url: string, request: AbortController): Promise<Response>
  {
    return fetch(url, { cache: 'no-store', signal: request.signal });
  }

  /** Prevent a superseded request from changing the current review. */
  private active(request: AbortController): boolean
  {
    return !request.signal.aborted && request === this.request;
  }

  /** Clear private text on a refusal and distinguish it from other read failures. */
  private checkAccess(response: Response): boolean
  {
    if (response.status === 401 || response.status === 403) {
      this.clearAccess(response.status);
      return false;
    }
    if (!response.ok)
      throw new Error('Persona read unavailable');
    return true;
  }

  /** Cancel work and remove the draft, revision and command reference on access loss. */
  private clearAccess(status: number): void
  {
    this.request.abort();
    this.request = new AbortController();
    this.detailValue.set(null);
    this.approvalTimeValue.set(null);
    this.approvedRevisionValue.set(null);
    this.draftValue.set('');
    this.hasUnsavedConflict = false;
    this.onboarding.clear();
    this.commandId = null;
    this.stateValue.set(status === 401 ? ReviewState.SignedOut : ReviewState.Refused);
  }

  /** A late access refusal still clears private text. Ignore other superseded replies. */
  private async readProgress(request: AbortController): Promise<PersonaProgress | null>
  {
    const reply = await this.onboarding.refresh(request.signal);
    if (reply.kind === ProgressKind.Refused) {
      if (reply.status === 401 || reply.status === 403)
        this.clearAccess(reply.status);
      else if (this.active(request))
        this.stateValue.set(ReviewState.Unavailable);
      return null;
    }
    if (reply.kind === ProgressKind.Cancelled)
      return null;
    return reply.progress;
  }

  /** Read saved answers and assistant availability before selecting a revision. */
  private async load(allowGeneration = true): Promise<void>
  {
    this.request.abort();
    const request = new AbortController();
    this.request = request;
    this.detailValue.set(null);
    this.approvalTimeValue.set(null);
    this.approvedRevisionValue.set(null);
    this.onboarding.clear();
    this.stateValue.set(ReviewState.Loading);
    try {
      const progress = await this.readProgress(request);
      if (!progress || !this.active(request))
        return;
      if (!await this.checkAssistantAvailability(request))
        return;
      if (progress.survey.steps.length !== surveyStepCount) {
        this.stateValue.set(ReviewState.Absent);
        return;
      }
      this.approvedRevisionValue.set(progress.approval?.revision ?? null);
      this.approvalTimeValue.set(progress.approval?.time ?? null);
      if (progress.currentRevision === null) {
        if (allowGeneration) {
          await this.generateFirstRevision(progress, request);
        } else {
          this.stateValue.set(ReviewState.Stale);
        }
        return;
      }
      await this.loadCurrentRevision(progress, request);
    } catch {
      if (this.active(request))
        this.stateValue.set(ReviewState.Unavailable);
    }
  }

  /** Skip generation when setup can proceed without a personal assistant. */
  private async checkAssistantAvailability(request: AbortController): Promise<boolean>
  {
    const response = await this.read(OnboardingRoute.Welcome, request);
    if (!this.checkAccess(response) || !this.active(request))
      return false;
    const availability = welcomeAvailabilitySchema.parse(await response.json());
    if (!this.active(request))
      return false;
    if (availability.status !== WelcomeStatus.NotStarted)
      return true;
    if (availability.assistantAssigned === false) {
      this.stateValue.set(ReviewState.NoAssistant);
      return false;
    }
    if (availability.assistantAssigned !== true) {
      this.stateValue.set(ReviewState.Unavailable);
      return false;
    }
    return true;
  }

  /** Confirm the selected revision still belongs to the latest survey before showing it. */
  private async loadCurrentRevision(progress: PersonaProgress, request: AbortController): Promise<void>
  {
    const listResponse = await this.read(OnboardingRoute.Revisions, request);
    if (!this.checkAccess(listResponse) || !this.active(request))
      return;
    const list = personaRevisionListSchema.parse(await listResponse.json());
    if (!this.active(request))
      return;
    /** Compare each revision with the version the member is allowed to review. */
    function matchesRevision(row: typeof list.revisions[number]): boolean
    {
      return row.revision === progress.currentRevision;
    }
    const selected = list.revisions.find(matchesRevision);
    if (!selected || list.currentRevision !== progress.currentRevision) {
      this.stateValue.set(ReviewState.Stale);
      return;
    }
    const detailUrl = personaRevisionPath(selected.revisionId);
    const detailResponse = await this.read(detailUrl, request);
    if (!this.checkAccess(detailResponse) || !this.active(request))
      return;
    const detail = personaDetailSchema.parse(await detailResponse.json());
    if (!this.active(request))
      return;
    if (!matchesCurrentRevision(detail, selected.revisionId, progress)) {
      this.stateValue.set(ReviewState.Stale);
      return;
    }
    this.detailValue.set(detail);
    if (progress.approval?.revisionId === detail.revisionId &&
        progress.approval.revision === detail.revision) {
      this.stateValue.set(ReviewState.Approved);
    } else {
      this.stateValue.set(ReviewState.Ready);
    }
  }

  /** Request the initial draft once and retain its command ID if the result is uncertain. */
  private async generateFirstRevision(progress: PersonaProgress, request: AbortController): Promise<void>
  {
    const command: PersonaCommand = {
      operation: SetupAction.Revise, mode: RevisionMode.Generate,
      commandId: crypto.randomUUID(),
      generation: progress.survey.generation, expectedPosition: progress.survey.position,
    };
    await this.send(command, request);
  }

  /** Submit once and keep the command id while the result is uncertain. */
  private async send(command: PersonaCommand, request: AbortController): Promise<void>
  {
    const kind = this.commandKind(command);
    const states = pendingStates[kind];
    this.commandId = command.commandId;
    this.stateValue.set(states.busy);
    try
    {
      const response = await postOnboardingCommand(command, request.signal);
      if (response.status === 401 || response.status === 403)
      {
        this.clearAccess(response.status);
        return;
      }
      if (!this.active(request))
        return;
      if (response.status === 409)
        await this.reviewConflict(kind);
      else if (response.ok)
        await this.confirmAction(kind, response, request);
      else
        await this.checkRefusal(kind, response, request);
    }
    catch (failure)
    {
      if (!this.active(request))
        return;
      // Keep private text out of logs when a response cannot be decoded.
      const cause = failure instanceof Error ? failure.name : typeof failure;
      console.warn('Could not confirm the persona change', { cause });
      this.stateValue.set(states.unconfirmed);
    }
  }

  /** Separate the two revision modes so a conflict never overwrites a private edit. */
  private commandKind(command: PersonaCommand): PendingKind
  {
    if (command.operation !== SetupAction.Revise)
      return command.operation;
    if (command.mode === RevisionMode.Generate)
      return PendingKind.Generation;
    return PendingKind.Edit;
  }

  /** Recover a competing save without repeating a revision or a restart. */
  private async reviewConflict(kind: PendingKind): Promise<void>
  {
    const approval = kind === PendingKind.Approve;
    if (!approval)
      this.commandId = null;
    this.changedValue.set(true);
    await this.load(approval);
    if (kind === PendingKind.Edit)
      this.showEditConflict();
  }

  /** Confirm the requested operation with its own receipt and matching identifiers. */
  private confirmAction(kind: PendingKind, response: Response, request: AbortController)
  {
    if (kind === PendingKind.Generation)
      return this.confirmGeneration(response, request);
    if (kind === PendingKind.Edit)
      return this.confirmEdit(response, request);
    if (kind === PendingKind.Restart)
      return this.confirmRestart(response, request);
    return this.confirm(response, request);
  }

  /** Offer a status lookup only when Server reports that the outcome is still uncertain. */
  private async checkRefusal(kind: PendingKind, response: Response, request: AbortController)
  {
    const unconfirmed = await readOnboardingReply(response, unknownSurveyStatusSchema);
    if (!this.active(request))
      return;
    if (!unconfirmed && kind === PendingKind.Generation)
      this.commandId = null;
    this.stateValue.set(unconfirmed ? pendingStates[kind].unconfirmed : ReviewState.Unavailable);
  }

  /** Reload after a matching receipt without issuing another generation request. */
  private async confirmGeneration(response: Response, request: AbortController): Promise<void>
  {
    const receipt = await readOnboardingReply(response, personaRevisionReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId) {
      this.stateValue.set(ReviewState.GenerationUnconfirmed);
      return;
    }
    this.commandId = null;
    await this.load(false);
  }

  /** Read the latest saved review after a temporary failure. */
  tryAgain(): void
  {
    void this.load();
  }

  /** Preserve a conflicting draft when reopening the editor beside a newer revision. */
  openEdit(returnFocus: () => void): void
  {
    const detail = this.detail();
    if (!detail || (this.state() !== ReviewState.Ready && this.state() !== ReviewState.Approved))
      return;
    this.returnFocus = returnFocus;
    if (!this.hasUnsavedConflict)
      this.draftValue.set(detail.replacement);
    this.editErrorValue.set('');
    this.stateValue.set(this.hasUnsavedConflict ? ReviewState.EditConflict : ReviewState.Editing);
    setTimeout(this.focusEdit);
  }

  /** Clear the previous validation message when the person changes the draft. */
  edit(text: string): void
  {
    this.draftValue.set(text);
    this.editErrorValue.set('');
  }

  /** Show the consequences before accepting a request to start the survey again. */
  openRestart(returnFocus: () => void): void
  {
    if (!this.detail() || (this.state() !== ReviewState.Ready && this.state() !== ReviewState.Approved))
      return;
    this.returnFocus = returnFocus;
    this.stateValue.set(ReviewState.ReviewRestart);
    setTimeout(this.focusRestart);
  }

  /** Restore the reviewed revision and keep a conflicting draft only when requested. */
  cancelDialog(discardConflict = true): void
  {
    if (this.state() !== ReviewState.Editing && this.state() !== ReviewState.EditConflict &&
        this.state() !== ReviewState.ReviewRestart)
      return;
    if (this.state() === ReviewState.EditConflict && discardConflict) {
      this.draftValue.set('');
      this.hasUnsavedConflict = false;
    }
    this.stateValue.set(this.approvedRevision() === this.detail()?.revision ? ReviewState.Approved : ReviewState.Ready);
    if (this.returnFocus)
      setTimeout(this.returnFocus);
  }

  /** Allow editing both a current revision and unsaved text after a conflict. */
  private editIsOpen(): boolean
  {
    return this.state() === ReviewState.Editing || this.state() === ReviewState.EditConflict;
  }

  /** Explain why the current draft cannot be submitted before saving a revision. */
  private validEdit(): boolean
  {
    const error = personaEditError(this.draft());
    this.editErrorValue.set(error ?? emptyDraft);
    return error === null;
  }

  /** Send one replacement against the reviewed survey position and keep edits on conflict. */
  async saveEdit(): Promise<void>
  {
    const progress = this.onboarding.progress();
    if (!this.canSave() || !progress)
      return;
    if (!this.validEdit()) {
      this.focusEdit();
      return;
    }
    const command: PersonaCommand = {
      operation: SetupAction.Revise, mode: RevisionMode.Replace,
      commandId: crypto.randomUUID(),
      generation: progress.survey.generation, expectedPosition: progress.survey.position,
      replacement: this.draft(),
    };
    await this.send(command, this.request);
  }

  /** Present unsaved words beside the latest version after another device saved first. */
  private showEditConflict(): void
  {
    if (!this.detail() || (this.state() !== ReviewState.Ready && this.state() !== ReviewState.Approved))
      return;
    this.hasUnsavedConflict = true;
    this.stateValue.set(ReviewState.EditConflict);
    setTimeout(this.focusEdit);
  }

  /** Clear the draft only after matching the receipt to the original save. */
  private async confirmEdit(response: Response, request: AbortController): Promise<void>
  {
    const receipt = await readOnboardingReply(response, personaRevisionReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId) {
      this.stateValue.set(ReviewState.EditUnconfirmed);
      return;
    }
    this.commandId = null;
    this.draftValue.set('');
    this.hasUnsavedConflict = false;
    await this.load(false);
  }

  /** Restart the reviewed survey generation and retain its command ID for status checks. */
  async restart(): Promise<void>
  {
    const progress = this.onboarding.progress();
    if (this.state() !== ReviewState.ReviewRestart || !progress)
      return;
    const command: PersonaCommand = {
      operation: SetupAction.Restart,
      commandId: crypto.randomUUID(),
      generation: progress.survey.generation, expectedPosition: progress.survey.position,
    };
    await this.send(command, this.request);
  }

  /** Discard the former review only after the server confirms this restart. */
  private async confirmRestart(response: Response, request: AbortController): Promise<void>
  {
    const receipt = await readOnboardingReply(response, surveyRestartReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId) {
      this.stateValue.set(ReviewState.RestartUnconfirmed);
      return;
    }
    this.commandId = null;
    this.detailValue.set(null);
    this.draftValue.set('');
    this.stateValue.set(ReviewState.Restarted);
  }

  /** Bind approval to the displayed revision and the survey position it came from. */
  async approve(): Promise<void>
  {
    const progress = this.onboarding.progress();
    const detail = this.detail();
    if (this.state() !== ReviewState.Ready || !progress || !detail)
      return;
    const command: PersonaCommand = {
      operation: SetupAction.Approve,
      commandId: crypto.randomUUID(),
      generation: progress.survey.generation, expectedPosition: progress.survey.position,
      revision: detail.revision, revisionId: detail.revisionId,
    };
    await this.send(command, this.request);
  }

  /** Only show approval after matching the command and both revision identifiers. */
  private async confirm(response: Response, request: AbortController): Promise<void>
  {
    const receipt = await readOnboardingReply(response, personaApprovalReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId ||
        receipt.revision !== this.detail()?.revision ||
        receipt.revisionId !== this.detail()?.revisionId) {
      this.stateValue.set(ReviewState.Unconfirmed);
      return;
    }
    this.commandId = null;
    this.changedValue.set(false);
    this.approvalTimeValue.set(receipt.time);
    this.approvedRevisionValue.set(receipt.revision);
    this.stateValue.set(ReviewState.Approved);
  }

  /** Check the original command without repeating creation, editing, restart or approval. */
  async checkStatus(): Promise<void>
  {
    const commandId = this.commandId;
    const kind = this.pendingKind();
    if (!commandId || !kind)
      return;
    this.stateValue.set(pendingStates[kind].busy);
    const request = this.request;
    try {
      const response = await this.read(onboardingReceiptPath(commandId), request);
      if (response.status === 401 || response.status === 403) {
        this.clearAccess(response.status);
      } else if (!this.active(request)) {
        return;
      } else {
        await this.checkReceipt(kind, response, request);
      }
    } catch {
      if (this.active(request))
        this.stateValue.set(pendingStates[kind].unconfirmed);
    }
  }

  /** Identify which pending action determines the expected receipt. */
  private pendingKind(): PendingKind | null
  {
    const state = this.state();
    if (state === ReviewState.GenerationUnconfirmed)
      return PendingKind.Generation;
    if (state === ReviewState.EditUnconfirmed)
      return PendingKind.Edit;
    if (state === ReviewState.RestartUnconfirmed)
      return PendingKind.Restart;
    if (state === ReviewState.Unconfirmed)
      return PendingKind.Approve;
    return null;
  }

  /** Keep incomplete generation and approval checks pending until a matching receipt arrives. */
  private async checkReceipt(kind: PendingKind, response: Response, request: AbortController)
  {
    const requireSuccess = kind === PendingKind.Generation || kind === PendingKind.Approve;
    const states = pendingStates[kind];
    if (requireSuccess && !response.ok)
    {
      this.stateValue.set(states.unconfirmed);
      return;
    }
    await this.confirmAction(kind, response, request);
    if (requireSuccess && this.state() === states.busy)
      this.stateValue.set(states.unconfirmed);
  }
}
