import { bothProjectionsCurrent } from '../projections';
import { signal, type Signal } from '@angular/core';
import {
  sharedAssistantListSchema, sharedAssistantModelsSchema,
  sharedAssistantReceiptSchema, sharedAssistantChangeSchema,
  type SharedAssistantRow, type SharedAssistantGrant, type SharedAssistantCreateCommand,
  type GroupRow,
} from '@opencrane/protocol';
import { classifyStatus, fetchGroup, fetchGroups } from './groups-api';

type PendingStage = 'sending' | 'recorded' | 'checking' | 'applying' | 'unknown';
type PendingCreate = { commandId: string; assistantId: string; groupId: string;
  payingGroupId: string; name: string; grants: SharedAssistantGrant[]; stage: PendingStage };
type AdminChoices = { group: GroupRow | undefined; groups: GroupRow[];
  assistants: SharedAssistantRow[]; models: string[] };
type AdminChoicesResult = { kind: 'ok'; value: AdminChoices }
  | { kind: 'access' } | { kind: 'unavailable' } | { kind: 'aborted' };

export type SharedAssistantView = {
  clearNameField: () => void;
  focusPendingStatus: () => void;
  focusHeading: () => void;
  focusNameField: () => void;
};

export class SharedAssistantAdminStore {
  private readonly groupId: Signal<string>;
  private readonly view: SharedAssistantView;
  private readonly request = new AbortController();
  private readonly groupValue = signal<GroupRow | undefined>(undefined);
  private readonly groupsValue = signal<GroupRow[]>([]);
  private readonly assistantsValue = signal<SharedAssistantRow[]>([]);
  private readonly modelsValue = signal<string[]>([]);
  private readonly selectedGrantsValue = signal<SharedAssistantGrant[]>([]);
  private readonly selectedPayerValue = signal('');
  private readonly nameValue = signal('');
  private readonly loadingValue = signal(true);
  private readonly refreshingValue = signal(false);
  private readonly failedValue = signal(false);
  private readonly accessChangedValue = signal(false);
  private readonly reviewOpenValue = signal(false);
  private readonly noticeValue = signal('');
  private readonly loadMessageValue = signal('');
  private readonly errorValue = signal('');
  private readonly pendingValue = signal<PendingCreate | undefined>(undefined);
  private readonly grantChoicesValue = signal<SharedAssistantGrant[]>([]);

  readonly group = this.groupValue.asReadonly();
  readonly groups = this.groupsValue.asReadonly();
  readonly assistants = this.assistantsValue.asReadonly();
  readonly models = this.modelsValue.asReadonly();
  readonly selectedGrants = this.selectedGrantsValue.asReadonly();
  readonly selectedPayer = this.selectedPayerValue.asReadonly();
  readonly name = this.nameValue.asReadonly();
  readonly loading = this.loadingValue.asReadonly();
  readonly refreshing = this.refreshingValue.asReadonly();
  readonly failed = this.failedValue.asReadonly();
  readonly accessChanged = this.accessChangedValue.asReadonly();
  readonly reviewOpen = this.reviewOpenValue.asReadonly();
  readonly notice = this.noticeValue.asReadonly();
  readonly loadMessage = this.loadMessageValue.asReadonly();
  readonly error = this.errorValue.asReadonly();
  readonly pending = this.pendingValue.asReadonly();
  readonly grantChoices = this.grantChoicesValue.asReadonly();

  /** Keep the current owner group and focus controls tied to this visit. */
  constructor(groupId: Signal<string>, view: SharedAssistantView) {
    this.groupId = groupId;
    this.view = view;
  }

  /** Cancel requests when the person leaves assistant administration. */
  close(): void {
    this.request.abort();
  }

  /** Refresh group choices and available assistants without discarding a recoverable draft. */
  async load(): Promise<void> {
    const hasLoadedGroup = this.group() !== undefined;
    this.loadingValue.set(!hasLoadedGroup);
    this.refreshingValue.set(hasLoadedGroup);
    this.failedValue.set(false);
    this.loadMessageValue.set('');
    const previousGroup = this.group();
    const currentPayer = this.selectedPayer();
    const userChangedPayer = previousGroup !== undefined &&
      currentPayer !== previousGroup.payingGroupId;
    const result = await this.readAdminChoices();
    if (result.kind === 'aborted') return;
    if (result.kind === 'access') {
      this.clearForAccess();
      return;
    }
    if (result.kind === 'unavailable') {
      this.showLoadFailure(hasLoadedGroup);
      return;
    }
    const currentGroup = result.value.group;
    if (!currentGroup) {
      this.showMissingGroup();
      return;
    }
    this.showAdminChoices(result.value, currentGroup, previousGroup, userChangedPayer,
      hasLoadedGroup);
  }

