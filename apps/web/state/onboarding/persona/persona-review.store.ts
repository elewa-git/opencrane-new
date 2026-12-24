/** @file Track one private persona review from generation through approval or restart. */
import { computed, signal } from '@angular/core';
import {
  personaProgressSchema, personaRevisionListSchema, personaDetailSchema,
  personaApprovalReceiptSchema, personaRevisionReceiptSchema, surveyRestartReceiptSchema,
  welcomeAvailabilitySchema, matchesCurrentRevision, type PersonaProgress, type PersonaDetail,
  unknownSurveyStatusSchema, type PersonaCommand,
} from '@opencrane/protocol';
import { postOnboardingCommand } from '../requests/onboarding-command';
import { readOnboardingReply } from '../requests/onboarding-reply';
import { OnboardingProgressStore } from '../progress/onboarding-progress.store';
import { personaEditError } from './persona-edit-text';
import { pendingStates, type PendingKind, type ReviewState } from './persona-review.types';

/** Keep the reviewed revision, unsaved words and active command together for one visit. */
export class PersonaReviewStore {
  private readonly onboarding = new OnboardingProgressStore(personaProgressSchema);
  private readonly focusEdit: () => void;
  private readonly focusRestart: () => void;
  private returnFocus?: () => void;
  private commandId: string | null = null;
  private hasUnsavedConflict = false;
  private request = new AbortController();

  private readonly stateValue = signal<ReviewState>('loading');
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
  constructor(focusEdit: () => void, focusRestart: () => void) {
    this.focusEdit = focusEdit;
    this.focusRestart = focusRestart;
  }

  /** Load the saved review once the screen can display it. */
  start(): Promise<void> {
    return this.load();
  }

  /** Stop outstanding reads and discard the private draft on leaving review. */
  close(): void {
    this.request.abort();
    this.onboarding.clear();
    this.detailValue.set(null);
    this.approvalTimeValue.set(null);
    this.approvedRevisionValue.set(null);
    this.draftValue.set('');
    this.hasUnsavedConflict = false;
  }

  /** Keep private review replies out of caches and honour cancellation. */
  private async read(url: string, request: AbortController): Promise<Response> {
    return fetch(url, { cache: 'no-store', signal: request.signal });
  }

  /** Prevent a superseded request from changing the current review. */
  private active(request: AbortController): boolean {
    return !request.signal.aborted && request === this.request;
  }

  /** Clear private text on a refusal and distinguish it from other read failures. */
  private checkAccess(response: Response): boolean {
    if (response.status === 401 || response.status === 403) {
      this.clearAccess(response.status);
      return false;
    }
    if (!response.ok) throw new Error('Persona read unavailable');
    return true;
  }

  /** Cancel work and remove the draft, revision and command reference on access loss. */
  private clearAccess(status: number): void {
    this.request.abort();
    this.request = new AbortController();
    this.detailValue.set(null);
    this.approvalTimeValue.set(null);
    this.approvedRevisionValue.set(null);
    this.draftValue.set('');
    this.hasUnsavedConflict = false;
    this.onboarding.clear();
    this.commandId = null;
    this.stateValue.set(status === 401 ? 'signed_out' : 'refused');
  }

  /** A late access refusal still clears private text. Ignore other superseded replies. */
  private async readProgress(request: AbortController): Promise<PersonaProgress | null> {
    const reply = await this.onboarding.refresh(request.signal);
    if (reply.kind === 'refused') {
      if (reply.status === 401 || reply.status === 403) this.clearAccess(reply.status);
      else if (this.active(request)) this.stateValue.set('unavailable');
      return null;
    }
    if (reply.kind === 'cancelled') return null;
    return reply.progress;
  }

  /** Read saved answers and assistant availability before selecting a revision. */
  private async load(allowGeneration = true): Promise<void> {
    this.request.abort();
    const request = new AbortController();
    this.request = request;
    this.detailValue.set(null);
    this.approvalTimeValue.set(null);
    this.approvedRevisionValue.set(null);
    this.onboarding.clear();
    this.stateValue.set('loading');
    try {
      const progress = await this.readProgress(request);
      if (!progress || !this.active(request)) return;
      if (!await this.checkAssistantAvailability(request)) return;
      if (progress.survey.steps.length !== 4) {
        this.stateValue.set('absent');
        return;
      }
      this.approvedRevisionValue.set(progress.approval?.revision ?? null);
      this.approvalTimeValue.set(progress.approval?.time ?? null);
      if (progress.currentRevision === null) {
        if (allowGeneration) {
          await this.generateFirstRevision(progress, request);
        } else {
          this.stateValue.set('stale');
        }
        return;
      }
      await this.loadCurrentRevision(progress, request);
    } catch {
      if (this.active(request)) this.stateValue.set('unavailable');
    }
  }

