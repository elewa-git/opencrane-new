/** @file Keep a group assistant draft available until creation and access are confirmed. */

import { bothProjectionsCurrent } from '../../projections';
import { signal, type Signal } from '@angular/core';
import {
  sharedAssistantReceiptSchema, sharedAssistantChangeSchema,
} from '@opencrane/protocol-agents-shared';
import type {
  SharedAssistantRow, SharedAssistantGrant, SharedAssistantCreateCommand,
} from '@opencrane/protocol-agents-shared/types';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { classifyStatus } from '../groups/requests/groups-api';
import { GroupReply } from '../groups/requests/groups.types';
import { readAdminChoices } from './shared-assistant-choices';
import {
  PendingStage, ChoiceState, type AdminChoices, type PendingCreate, type SharedAssistantView,
} from './shared-assistant-admin.types';

/** Review one assistant's model, payer and grants before creating it. */
export class SharedAssistantAdminStore
{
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

  /** Identify the group that will own this assistant. */
  readonly group = this.groupValue.asReadonly();
  /** Offer the checked groups available to the current administrator. */
  readonly groups = this.groupsValue.asReadonly();
  /** Show the shared assistants returned by the latest read. */
  readonly assistants = this.assistantsValue.asReadonly();
  /** Offer the models available for the new assistant. */
  readonly models = this.modelsValue.asReadonly();
  /** List the group permissions included in the draft. */
  readonly selectedGrants = this.selectedGrantsValue.asReadonly();
  /** Identify the group proposed to pay for usage. */
  readonly selectedPayer = this.selectedPayerValue.asReadonly();
  /** Keep the draft name separate from saved assistants. */
  readonly name = this.nameValue.asReadonly();
  /** Wait for the initial group and assistant choices. */
  readonly loading = this.loadingValue.asReadonly();
  /** Preserve the draft while choices are refreshed. */
  readonly refreshing = this.refreshingValue.asReadonly();
  /** Offer another read after a temporary failure. */
  readonly failed = this.failedValue.asReadonly();
  /** Clear protected choices when a read loses permission. */
  readonly accessChanged = this.accessChangedValue.asReadonly();
  /** Show the choices that would be submitted. */
  readonly reviewOpen = this.reviewOpenValue.asReadonly();
  /** Explain what happened to the creation request. */
  readonly notice = this.noticeValue.asReadonly();
  /** Describe why the administrator cannot select from the current list. */
  readonly loadMessage = this.loadMessageValue.asReadonly();
  /** Tell the administrator what needs correcting in the draft. */
  readonly error = this.errorValue.asReadonly();
  /** Retain the original request until its outcome is confirmed. */
  readonly pending = this.pendingValue.asReadonly();
  /** Offer the grants available from the owning group. */
  readonly grantChoices = this.grantChoicesValue.asReadonly();

  /** Keep the current owner group and focus controls tied to this visit. */
  constructor(groupId: Signal<string>, view: SharedAssistantView)
  {
    this.groupId = groupId;
    this.view = view;
  }

  /** Cancel requests when the person leaves assistant administration. */
  close(): void
  {
    this.request.abort();
  }

  /** Refresh group choices and available assistants without discarding a recoverable draft. */
  async load(): Promise<void>
  {
    const hasLoadedGroup = this.group() !== undefined;
    this.loadingValue.set(!hasLoadedGroup);
    this.refreshingValue.set(hasLoadedGroup);
    this.failedValue.set(false);
    this.loadMessageValue.set('');
    const previousGroup = this.group();
    const currentPayer = this.selectedPayer();
    const userChangedPayer = previousGroup !== undefined &&
      currentPayer !== previousGroup.payingGroupId;
    const result = await readAdminChoices(this.groupId(), this.request.signal);
    if (result.kind === ChoiceState.Aborted)
      return;
    if (result.kind === ChoiceState.Access)
    {
      this.clearForAccess();
      return;
    }
    if (result.kind === ChoiceState.Unavailable)
    {
      this.showLoadFailure(hasLoadedGroup);
      return;
    }
    const currentGroup = result.value.group;
    if (!currentGroup)
    {
      this.showMissingGroup();
      return;
    }
    this.showAdminChoices(result.value, currentGroup, previousGroup, userChangedPayer,
      hasLoadedGroup);
  }

  /** Read the latest choices without repeating a create request. */
  async refresh(): Promise<void>
  {
    await this.load();
  }

