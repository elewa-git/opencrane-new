/** @file Check a tool policy and its audience before allowing a publication review. */

import { computed, signal, type Signal } from '@angular/core';
import {
  readSavedToolPolicy, toolPolicySchema, toolPolicyReplySchema, type ToolPolicy, type ToolModeCommand,
} from '@opencrane/protocol';
import { PresentationState } from '../../../src/app/core/presentation.types';
import { readStoredPublication } from '../publication/publication-reference';
import {
  initialToolPolicy, canReviewUnpublished, initialModeDisabled, hasName, modeWords, ToolMode,
  choicesDifferentFromSaved, showAudience,
  choicesForCurrentTools,
  choicesWithout,
} from './tool-policy-choices';
import {
  ToolPolicyState, type PolicyTool, type ToolChoice, type ToolPolicyFocus, type ToolPolicyMode,
} from './tool-policy.types';

const noConfirmation = '';
const reviewAfterReload = 'Your earlier change may still appear. Check the modes before saving again.';

/** Keep the saved access choices and any pending review together for one tool server. */
export class ToolPolicyStore
{
  private abortController: AbortController | undefined;
  private requestVersion = 0;
  private readonly serverId: Signal<string>;
  private readonly focus: ToolPolicyFocus;
  private readonly audienceReadyValue = signal(false);
  private readonly audiencePendingValue = signal(false);
  private readonly reviewSnapshotValue = signal<ToolPolicy | undefined>(undefined);
  private readonly policyValue = signal<ToolPolicy | undefined>(undefined);
  private readonly stateValue = signal<ToolPolicyState>(ToolPolicyState.Loading);
  private readonly messageValue = signal('Loading tools…');
  private readonly detailValue = signal('');
  private readonly statusKindValue = signal<PresentationState>(PresentationState.Checking);
  private readonly changeReferenceValue = signal('');
  private readonly showReloadValue = signal(false);
  private readonly choicesValue = signal(new Map<string, ToolChoice>());
  private readonly pendingCommandValue = signal<ToolModeCommand | undefined>(undefined);

  /** Wait for the saved grants before inviting the member to review them. */
  readonly audienceReady = this.audienceReadyValue.asReadonly();
  /** Keep a review from racing a change to who may use the tool. */
  readonly audiencePending = this.audiencePendingValue.asReadonly();
  /** Retain the audience and settings the administrator actually reviewed. */
  readonly reviewSnapshot = this.reviewSnapshotValue.asReadonly();
  /** Show the latest saved policy for the selected tool server. */
  readonly policy = this.policyValue.asReadonly();
  /** Keep an incomplete read distinct from a confirmed policy. */
  readonly state = this.stateValue.asReadonly();
  /** Tell the member what happened on the latest policy request. */
  readonly message = this.messageValue.asReadonly();
  /** Give the reason for the current notice when available. */
  readonly detail = this.detailValue.asReadonly();
  /** Choose the presentation for the latest policy result. */
  readonly statusKind = this.statusKindValue.asReadonly();
  /** Find the saved change after a delayed or uncertain reply. */
  readonly changeReference = this.changeReferenceValue.asReadonly();
  /** Offer a fresh read when the displayed policy may be out of date. */
  readonly showReload = this.showReloadValue.asReadonly();
  private readonly choices = this.choicesValue.asReadonly();
  /** Retain the original command until its outcome can be checked. */
  readonly pendingCommand = this.pendingCommandValue.asReadonly();
  /** Describe the current policy and audience for review. */
  readonly summary = computed(this.buildSummary.bind(this));

  /** Keep request cancellation and focus work local to this visit. */
  constructor(serverId: Signal<string>, focus: ToolPolicyFocus)
  {
    this.serverId = serverId;
    this.focus = focus;
  }

  /** Allow publication review only after the audience panel reports readiness. */
  setAudienceReady(ready: boolean): void
  {
    this.audienceReadyValue.set(ready);
  }