  /** Skip generation when setup can proceed without a personal assistant. */
  private async checkAssistantAvailability(request: AbortController): Promise<boolean> {
    const response = await this.read('/api/onboarding/welcome', request);
    if (!this.checkAccess(response) || !this.active(request)) return false;
    const availability = welcomeAvailabilitySchema.parse(await response.json());
    if (!this.active(request)) return false;
    if (availability.status !== 'not_started') return true;
    if (availability.assistantAssigned === false) {
      this.stateValue.set('no_assistant');
      return false;
    }
    if (availability.assistantAssigned !== true) {
      this.stateValue.set('unavailable');
      return false;
    }
    return true;
  }

  /** Confirm the selected revision still belongs to the latest survey before showing it. */
  private async loadCurrentRevision(progress: PersonaProgress, request: AbortController): Promise<void> {
    const listResponse = await this.read('/api/onboarding/persona/revisions', request);
    if (!this.checkAccess(listResponse) || !this.active(request)) return;
    const list = personaRevisionListSchema.parse(await listResponse.json());
    if (!this.active(request)) return;
    const selected = list.revisions.find(row => row.revision === progress.currentRevision);
    if (!selected || list.currentRevision !== progress.currentRevision) {
      this.stateValue.set('stale');
      return;
    }
    const detailUrl = `/api/onboarding/persona/revisions/${selected.revisionId}`;
    const detailResponse = await this.read(detailUrl, request);
    if (!this.checkAccess(detailResponse) || !this.active(request)) return;
    const detail = personaDetailSchema.parse(await detailResponse.json());
    if (!this.active(request)) return;
    if (!matchesCurrentRevision(detail, selected.revisionId, progress)) {
      this.stateValue.set('stale');
      return;
    }
    this.detailValue.set(detail);
    if (progress.approval?.revisionId === detail.revisionId &&
        progress.approval.revision === detail.revision) {
      this.stateValue.set('approved');
    } else {
      this.stateValue.set('ready');
    }
  }

  /** Request the initial draft once and retain its command ID if the result is uncertain. */
  private async generateFirstRevision(progress: PersonaProgress, request: AbortController): Promise<void> {
    const commandId = crypto.randomUUID();
    this.commandId = commandId;
    this.stateValue.set('generating');
    try {
      const command: PersonaCommand = { operation: 'revise', mode: 'generate', commandId,
        generation: progress.survey.generation, expectedPosition: progress.survey.position };
      const response = await postOnboardingCommand(command, request.signal);
      if (response.status === 401 || response.status === 403) {
        this.clearAccess(response.status);
      } else if (!this.active(request)) {
        return;
      } else if (response.status === 409) {
        this.commandId = null;
        this.changedValue.set(true);
        await this.load(false);
      } else if (response.ok) {
        await this.confirmGeneration(response, request);
      } else {
        const unconfirmed = await readOnboardingReply(response, unknownSurveyStatusSchema);
        if (!this.active(request))
          return;
        if (unconfirmed) {
          this.stateValue.set('generation_unknown');
        } else {
          this.commandId = null;
          this.stateValue.set('unavailable');
        }
      }
    } catch {
      if (this.active(request)) this.stateValue.set('generation_unknown');
    }
  }

  /** Reload after a matching receipt without issuing another generation request. */
  private async confirmGeneration(response: Response, request: AbortController): Promise<void> {
    const receipt = await readOnboardingReply(response, personaRevisionReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId) {
      this.stateValue.set('generation_unknown');
      return;
    }
    this.commandId = null;
    await this.load(false);
  }

  /** Read the latest saved review after a temporary failure. */
  tryAgain(): void {
    void this.load();
  }

  /** Preserve a conflicting draft when reopening the editor beside a newer revision. */
  openEdit(returnFocus: () => void): void {
    const detail = this.detail();
    if (!detail || (this.state() !== 'ready' && this.state() !== 'approved')) return;
    this.returnFocus = returnFocus;
    if (!this.hasUnsavedConflict) this.draftValue.set(detail.replacement);
    this.editErrorValue.set('');
    this.stateValue.set(this.hasUnsavedConflict ? 'edit_conflict' : 'editing');
    setTimeout(this.focusEdit);
  }