  /** Read the latest choices without repeating a create request. */
  async refresh(): Promise<void> { await this.load(); }

  /** Combine the owner group, payer choices, current assistants and active models. */
  private async readAdminChoices(): Promise<AdminChoicesResult> {
    try {
      const replies = await Promise.all([
        fetchGroup(this.groupId(), this.request.signal),
        fetchGroups(this.request.signal),
        fetchJson(this.request.signal, '/api/assistants'),
        fetchJson(this.request.signal, '/api/org/models'),
      ]);
      if (this.request.signal.aborted) return { kind: 'aborted' };
      const groupReply = replies[0];
      const groupsReply = replies[1];
      const assistantReply = replies[2];
      const modelReply = replies[3];
      if (groupReply.kind === 'access_changed' || groupsReply.kind === 'access_changed' ||
        isAccessReply(assistantReply) || isAccessReply(modelReply)) {
        return { kind: 'access' };
      }
      if (groupReply.kind !== 'ok' || groupsReply.kind !== 'ok' ||
        isFailedReply(assistantReply) || isFailedReply(modelReply)) {
        return { kind: 'unavailable' };
      }
      const assistantList = sharedAssistantListSchema.parse(assistantReply);
      const modelList = sharedAssistantModelsSchema.parse(modelReply);
      const activeModels = modelList.models.filter(modelIsActive);
      const activeModelIds = activeModels.map(modelId);
      return { kind: 'ok', value: { group: groupReply.value, groups: groupsReply.value,
        assistants: assistantList.rows, models: activeModelIds } };
    } catch {
      if (this.request.signal.aborted) return { kind: 'aborted' };
      return { kind: 'unavailable' };
    }
  }

  /** Keep an existing form visible when refreshing its choices fails. */
  private showLoadFailure(hasLoadedGroup: boolean): void {
    this.failedValue.set(!hasLoadedGroup);
    this.loadingValue.set(false);
    this.refreshingValue.set(false);
    this.loadMessageValue.set('Could not load the group assistant choices.');
  }

  /** Explain when the group can no longer be used to create an assistant. */
  private showMissingGroup(): void {
    this.groupValue.set(undefined);
    this.failedValue.set(true);
    this.loadingValue.set(false);
    this.refreshingValue.set(false);
    this.loadMessageValue.set('This group is no longer available.');
  }

  /** Apply current choices and retain selections that remain available. */
  private showAdminChoices(
    choices: AdminChoices,
    currentGroup: GroupRow,
    previousGroup: GroupRow | undefined,
    userChangedPayer: boolean,
    hasLoadedGroup: boolean,
  ): void {
    this.groupValue.set(currentGroup);
    this.groupsValue.set(choices.groups);
    this.assistantsValue.set(choices.assistants);
    this.modelsValue.set(choices.models);
    const groupChanged = previousGroup?.groupId !== currentGroup.groupId;
    const storedPayerChanged = previousGroup?.payingGroupId !== currentGroup.payingGroupId;
    if (groupChanged || (storedPayerChanged && !userChangedPayer)) {
      this.selectedPayerValue.set(currentGroup.payingGroupId);
    }
    this.loadingValue.set(false);
    this.refreshingValue.set(false);
    if (hasLoadedGroup) this.loadMessageValue.set('Updated.');
    this.syncGrantChoices(currentGroup, choices.models, previousGroup !== undefined);
  }

  /** Keep the assistant name ready for review. */
  setName(value: string): void {
    this.nameValue.set(value);
    this.errorValue.set('');
  }

  /** Remember which group the administrator chose to pay for the work. */
  setPayer(value: string): void {
    this.selectedPayerValue.set(value);
  }

  /** Keep each selected model or tool permission only once. */
  toggleGrant(checked: boolean, grant: SharedAssistantGrant): void {
    const current = this.selectedGrants();
    if (checked) {
      const alreadySelected = current.some(hasGrant.bind(null, grant));
      if (alreadySelected) return;
      this.selectedGrantsValue.set([...current, grant]);
      return;
    }
    this.selectedGrantsValue.set(current.filter(isDifferentGrant.bind(null, grant)));
  }