  /** Prevent mode edits while a permission change still needs checking. */
  setAudiencePending(pending: boolean): void
  {
    this.audiencePendingValue.set(pending);
  }

  /** Load the saved tool rules when the page opens. */
  start(): void
  {
    void this.loadPolicy(false, 'Loading tools…');
  }

  /** Cancel the current request and ignore replies after the page closes. */
  close(): void
  {
    // Ignore replies that arrive after this page has closed.
    this.requestVersion += 1;
    this.abortController?.abort();
  }

  /** Stage a permitted mode against the displayed tool revision. */
  choose(tool: PolicyTool, mode: ToolPolicyMode): void
  {
    if (!this.canEdit(tool) || this.modeDisabled(tool, mode))
      return;
    const nextChoices = new Map(this.choices());
    if (mode === tool.mode) {
      nextChoices.delete(tool.name);
      this.choicesValue.set(nextChoices);
      return;
    }
    nextChoices.set(tool.name, { mode, revision: tool.revision });
    this.choicesValue.set(nextChoices);
  }

  /** Prefer a draft only when it belongs to the current revision. */
  selected(tool: PolicyTool): ToolPolicyMode
  {
    const choices = this.choices();
    const choice = choices.get(tool.name);
    if (choice?.revision === tool.revision)
      return choice.mode;
    return tool.mode;
  }

  /** Wait for the policy and any pending audience changes before allowing edits. */
  canEdit(tool: PolicyTool): boolean
  {
    return this.state() === ToolPolicyState.Ready && !this.audiencePending()
      && (tool.reviewed || this.isInitial()) &&
      this.policy()?.connectionId !== null;
  }

  /** Show the initial review for tools that have yet to be published. */
  isInitial(): boolean
  {
    return initialToolPolicy(this.policy());
  }

  /** Check that an unpublished server is ready for a first review. */
  readonly canReviewUnpublished = canReviewUnpublished;

  /** Show access choices only for tools that support them. */
  readonly showAudience = showAudience;

  /** Leave Block available when a tool cannot yet run. */
  modeDisabled(tool: PolicyTool, mode: ToolPolicyMode): boolean
  {
    return mode !== ToolMode.block && initialModeDisabled(this.policy(), tool.name);
  }

  /** Keep a copy of the eligible policy for the publication review. */
  openReview(): void
  {
    const policy = this.policy();
    if (!policy || !canReviewUnpublished(policy) || this.state() !== ToolPolicyState.Ready
      || !this.audienceReady())
      return;
    const tools: PolicyTool[] = [];
    for (const tool of policy.tools) tools.push({ ...tool, mode: this.selected(tool) });
    this.reviewSnapshotValue.set({ ...policy, tools });
  }

  /** Require an editable rule and a meaningful change before saving. */
  saveDisabled(tool: PolicyTool): boolean
  {
    const policy = this.policy();
    if (!policy || !tool.reviewed || policy.connectionId === null)
      return true;
    return !this.canEdit(tool) || this.selected(tool) === tool.mode;
  }

  /** Offer a status check only for an uncertain save. */
  statusAction(): void
  {
    if (this.state() === ToolPolicyState.Unknown) {
      void this.checkStatus();
    }
  }

  /** Check the original command instead of sending the change again. */
  async checkStatus(): Promise<void>
  {
    const command = this.pendingCommand();
    if (!command || this.state() !== ToolPolicyState.Unknown)
      return;
    await this.readPendingCommand(command);
  }

  /** Reload the current choices so an administrator can review a conflict. */
  reviewCurrentModes(): void
  {
    void this.loadPolicy(true, 'Loading current tool modes…');
    this.focusStatusRegion();
  }

  /** Drop the unresolved choice before restoring the saved modes. */
  discardEdits(): void
  {
    this.pendingCommandValue.set(undefined);
    this.changeReferenceValue.set('');
    void this.loadPolicy(false, 'Reloading tools…');
    this.focusStatusRegion();
  }