  /** Keep an existing form visible when refreshing its choices fails. */
  private showLoadFailure(hasLoadedGroup: boolean): void
  {
    this.failedValue.set(!hasLoadedGroup);
    this.loadingValue.set(false);
    this.refreshingValue.set(false);
    this.loadMessageValue.set('Could not load the group assistant choices.');
  }

  /** Explain when the group can no longer be used to create an assistant. */
  private showMissingGroup(): void
  {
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
  ): void
  {
    this.groupValue.set(currentGroup);
    this.groupsValue.set(choices.groups);
    this.assistantsValue.set(choices.assistants);
    this.modelsValue.set(choices.models);
    const groupChanged = previousGroup?.groupId !== currentGroup.groupId;
    const storedPayerChanged = previousGroup?.payingGroupId !== currentGroup.payingGroupId;
    if (groupChanged || (storedPayerChanged && !userChangedPayer))
    {
      this.selectedPayerValue.set(currentGroup.payingGroupId);
    }
    this.loadingValue.set(false);
    this.refreshingValue.set(false);
    if (hasLoadedGroup)
      this.loadMessageValue.set('Updated.');
    this.syncGrantChoices(currentGroup, choices.models, previousGroup !== undefined);
  }

  /** Keep the assistant name ready for review. */
  setName(value: string): void
  {
    this.nameValue.set(value);
    this.errorValue.set('');
  }

  /** Remember which group the administrator chose to pay for the work. */
  setPayer(value: string): void
  {
    this.selectedPayerValue.set(value);
  }

  /** Keep each selected model or tool permission only once. */
  toggleGrant(checked: boolean, grant: SharedAssistantGrant): void
  {
    const current = this.selectedGrants();
    if (checked)
    {
      const alreadySelected = current.some(hasGrant.bind(null, grant));
      if (alreadySelected)
        return;
      this.selectedGrantsValue.set([...current, grant]);
      return;
    }
    this.selectedGrantsValue.set(current.filter(isDifferentGrant.bind(null, grant)));
  }

  /** Review the name, payer and permissions before creating the assistant. */
  openReview(): void
  {
    if (this.isBlocked())
      return;
    this.reviewOpenValue.set(true);
  }

  /** Return to the existing draft without creating an assistant. */
  cancelReview(): void
  {
    if (this.pending()?.stage === PendingStage.Sending)
      return;
    this.reviewOpenValue.set(false);
  }

  /** Keep a stable command and assistant ID through an uncertain create result. */
  async create(): Promise<void>
  {
    if (this.isBlocked() || this.pending())
      return;
    const currentGroup = this.group();
    const name = this.name().trim();
    const payer = this.selectedPayer();
    const grants = this.selectedGrants();
    if (!currentGroup || name.length < 1 || name.length > 200 || !payer || grants.length < 1)
    {
      this.errorValue.set('Enter a name, choose a paying group and select at least one grant.');
      return;
    }
    const pendingCreate: PendingCreate = {
      commandId: crypto.randomUUID(), assistantId: `team-${crypto.randomUUID()}`,
      groupId: currentGroup.groupId, payingGroupId: payer, name, grants,
      stage: PendingStage.Sending,
    };
    this.pendingValue.set(pendingCreate);
    this.errorValue.set('');
    this.noticeValue.set('');
    await this.sendPendingCreate(pendingCreate);
  }

  /** Resend only the original request with its existing identifiers. */
  async resendPending(): Promise<void>
  {
    const pendingCreate = this.pending();
    if (!pendingCreate || pendingCreate.stage !== PendingStage.Uncertain)
      return;
    const retry: PendingCreate = { ...pendingCreate, stage: PendingStage.Sending };
    this.pendingValue.set(retry);
    await this.sendPendingCreate(retry);
  }