  /** Clear the previous validation message when the person changes the draft. */
  edit(text: string): void {
    this.draftValue.set(text);
    this.editErrorValue.set('');
  }

  /** Show the consequences before accepting a request to start the survey again. */
  openRestart(returnFocus: () => void): void {
    if (!this.detail() || (this.state() !== 'ready' && this.state() !== 'approved')) return;
    this.returnFocus = returnFocus;
    this.stateValue.set('restart_review');
    setTimeout(this.focusRestart);
  }

  /** Restore the reviewed revision and keep a conflicting draft only when requested. */
  cancelDialog(discardConflict = true): void {
    if (this.state() !== 'editing' && this.state() !== 'edit_conflict' &&
        this.state() !== 'restart_review') return;
    if (this.state() === 'edit_conflict' && discardConflict) {
      this.draftValue.set('');
      this.hasUnsavedConflict = false;
    }
    this.stateValue.set(this.approvedRevision() === this.detail()?.revision ? 'approved' : 'ready');
    if (this.returnFocus) setTimeout(this.returnFocus);
  }

  /** Allow editing both a current revision and unsaved text after a conflict. */
  private editIsOpen(): boolean {
    return this.state() === 'editing' || this.state() === 'edit_conflict';
  }

  /** Explain why the current draft cannot be submitted before saving a revision. */
  private validEdit(): boolean {
    const error = personaEditError(this.draft());
    this.editErrorValue.set(error ?? '');
    return error === null;
  }

  /** Send one replacement against the reviewed survey position and keep edits on conflict. */
  async saveEdit(): Promise<void> {
    const progress = this.onboarding.progress();
    if (!this.canSave() || !progress) return;
    if (!this.validEdit()) {
      this.focusEdit();
      return;
    }
    const commandId = crypto.randomUUID();
    this.commandId = commandId;
    this.stateValue.set('edit_saving');
    const request = this.request;
    try {
      const command: PersonaCommand = { operation: 'revise', mode: 'replace', commandId,
        generation: progress.survey.generation, expectedPosition: progress.survey.position,
        replacement: this.draft() };
      const response = await postOnboardingCommand(command, request.signal);
      if (response.status === 401 || response.status === 403) {
        this.clearAccess(response.status);
      } else if (!this.active(request)) {
        return;
      } else if (response.status === 409) {
        this.commandId = null;
        this.changedValue.set(true);
        await this.load(false);
        this.showEditConflict();
      } else if (response.ok) {
        await this.confirmEdit(response, request);
      } else {
        const unconfirmed = await readOnboardingReply(response, unknownSurveyStatusSchema);
        if (!this.active(request))
          return;
        this.stateValue.set(unconfirmed ? 'edit_unknown' : 'unavailable');
      }
    } catch {
      if (this.active(request)) this.stateValue.set('edit_unknown');
    }
  }

  /** Present unsaved words beside the latest version after another device saved first. */
  private showEditConflict(): void {
    if (!this.detail() || (this.state() !== 'ready' && this.state() !== 'approved')) return;
    this.hasUnsavedConflict = true;
    this.stateValue.set('edit_conflict');
    setTimeout(this.focusEdit);
  }

  /** Clear the draft only after matching the receipt to the original save. */
  private async confirmEdit(response: Response, request: AbortController): Promise<void> {
    const receipt = await readOnboardingReply(response, personaRevisionReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId) {
      this.stateValue.set('edit_unknown');
      return;
    }
    this.commandId = null;
    this.draftValue.set('');
    this.hasUnsavedConflict = false;
    await this.load(false);
  }

  /** Restart the reviewed survey generation and retain its command ID for status checks. */
  async restart(): Promise<void> {
    const progress = this.onboarding.progress();
    if (this.state() !== 'restart_review' || !progress) return;
    const commandId = crypto.randomUUID();
    this.commandId = commandId;
    this.stateValue.set('restarting');
    const request = this.request;
    try {
      const command: PersonaCommand = { operation: 'restart', commandId,
        generation: progress.survey.generation, expectedPosition: progress.survey.position };
      const response = await postOnboardingCommand(command, request.signal);
      if (response.status === 401 || response.status === 403) {
        this.clearAccess(response.status);
      } else if (!this.active(request)) {
        return;
      } else if (response.status === 409) {
        this.commandId = null;
        this.changedValue.set(true);
        await this.load(false);
      } else if (response.ok) {
        await this.confirmRestart(response, request);
      } else {
        const unconfirmed = await readOnboardingReply(response, unknownSurveyStatusSchema);
        if (!this.active(request))
          return;
        this.stateValue.set(unconfirmed ? 'restart_unknown' : 'unavailable');
      }
    } catch {
      if (this.active(request)) this.stateValue.set('restart_unknown');
    }
  }