  /** Refresh tool rules while accounting for a change that may still appear. */
  reloadTools(): void
  {
    const earlierChangeMayAppear = this.pendingCommand() !== undefined;
    this.changeReferenceValue.set('');
    const successMessage = earlierChangeMayAppear ? reviewAfterReload : noConfirmation;
    void this.loadPolicy(true, 'Reloading tools…', successMessage);
    this.focusStatusRegion();
  }

  /** Recognise an edit that still applies to this revision. */
  hasUnsavedChoice(tool: PolicyTool): boolean
  {
    const choices = this.choices();
    const choice = choices.get(tool.name);
    return choice?.revision === tool.revision && choice.mode !== tool.mode;
  }

  /** Prevent competing actions while reading or changing rules. */
  toolsBusy(): boolean
  {
    return this.state() === ToolPolicyState.Loading || this.state() === ToolPolicyState.Saving
      || this.state() === ToolPolicyState.Checking;
  }

  /** Use the same mode labels in the form and review. */
  readonly modeWords = modeWords;

  /** Submit one tool choice against the reviewed policy and keep uncertain results. */
  async save(tool: PolicyTool): Promise<void>
  {
    const policy = this.policy();
    if (!policy || this.saveDisabled(tool))
      return;
    const command = this.createCommand(tool, policy);
    this.pendingCommandValue.set(command);
    this.changeReferenceValue.set(command.commandId);
    this.stateValue.set(ToolPolicyState.Saving);
    this.showReloadValue.set(false);
    this.statusKindValue.set(PresentationState.Applying);
    this.messageValue.set(`Saving ${tool.name}…`);
    this.detailValue.set('');

    const version = this.beginRequest();
    try {
      const response = await fetch(this.toolsUrl(), this.postOptions(command));
      if (this.clearOnAccessLoss(response))
        return;
      if (!this.isCurrent(version))
        return;
      if (response.status === 409) {
        this.showConflict('The tools changed before your save',
          'Your save was based on an older copy of these tools. Nothing was saved and '
          + 'nothing has been overwritten. Review the current modes before saving again.');
        return;
      }
      if (response.status === 400) {
        this.choicesValue.set(choicesWithout(this.choices(), command.toolName));
        this.pendingCommandValue.set(undefined);
        this.changeReferenceValue.set('');
        this.stateValue.set(ToolPolicyState.Ready);
        this.showReloadValue.set(true);
        this.statusKindValue.set(PresentationState.Failed);
        this.messageValue.set('Failed — nothing changed');
        this.detailValue.set('The server refused this change as invalid. Nothing was saved.');
        this.focusStatusRegion();
        return;
      }
      if (!response.ok) {
        this.showUnknown(command);
        return;
      }
      const reply = await this.readSavedPolicy(response);
      if (!this.isCurrent(version))
        return;
      this.applySavedPolicy(reply, command);
      this.focusStatusRegion();
    } catch {
      if (this.isCurrent(version))
        this.showUnknown(command);
    } finally {
      this.finishRequest(version);
    }
  }