  /** Review the name, payer and permissions before creating the assistant. */
  openReview(): void {
    if (this.isBlocked()) return;
    this.reviewOpenValue.set(true);
  }

  /** Return to the existing draft without creating an assistant. */
  cancelReview(): void {
    if (this.pending()?.stage === 'sending') return;
    this.reviewOpenValue.set(false);
  }

  /** Keep a stable command and assistant ID through an uncertain create result. */
  async create(): Promise<void> {
    if (this.isBlocked() || this.pending()) return;
    const currentGroup = this.group();
    const name = this.name().trim();
    const payer = this.selectedPayer();
    const grants = this.selectedGrants();
    if (!currentGroup || name.length < 1 || name.length > 200 || !payer || grants.length < 1) {
      this.errorValue.set('Enter a name, choose a paying group and select at least one grant.');
      return;
    }
    const pendingCreate: PendingCreate = {
      commandId: crypto.randomUUID(), assistantId: `team-${crypto.randomUUID()}`,
      groupId: currentGroup.groupId, payingGroupId: payer, name, grants,
      stage: 'sending',
    };
    this.pendingValue.set(pendingCreate);
    this.errorValue.set('');
    this.noticeValue.set('');
    await this.sendPendingCreate(pendingCreate);
  }

  /** Resend only the original request with its existing identifiers. */
  async resendPending(): Promise<void> {
    const pendingCreate = this.pending();
    if (!pendingCreate || pendingCreate.stage !== 'unknown') return;
    const retry = { ...pendingCreate, stage: 'sending' as const };
    this.pendingValue.set(retry);
    await this.sendPendingCreate(retry);
  }