  /** Discard the former review only after the server confirms this restart. */
  private async confirmRestart(response: Response, request: AbortController): Promise<void> {
    const receipt = await readOnboardingReply(response, surveyRestartReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId) {
      this.stateValue.set('restart_unknown');
      return;
    }
    this.commandId = null;
    this.detailValue.set(null);
    this.draftValue.set('');
    this.stateValue.set('restarted');
  }

  /** Bind approval to the displayed revision and the survey position it came from. */
  async approve(): Promise<void> {
    const progress = this.onboarding.progress();
    const detail = this.detail();
    if (this.state() !== 'ready' || !progress || !detail) return;
    const commandId = crypto.randomUUID();
    this.commandId = commandId;
    this.stateValue.set('saving');
    const request = this.request;
    try {
      const command: PersonaCommand = { operation: 'approve', commandId,
        generation: progress.survey.generation, expectedPosition: progress.survey.position,
        revision: detail.revision, revisionId: detail.revisionId };
      const response = await postOnboardingCommand(command, request.signal);
      if (response.status === 401 || response.status === 403) {
        this.clearAccess(response.status);
      } else if (!this.active(request)) {
        return;
      } else if (response.status === 409) {
        this.changedValue.set(true);
        await this.load();
      } else if (response.ok) {
        await this.confirm(response, request);
      } else {
        const unconfirmed = await readOnboardingReply(response, unknownSurveyStatusSchema);
        if (!this.active(request))
          return;
        this.stateValue.set(unconfirmed ? 'unknown' : 'unavailable');
      }
    } catch {
      if (this.active(request)) this.stateValue.set('unknown');
    }
  }

  /** Only show approval after matching the command and both revision identifiers. */
  private async confirm(response: Response, request: AbortController): Promise<void> {
    const receipt = await readOnboardingReply(response, personaApprovalReceiptSchema);
    if (!this.active(request))
      return;
    if (!receipt || receipt.commandId !== this.commandId ||
        receipt.revision !== this.detail()?.revision ||
        receipt.revisionId !== this.detail()?.revisionId) {
      this.stateValue.set('unknown');
      return;
    }
    this.commandId = null;
    this.changedValue.set(false);
    this.approvalTimeValue.set(receipt.time);
    this.approvedRevisionValue.set(receipt.revision);
    this.stateValue.set('approved');
  }

  /** Check the original command without repeating creation, editing, restart or approval. */
  async checkStatus(): Promise<void> {
    const commandId = this.commandId;
    const kind = this.pendingKind();
    if (!commandId || !kind) return;
    this.stateValue.set(pendingStates[kind].busy);
    const request = this.request;
    try {
      const response = await this.read(`/api/personal/changes/${commandId}`, request);
      if (response.status === 401 || response.status === 403) {
        this.clearAccess(response.status);
      } else if (!this.active(request)) {
        return;
      } else {
        if (kind === 'edit') await this.confirmEdit(response, request);
        else if (kind === 'restart') await this.confirmRestart(response, request);
        else await this.handleStatusResponse(response, kind === 'generation', request);
      }
    } catch {
      if (this.active(request)) this.stateValue.set(pendingStates[kind].unknown);
    }
  }

  /** Identify which pending action determines the expected receipt. */
  private pendingKind(): PendingKind | null {
    const state = this.state();
    if (state === 'generation_unknown') return 'generation';
    if (state === 'edit_unknown') return 'edit';
    if (state === 'restart_unknown') return 'restart';
    if (state === 'unknown') return 'approve';
    return null;
  }

  /** Check the appropriate receipt for generation or approval without sending it again. */
  private async handleStatusResponse(response: Response, generation: boolean,
    request: AbortController): Promise<void> {
    if (!response.ok) {
      this.stateValue.set(generation ? 'generation_unknown' : 'unknown');
      return;
    }
    if (generation) {
      await this.confirmGeneration(response, request);
      if (this.state() === 'generating') this.stateValue.set('generation_unknown');
      return;
    }
    await this.confirm(response, request);
    if (this.state() === 'saving') this.stateValue.set('unknown');
  }
}