  /** Restore current rules without allowing stale replies to replace a newer read. */
  private async loadPolicy(
    preserveUnchangedChoices: boolean,
    loadingMessage: string,
    successMessage = noConfirmation,
  ): Promise<void>
  {
    if (this.state() === ToolPolicyState.Access)
      return;
    const previousPolicy = this.policy();
    const previousChoices = this.choices();
    this.stateValue.set(ToolPolicyState.Loading);
    this.showReloadValue.set(false);
    this.statusKindValue.set(PresentationState.Checking);
    this.messageValue.set(loadingMessage);
    this.detailValue.set('');

    const version = this.beginRequest();
    try {
      const response = await fetch(this.toolsUrl(), this.getOptions());
      if (this.clearOnAccessLoss(response))
        return;
      if (!this.isCurrent(version))
        return;
      if (!response.ok) {
        if (response.status === 400 && !this.pendingCommand()) {
          this.showNotReadyFailure();
          return;
        }
        this.showPolicyReadFailure();
        return;
      }
      const policy = toolPolicySchema.parse(await response.json());
      if (!this.isCurrent(version))
        return;
      this.policyValue.set(policy);
      this.restorePublication(policy);
      const keptChoices = preserveUnchangedChoices
        ? choicesForCurrentTools(previousPolicy, previousChoices, policy)
        : new Map<string, ToolChoice>();
      this.choicesValue.set(choicesDifferentFromSaved(keptChoices, policy));
      this.pendingCommandValue.set(undefined);
      if (!successMessage)
        this.changeReferenceValue.set('');
      this.stateValue.set(ToolPolicyState.Ready);
      this.statusKindValue.set(successMessage ? PresentationState.NeedsInput : PresentationState.Ready);
      this.messageValue.set(successMessage);
      this.detailValue.set('');
      this.focusStatusRegion(previousPolicy !== undefined);
    } catch {
      if (this.isCurrent(version))
        this.showPolicyReadFailure();
    } finally {
      this.finishRequest(version);
    }
  }

  /** Resume review if this server still has an unresolved publication. */
  private restorePublication(policy: ToolPolicy): void
  {
    if (readStoredPublication(this.serverId()))
      this.reviewSnapshotValue.set(policy);
  }

  /** Read the current policy to check for the original command’s effect. */
  private async readPendingCommand(command: ToolModeCommand): Promise<void>
  {
    this.stateValue.set(ToolPolicyState.Checking);
    this.showReloadValue.set(false);
    this.statusKindValue.set(PresentationState.Checking);
    this.messageValue.set(`Checking change ${command.commandId}…`);
    this.detailValue.set("Reads the saved policy. Doesn't send the change again.");
    this.focusStatusRegion();
    const version = this.beginRequest();
    try {
      const response = await fetch(this.toolsUrl(), this.getOptions());
      if (this.clearOnAccessLoss(response))
        return;
      if (!this.isCurrent(version))
        return;
      if (!response.ok) {
        this.showCheckFailure();
        return;
      }
      const policy = toolPolicySchema.parse(await response.json());
      if (!this.isCurrent(version))
        return;
      this.comparePendingCommand(policy, command);
    } catch {
      if (this.isCurrent(version))
        this.showCheckFailure();
    } finally {
      this.finishRequest(version);
    }
  }

  /** Match the saved revision and choice before confirming the result. */
  private comparePendingCommand(policy: ToolPolicy, command: ToolModeCommand): void
  {
    const savedTool = policy.tools.find(hasName(command.toolName));
    if (policy.sequence === command.expectedSequence) {
      this.policyValue.set(policy);
      this.choicesValue.set(choicesDifferentFromSaved(this.choices(), policy));
      this.stateValue.set(ToolPolicyState.Unknown);
      this.showReloadValue.set(true);
      this.statusKindValue.set(PresentationState.Unknown);
      this.messageValue.set('Still unknown');
      this.detailValue.set(`No change recorded yet at ${this.currentTime()}. Check again in a moment.`);
      this.focusStatusAction();
      return;
    }
    if (policy.sequence > command.expectedSequence
      && savedTool?.revision === command.toolRevision && savedTool.mode === command.mode) {
      this.policyValue.set(policy);
      const otherChoices = choicesWithout(this.choices(), command.toolName);
      this.choicesValue.set(choicesDifferentFromSaved(otherChoices, policy));
      this.pendingCommandValue.set(undefined);
      this.stateValue.set(ToolPolicyState.Ready);
      this.statusKindValue.set(PresentationState.Confirmed);
      this.messageValue.set('Saved policy matches your change');
      this.detailValue.set(`The saved policy shows ${command.toolName} as `
        + `${this.modeWords(command.mode)}. Checked at ${this.currentTime()}.`);
      this.focusStatusRegion();
      return;
    }
    if (policy.sequence > command.expectedSequence) {
      this.pendingCommandValue.set(undefined);
      this.policyValue.set(policy);
      this.choicesValue.set(choicesDifferentFromSaved(this.choices(), policy));
      this.changeReferenceValue.set(command.commandId);
      this.showConflict('The saved modes don’t match your change',
        'The tools changed after your save. We can’t tell whether your change applied first. '
        + 'Review the current modes.');
      return;
    }
    this.showCheckFailure();
  }