  /** Submit the reviewed assistant and retain its reference until the result is known. */
  private async sendPendingCreate(pendingCreate: PendingCreate): Promise<void>
  {
    try
    {
      const command = createCommand(pendingCreate);
      const body = JSON.stringify(command);
      const response = await fetch('/api/assistants', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body, signal: this.request.signal,
      });
      if (this.request.signal.aborted)
        return;
      const failureKind = classifyStatus(response.status, 'POST');
      const resourceRefusal = failureKind === GroupReply.Refused;
      if (failureKind === GroupReply.AccessChanged)
      {
        this.clearForAccess();
        return;
      }
      if (!response.ok)
      {
        this.handleCreateFailure(response.status, resourceRefusal);
        return;
      }
      const receipt = sharedAssistantReceiptSchema.parse(await response.json());
      if (receipt.assistantId !== pendingCreate.assistantId)
      {
        this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Uncertain });
        this.reviewOpenValue.set(false);
        this.noticeValue.set('We could not confirm which assistant was recorded. Check its status.');
        return;
      }
      const recorded: PendingCreate = { ...pendingCreate, stage: PendingStage.Recorded };
      this.pendingValue.set(recorded);
      this.noticeValue.set(`“${pendingCreate.name}” was recorded. The computer is set up separately. ` +
        `Reference: ${pendingCreate.commandId}.`);
      this.reviewOpenValue.set(false);
      await this.checkStatus();
    }
    catch
    {
      if (!this.request.signal.aborted)
      {
        this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Uncertain });
        this.reviewOpenValue.set(false);
        this.noticeValue.set('We could not tell whether this was recorded. ' +
          'Check its status before sending again.');
      }
    }
    globalThis.requestAnimationFrame(this.view.focusPendingStatus);
  }

  /** Read the original command and distinguish a saved change from an updated list. */
  async checkStatus(): Promise<void>
  {
    const pendingCreate = this.pending();
    if (!pendingCreate || pendingCreate.stage === PendingStage.Sending ||
      pendingCreate.stage === PendingStage.Checking)
      return;
    const resultAfterCheck = pendingCreate.stage;
    this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Checking });
    try
    {
      const url = `/api/assistants/${encodeURIComponent(pendingCreate.assistantId)}` +
        `/changes/${encodeURIComponent(pendingCreate.commandId)}`;
      const response = await fetch(url, { headers: { accept: 'application/json' },
        signal: this.request.signal });
      if (this.request.signal.aborted)
        return;
      if (response.status === 401 || response.status === 403)
      {
        this.clearForAccess();
        return;
      }
      if (!response.ok)
      {
        if (response.status === 404)
        {
          // A missing record can still arrive late, so keep its ids for the safe retry.
          if (resultAfterCheck === PendingStage.Recorded)
          {
            this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Recorded });
            this.noticeValue.set('The assistant was recorded, but its status could not be read yet.');
          }
          else
          {
            this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Uncertain });
            this.noticeValue.set('No record was found yet. It may still arrive.');
          }
        }
        else
        {
          this.pendingValue.set({ ...pendingCreate, stage: resultAfterCheck });
          this.noticeValue.set(this.statusReadFailureMessage(resultAfterCheck));
        }
        return;
      }
      const change = sharedAssistantChangeSchema.parse(await response.json());
      if (change.assistantId !== pendingCreate.assistantId)
      {
        this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Uncertain });
        this.noticeValue.set('We could not confirm this assistant. Check its status again.');
        return;
      }
      if (!bothProjectionsCurrent(change.projection))
      {
        this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Applying });
        this.noticeValue.set('The assistant is still being applied. Check its status again shortly.');
        return;
      }
      this.noticeValue.set('The assistant is recorded and its group access link is current. ' +
        'Selected model and tool grants are added by a later step this page cannot see yet.');
      this.pendingValue.set(undefined);
      this.clearConfirmedCreate();
      await this.load();
    }
    catch
    {
      if (!this.request.signal.aborted)
      {
        this.pendingValue.set({ ...pendingCreate, stage: resultAfterCheck });
        this.noticeValue.set(this.statusReadFailureMessage(resultAfterCheck));
      }
    }
  }

  /** Prevent conflicting edits while a request needs attention. */
  isBlocked(): boolean
  {
    return this.loading() || this.failed() || this.accessChanged() || this.pending() !== undefined;
  }

  /** Show only assistants owned by the group on this page. */
  rowForGroup(row: SharedAssistantRow): boolean
  {
    return row.ownerId === this.groupId();
  }
  /** Distinguish an empty group from a list containing assistants for other groups. */
  hasAssistants(): boolean
  {
    return this.assistants().some(this.rowForGroup.bind(this));
  }

  /** Show the name of the group that pays when the list includes it. */
  payerName(payerId: string | undefined): string
  {
    if (!payerId)
      return 'Not recorded';
    const payer = this.groups().find(findGroup.bind(null, payerId));
    return payer?.name ?? payerId;
  }

  /** Match a permission by both resource kind and ID. */
  isGrantSelected(grant: SharedAssistantGrant): boolean
  {
    return this.selectedGrants().some(hasGrant.bind(null, grant));
  }

  /** Keep selected permissions only while the group can still grant them. */
  private syncGrantChoices(group: GroupRow, modelIds: string[], keepSelections: boolean): void
  {
    const choices = mapGroupGrants(group.access.grants, modelIds);
    const currentSelections = this.selectedGrants();
    this.grantChoicesValue.set(choices);
    if (!keepSelections)
    {
      this.selectedGrantsValue.set([]);
      return;
    }
    const availableSelections = currentSelections.filter(isGrantAvailable.bind(null, choices));
    this.selectedGrantsValue.set(availableSelections);
  }

  /** Separate a refused resource choice from loss of access to group details. */
  private handleCreateFailure(status: number, resourceRefusal: boolean): void
  {
    if (status === 400 || status === 409)
    {
      // These replies refuse the command before recording it, so the person can edit it.
      this.pendingValue.set(undefined);
      this.reviewOpenValue.set(false);
      this.setCreateRefusal(status);
      globalThis.requestAnimationFrame(this.view.focusNameField);
      return;
    }
    if (resourceRefusal)
    {
      this.pendingValue.set(undefined);
      this.reviewOpenValue.set(false);
      this.errorValue.set('The server refused this assistant. Check that the group, model and ' +
        'tool servers still exist, then refresh.');
      globalThis.requestAnimationFrame(this.view.focusNameField);
      return;
    }
    // Keep the command ids when the server cannot say whether it recorded the request.
    const pendingCreate = this.pending();
    if (pendingCreate)
      this.pendingValue.set({ ...pendingCreate, stage: PendingStage.Uncertain });
    this.reviewOpenValue.set(false);
    this.noticeValue.set('We could not tell whether this was recorded. ' +
      'Check its status before sending again.');
  }

  /** Explain a refused create while keeping the draft available for correction. */
  private setCreateRefusal(status: number): void
  {
    if (status === 400)
    {
      this.errorValue.set('The server refused these details. Check the name and grants.');
      return;
    }
    this.errorValue.set('The assistant details changed. Refresh and review before trying again.');
  }

  /** Drop protected group details, grant choices and the pending request on access loss. */
  private clearForAccess(): void
  {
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
  private statusReadFailureMessage(stage: PendingStage): string
  {
    if (stage === PendingStage.Recorded)
    {
      return 'The assistant was recorded, but its status could not be read yet.';
    }
    return 'We could not tell whether this was recorded. Check its status before sending again.';
  }

  /** Clear the saved draft before the next assistant can be created. */
  private clearConfirmedCreate(): void
  {
    this.nameValue.set('');
    this.view.clearNameField();
    this.selectedGrantsValue.set([]);
  }
}