  /** Submit the reviewed assistant and retain its reference until the result is known. */
  private async sendPendingCreate(pendingCreate: PendingCreate): Promise<void> {
    try {
      const command = createCommand(pendingCreate);
      const body = JSON.stringify(command);
      const response = await fetch('/api/assistants', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body, signal: this.request.signal,
      });
      if (this.request.signal.aborted) return;
      const failureKind = classifyStatus(response.status, 'POST');
      const resourceRefusal = failureKind === 'refused';
      if (failureKind === 'access_changed') {
        this.clearForAccess();
        return;
      }
      if (!response.ok) {
        this.handleCreateFailure(response.status, resourceRefusal);
        return;
      }
      const receipt = sharedAssistantReceiptSchema.parse(await response.json());
      if (receipt.assistantId !== pendingCreate.assistantId) {
        this.pendingValue.set({ ...pendingCreate, stage: 'unknown' });
        this.reviewOpenValue.set(false);
        this.noticeValue.set('We could not confirm which assistant was recorded. Check its status.');
        return;
      }
      const recorded = { ...pendingCreate, stage: 'recorded' as const };
      this.pendingValue.set(recorded);
      this.noticeValue.set(`“${pendingCreate.name}” was recorded. The computer is set up separately. ` +
        `Reference: ${pendingCreate.commandId}.`);
      this.reviewOpenValue.set(false);
      await this.checkStatus();
    } catch {
      if (!this.request.signal.aborted) {
        this.pendingValue.set({ ...pendingCreate, stage: 'unknown' });
        this.reviewOpenValue.set(false);
        this.noticeValue.set('We could not tell whether this was recorded. ' +
          'Check its status before sending again.');
      }
    }
    globalThis.requestAnimationFrame(this.view.focusPendingStatus);
  }

  /** Read the original command and distinguish a saved change from an updated list. */
  async checkStatus(): Promise<void> {
    const pendingCreate = this.pending();
    if (!pendingCreate || pendingCreate.stage === 'sending' ||
      pendingCreate.stage === 'checking') return;
    const resultAfterCheck = pendingCreate.stage;
    this.pendingValue.set({ ...pendingCreate, stage: 'checking' });
    try {
      const url = `/api/assistants/${encodeURIComponent(pendingCreate.assistantId)}` +
        `/changes/${encodeURIComponent(pendingCreate.commandId)}`;
      const response = await fetch(url, { headers: { accept: 'application/json' },
        signal: this.request.signal });
      if (this.request.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        this.clearForAccess();
        return;
      }
      if (!response.ok) {
        if (response.status === 404) {
          // A missing record can still arrive late, so keep its ids for the safe retry.
          if (resultAfterCheck === 'recorded') {
            this.pendingValue.set({ ...pendingCreate, stage: 'recorded' });
            this.noticeValue.set('The assistant was recorded, but its status could not be read yet.');
          } else {
            this.pendingValue.set({ ...pendingCreate, stage: 'unknown' });
            this.noticeValue.set('No record was found yet. It may still arrive.');
          }
        } else {
          this.pendingValue.set({ ...pendingCreate, stage: resultAfterCheck });
          this.noticeValue.set(this.statusReadFailureMessage(resultAfterCheck));
        }
        return;
      }
      const change = sharedAssistantChangeSchema.parse(await response.json());
      if (change.assistantId !== pendingCreate.assistantId) {
        this.pendingValue.set({ ...pendingCreate, stage: 'unknown' });
        this.noticeValue.set('We could not confirm this assistant. Check its status again.');
        return;
      }
      if (!bothProjectionsCurrent(change.projection)) {
        this.pendingValue.set({ ...pendingCreate, stage: 'applying' });
        this.noticeValue.set('The assistant is still being applied. Check its status again shortly.');
        return;
      }
      this.noticeValue.set('The assistant is recorded and its group access link is current. ' +
        'Selected model and tool grants are added by a later step this page cannot see yet.');
      this.pendingValue.set(undefined);
      this.clearConfirmedCreate();
      await this.load();
    } catch {
      if (!this.request.signal.aborted) {
        this.pendingValue.set({ ...pendingCreate, stage: resultAfterCheck });
        this.noticeValue.set(this.statusReadFailureMessage(resultAfterCheck));
      }
    }
  }

  /** Prevent conflicting edits while a request needs attention. */
  isBlocked(): boolean {
    return this.loading() || this.failed() || this.accessChanged() || this.pending() !== undefined;
  }

  /** Show only assistants owned by the group on this page. */
  rowForGroup(row: SharedAssistantRow): boolean { return row.ownerId === this.groupId(); }
  /** Distinguish an empty group from a list containing assistants for other groups. */
  hasAssistants(): boolean { return this.assistants().some(this.rowForGroup.bind(this)); }

  /** Show the name of the group that pays when the list includes it. */
  payerName(payerId: string | undefined): string {
    if (!payerId) return 'Not recorded';
    const payer = this.groups().find(findGroup.bind(null, payerId));
    return payer?.name ?? payerId;
  }

  /** Match a permission by both resource kind and ID. */
  isGrantSelected(grant: SharedAssistantGrant): boolean {
    return this.selectedGrants().some(hasGrant.bind(null, grant));
  }

  /** Keep selected permissions only while the group can still grant them. */
  private syncGrantChoices(group: GroupRow, modelIds: string[], keepSelections: boolean): void {
    const choices = mapGroupGrants(group.access.grants, modelIds);
    const currentSelections = this.selectedGrants();
    this.grantChoicesValue.set(choices);
    if (!keepSelections) {
      this.selectedGrantsValue.set([]);
      return;
    }
    const availableSelections = currentSelections.filter(isGrantAvailable.bind(null, choices));
    this.selectedGrantsValue.set(availableSelections);
  }

  /** Separate a refused resource choice from loss of access to group details. */
  private handleCreateFailure(status: number, resourceRefusal: boolean): void {
    if (status === 400 || status === 409) {
      // These replies refuse the command before recording it, so the person can edit it.
      this.pendingValue.set(undefined);
      this.reviewOpenValue.set(false);
      this.setCreateRefusal(status);
      globalThis.requestAnimationFrame(this.view.focusNameField);
      return;
    }
    if (resourceRefusal) {
      this.pendingValue.set(undefined);
      this.reviewOpenValue.set(false);
      this.errorValue.set('The server refused this assistant. Check that the group, model and ' +
        'tool servers still exist, then refresh.');
      globalThis.requestAnimationFrame(this.view.focusNameField);
      return;
    }
    // Keep the command ids when the server cannot say whether it recorded the request.
    const pendingCreate = this.pending();
    if (pendingCreate) this.pendingValue.set({ ...pendingCreate, stage: 'unknown' });
    this.reviewOpenValue.set(false);
    this.noticeValue.set('We could not tell whether this was recorded. ' +
      'Check its status before sending again.');
  }

  /** Explain a refused create while keeping the draft available for correction. */
  private setCreateRefusal(status: number): void {
    if (status === 400) {
      this.errorValue.set('The server refused these details. Check the name and grants.');
      return;
    }
    this.errorValue.set('The assistant details changed. Refresh and review before trying again.');
  }

  /** Drop protected group details, grant choices and the pending request on access loss. */
  private clearForAccess(): void {
    this.request.abort();
    this.groupValue.set(undefined);
    this.groupsValue.set([]);
    this.assistantsValue.set([]);
    this.modelsValue.set([]);
    this.grantChoicesValue.set([]);
    this.selectedGrantsValue.set([]);
    this.pendingValue.set(undefined);
    this.reviewOpenValue.set(false);
    this.accessChangedValue.set(true);
    this.loadingValue.set(false);
    this.noticeValue.set('Your access changed. Protected group details were cleared.');
    globalThis.requestAnimationFrame(this.view.focusHeading);
  }

  /** Distinguish an uncertain command from a saved change still reaching the list. */
  private statusReadFailureMessage(stage: PendingStage): string {
    if (stage === 'recorded') {
      return 'The assistant was recorded, but its status could not be read yet.';
    }
    return 'We could not tell whether this was recorded. Check its status before sending again.';
  }

  /** Clear the saved draft before the next assistant can be created. */
  private clearConfirmedCreate(): void {
    this.nameValue.set('');
    this.view.clearNameField();
    this.selectedGrantsValue.set([]);
  }
}