  /** Explain why the administrator needs to review the current rules. */
  private showConflict(message: string, detail: string): void
  {
    this.stateValue.set(ToolPolicyState.Conflict);
    this.statusKindValue.set(PresentationState.NeedsInput);
    this.messageValue.set(message);
    this.detailValue.set(detail);
    this.pendingCommandValue.set(undefined);
  }

  /** Keep the original command available for a later check. */
  private showUnknown(command: ToolModeCommand): void
  {
    this.pendingCommandValue.set(command);
    this.stateValue.set(ToolPolicyState.Unknown);
    this.showReloadValue.set(false);
    this.statusKindValue.set(PresentationState.Unknown);
    this.messageValue.set('Outcome unknown');
    this.detailValue.set('The reply was lost while saving. The change may or may not have applied. '
      + 'Check status before doing anything else.');
    this.changeReferenceValue.set(command.commandId);
  }

  /** Leave an uncertain change unresolved when the follow-up read fails. */
  private showCheckFailure(): void
  {
    this.stateValue.set(ToolPolicyState.Unknown);
    this.showReloadValue.set(true);
    this.statusKindValue.set(PresentationState.Unknown);
    this.messageValue.set("Couldn't check. The change is still unknown.");
    this.detailValue.set('Reload tools to read the current saved modes.');
    this.focusStatusRegion();
  }

  /** Offer a fresh read when the tools cannot be loaded. */
  private showReadFailure(): void
  {
    this.stateValue.set(ToolPolicyState.Failed);
    this.showReloadValue.set(true);
    this.statusKindValue.set(PresentationState.Failed);
    this.messageValue.set("Couldn't load tools.");
    this.detailValue.set('Reload tools to try the read again.');
  }

  /** Explain why the rules are unavailable until discovery finishes. */
  private showNotReadyFailure(): void
  {
    this.stateValue.set(ToolPolicyState.Failed);
    this.showReloadValue.set(true);
    this.statusKindValue.set(PresentationState.NeedsInput);
    this.messageValue.set('Not ready yet: discovery is still being recorded.');
    this.detailValue.set('Reload tools to check again.');
  }

  /** Keep a failed status check distinct from a first read failure. */
  private showPolicyReadFailure(): void
  {
    if (this.pendingCommand()) {
      this.showCheckFailure();
      return;
    }
    this.showReadFailure();
  }

  /** Remove the confirmed edit and retain other choices that still apply. */
  private applySavedPolicy(policy: ToolPolicy, command: ToolModeCommand): void
  {
    this.policyValue.set(policy);
    const otherChoices = choicesWithout(this.choices(), command.toolName);
    this.choicesValue.set(choicesDifferentFromSaved(otherChoices, policy));
    this.pendingCommandValue.set(undefined);
    this.changeReferenceValue.set(command.commandId);
    this.stateValue.set(ToolPolicyState.Ready);
    this.statusKindValue.set(PresentationState.Confirmed);
    this.messageValue.set(`Saved ${command.toolName}: ${this.modeWords(command.mode)}`);
    this.detailValue.set('');
  }

  /** Bind the requested mode to the current tool and connection. */
  private createCommand(tool: PolicyTool, policy: ToolPolicy): ToolModeCommand
  {
    return {
      commandId: crypto.randomUUID(),
      connectionId: policy.connectionId,
      toolName: tool.name,
      toolRevision: tool.revision,
      mode: this.selected(tool),
      expectedSequence: policy.sequence,
    };
  }