/** Send only the reviewed assistant fields and the original command ID. */
function createCommand(pending: PendingCreate): SharedAssistantCreateCommand
{
  return { commandId: pending.commandId, assistantId: pending.assistantId,
    groupId: pending.groupId, payingGroupId: pending.payingGroupId, name: pending.name,
    grants: pending.grants };
}

/** Offer each active model and each group tool grant for use at most once. */
function mapGroupGrants(grants: GroupRow['access']['grants'], modelIds: string[]): SharedAssistantGrant[]
{
  const choices: SharedAssistantGrant[] = [];
  for (const resourceId of modelIds)
  {
    choices.push({ resourceType: 'model', resourceId });
  }
  for (const grant of grants)
  {
    if (grant.relation !== 'use')
      continue;
    if (grant.resourceType === 'mcp_server')
    {
      choices.push({ resourceType: 'mcp_server', resourceId: grant.resourceId });
    }
  }
  const uniqueChoices: SharedAssistantGrant[] = [];
  for (const grant of choices)
  {
    const alreadyIncluded = uniqueChoices.some(hasGrant.bind(null, grant));
    if (alreadyIncluded)
      continue;
    uniqueChoices.push(grant);
  }
  return uniqueChoices;
}

/** Exclude the chosen permission without removing other resource types. */
function isDifferentGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean
{
  return grant.resourceType !== candidate.resourceType || grant.resourceId !== candidate.resourceId;
}

/** Check the kind and ID together when matching a permission. */
function hasGrant(grant: SharedAssistantGrant, candidate: SharedAssistantGrant): boolean
{
  return grant.resourceType === candidate.resourceType && grant.resourceId === candidate.resourceId;
}

/** Find the group named by the saved payer ID. */
function findGroup(groupId: string, group: GroupRow): boolean
{
  return group.groupId === groupId;
}

/** Keep a selected permission only while it remains an available choice. */
function isGrantAvailable(choices: SharedAssistantGrant[], selected: SharedAssistantGrant): boolean
{
  return choices.some(hasGrant.bind(null, selected));
}