/** Keep a failed request’s HTTP status distinct from a returned list. */
async function fetchJson(signal: AbortSignal, url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { accept: 'application/json' }, signal });
  if (!response.ok) return { httpStatus: response.status };
  return response.json();
}

/** Send only the reviewed assistant fields and the original command ID. */
function createCommand(pending: PendingCreate): SharedAssistantCreateCommand {
  return { commandId: pending.commandId, assistantId: pending.assistantId,
    groupId: pending.groupId, payingGroupId: pending.payingGroupId, name: pending.name,
    grants: pending.grants };
}

/** Identify lost access before using any returned group details. */
function isAccessReply(reply: unknown): boolean {
  return typeof reply === 'object' && reply !== null &&
    (Reflect.get<
      { httpStatus?: unknown }, 'httpStatus'
    >(reply, 'httpStatus') === 401 || Reflect.get<
      { httpStatus?: unknown }, 'httpStatus'
    >(reply, 'httpStatus') === 403);
}

/** Recognise a failed request before using its result as a list. */
function isFailedReply(reply: unknown): boolean {
  return typeof reply === 'object' && reply !== null && 'httpStatus' in reply;
}

/** Exclude retired models from the permission choices. */
function modelIsActive(model: { id: string; retired?: boolean | undefined }): boolean {
  return !model.retired;
}
/** Keep the identifier used to match a model with its group permission. */
function modelId(model: { id: string }): string { return model.id; }

/** Offer each active model and each group tool grant for use at most once. */
function mapGroupGrants(grants: GroupRow['access']['grants'], modelIds: string[]): SharedAssistantGrant[] {
  const choices: SharedAssistantGrant[] = [];
  for (const resourceId of modelIds) {
    choices.push({ resourceType: 'model', resourceId });
  }
  for (const grant of grants) {
    if (grant.relation !== 'use') continue;
    if (grant.resourceType === 'mcp_server') {
      choices.push({ resourceType: 'mcp_server', resourceId: grant.resourceId });
    }
  }
  const uniqueChoices: SharedAssistantGrant[] = [];
  for (const grant of choices) {
    const alreadyIncluded = uniqueChoices.some(hasGrant.bind(null, grant));
    if (alreadyIncluded) continue;
    uniqueChoices.push(grant);
  }
  return uniqueChoices;
}

/** Exclude the chosen permission without removing other resource types. */
function isDifferentGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean {
  return grant.resourceType !== candidate.resourceType || grant.resourceId !== candidate.resourceId;
}

/** Check the kind and ID together when matching a permission. */
function hasGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean {
  return grant.resourceType === candidate.resourceType && grant.resourceId === candidate.resourceId;
}

/** Find the group named by the saved payer ID. */
function findGroup(groupId: string, group: GroupRow): boolean { return group.groupId === groupId; }

/** Keep a selected permission only while it remains an available choice. */
function isGrantAvailable(choices: SharedAssistantGrant[], selected: SharedAssistantGrant): boolean {
  return choices.some(hasGrant.bind(null, selected));
}