  /** Send the complete command with the active request’s cancellation signal. */
  private postOptions(command: ToolModeCommand): RequestInit
  {
    return {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
      signal: this.abortController?.signal ?? null,
    };
  }

  /** Let the current tool read end when the page closes. */
  private getOptions(): RequestInit
  {
    return { method: 'GET', signal: this.abortController?.signal ?? null };
  }

  /** Require a successful response and a valid saved policy before confirming. */
  private async readSavedPolicy(response: Response): Promise<ToolPolicy>
  {
    if (response.status !== 200)
      throw new Error('The save was not confirmed');
    const reply = toolPolicyReplySchema.parse(await response.json());
    return readSavedToolPolicy(reply);
  }

  /** Wait for the pressed button to disappear before moving focus. */
  private focusStatusRegion(moveFocus = true): void
  {
    if (!moveFocus)
      return;
    // Remove the pressed button before moving focus to the status message.
    globalThis.setTimeout(this.focus.status, 0);
  }

  /** Wait for the status action to be drawn before focusing it. */
  private focusStatusAction(): void
  {
    globalThis.setTimeout(this.focus.action, 0);
  }

  /** Explain how the selected rules affect tools and whether publication still blocks access. */
  private buildSummary(): string
  {
    const policy = this.policy();
    if (!policy)
      return '';
    let allowCount = 0;
    let askCount = 0;
    let blockCount = 0;
    for (const tool of policy.tools) {
      const mode = this.selected(tool);
      if (mode === ToolMode.allow)
        allowCount += 1;
      if (mode === ToolMode.ask)
        askCount += 1;
      if (mode === ToolMode.block)
        blockCount += 1;
    }
    const counts = `${allowCount} Allow automatically · ${askCount} Ask · ${blockCount} Block.`;
    if (!policy.published) {
      return `${counts} Nobody can use these tools yet: this server is not published. `
        + 'Publishing does not create grants.';
    }
    return `${counts} Saved modes apply only to people and assistants who have a current grant.`;
  }

  /** Date the latest status for the person reviewing the change. */
  private currentTime(): string
  {
    const now = new Date();
    const time = now.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
      hourCycle: 'h23',
    });
    return `${time} UTC`;
  }

  /** Use the selected server ID as one escaped path segment. */
  private toolsUrl(): string
  {
    return `/api/org/integrations/${encodeURIComponent(this.serverId())}/tools`;
  }

  /** Cancel any previous request before starting a new one. */
  private beginRequest(): number
  {
    this.abortController?.abort();
    this.abortController = new AbortController();
    this.requestVersion += 1;
    return this.requestVersion;
  }

  /** Release only the cancellation handle for the request that finished. */
  private finishRequest(version: number): void
  {
    if (this.requestVersion === version)
      this.abortController = undefined;
  }

  /** Ignore stale responses after a newer request or loss of access. */
  private isCurrent(version: number): boolean
  {
    // Ignore a reply if a newer request started or access was refused.
    return this.requestVersion === version && this.state() !== ToolPolicyState.Access;
  }

  /** Discard protected policy details and drafts on a refusal. */
  clearOnAccessLoss(response: Response): boolean
  {
    if (response.status !== 401 && response.status !== 403)
      return false;
    this.requestVersion += 1;
    this.abortController?.abort();
    this.abortController = undefined;
    this.reviewSnapshotValue.set(undefined);
    this.policyValue.set(undefined);
    this.choicesValue.set(new Map<string, ToolChoice>());
    this.pendingCommandValue.set(undefined);
    this.changeReferenceValue.set('');
    this.stateValue.set(ToolPolicyState.Access);
    this.showReloadValue.set(false);
    this.statusKindValue.set(PresentationState.AccessChanged);
    this.messageValue.set('Access changed. Ask an Owner or Admin.');
    this.detailValue.set('');
    globalThis.setTimeout(this.focus.access, 0);
    return true;
  }
}
