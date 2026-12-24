/** @file Keep the selected directory tab and an unfinished group creation across searches. */

import { computed, signal } from '@angular/core';
import { maximumGroupNameLength } from '@opencrane/protocol-people-groups';
import type { GroupRow } from '@opencrane/protocol-people-groups/types';
import { fetchGroups, followChange, sendCreateGroup } from './groups/requests/groups-api';
import { checkTimeLabel } from '../presentation';
import { isDuplicateName, groupSearchKey, newGroupId } from './group-wording';
import { GroupReply, type GroupFailure } from './groups/requests/groups.types';
import { LoadState } from '../connection/reads/read-state.types';
import {
  accessChangedMessage, groupsUnavailable, loadingGroups, noGroupRecord, PeopleNotice,
  Tab, type DirectoryNotice, type PendingCreate,
} from './people.types';

const groupsLoaded = 'Groups loaded';
const expiredSession = 'People and group details were cleared. Your session ended. '
  + 'Sign in again to continue.';
const permissionLost = 'People and group details were cleared. Managing them needs the Owner '
  + 'or Admin role.';

/** Filter groups and follow one creation request for the directory visit. */
export class PeopleStore
{
  private readonly clearInvitation: () => void;
  private readonly rowsValue = signal<GroupRow[]>([]);
  private readonly stateValue = signal<LoadState>(LoadState.Loading);
  private readonly selectedTabValue = signal<Tab>(Tab.Members);
  private readonly queryValue = signal('');
  private readonly loadedAtValue = signal<string | undefined>(undefined);
  private readonly drawerOpenValue = signal(false);
  private readonly draftNameValue = signal('');
  private readonly sendingValue = signal(false);
  private readonly operationValue = signal(loadingGroups);
  private readonly operationKindValue = signal<DirectoryNotice>(PeopleNotice.Checking);
  private readonly changeReferenceValue = signal<string | undefined>(undefined);
  private readonly highlightedGroupIdValue = signal<string | undefined>(undefined);
  private readonly checkTimeValue = signal<string | undefined>(undefined);
  private readonly draftErrorValue = signal('');
  private readonly inviteAllowedValue = signal(false);
  private readonly accessDetailValue = signal('');
  private readonly retryAfterNotFoundValue = signal(false);

  /** Hold the groups returned by the last permitted read. */
  readonly rows = this.rowsValue.asReadonly();
  /** Choose which groups or recovery options the directory can display. */
  readonly state = this.stateValue.asReadonly();
  /** Show the directory view selected by the visitor. */
  readonly selectedTab = this.selectedTabValue.asReadonly();
  /** Keep the current filter for group names. */
  readonly query = this.queryValue.asReadonly();
  /** Show when the service last returned the groups. */
  readonly loadedAt = this.loadedAtValue.asReadonly();
  /** Show the form for a new group. */
  readonly drawerOpen = this.drawerOpenValue.asReadonly();
  /** Keep the proposed group name separate from saved rows. */
  readonly draftName = this.draftNameValue.asReadonly();
  /** Limit the drawer to one submission at a time. */
  readonly sending = this.sendingValue.asReadonly();
  /** Use the command limit for the field, the local check and any error message. */
  readonly nameLimit = maximumGroupNameLength;
  /** Check the same trimmed name in the form and in the command. */
  readonly proposedName = computed(this.trimmedName.bind(this));
  /** Explain the current group request to the visitor. */
  readonly operation = this.operationValue.asReadonly();
  /** Choose the status or recovery action for that request. */
  readonly operationKind = this.operationKindValue.asReadonly();
  /** Preserve the reference needed to check a pending group. */
  readonly changeReference = this.changeReferenceValue.asReadonly();
  /** Draw attention to the newly confirmed group in the list. */
  readonly highlightedGroupId = this.highlightedGroupIdValue.asReadonly();
  /** Show when the latest change was checked. */
  readonly checkTime = this.checkTimeValue.asReadonly();
  /** Explain what needs correcting before submission. */
  readonly draftError = this.draftErrorValue.asReadonly();
  /** Use the invitation permission from the current member search. */
  readonly inviteAllowed = this.inviteAllowedValue.asReadonly();
  /** Explain why directory access ended. */
  readonly accessDetail = this.accessDetailValue.asReadonly();
  /** Permit another attempt only after the expected result is missing. */
  readonly retryAfterNotFound = this.retryAfterNotFoundValue.asReadonly();
  /** List the groups that match the current filter. */
  readonly visibleRows = computed(this.filteredRows.bind(this));
  /** Warn when a proposed name already appears in the directory. */
  readonly duplicate = computed(this.duplicateName.bind(this));

  private readonly request = new AbortController();
  private readInFlight = false;
  private pendingCreate: PendingCreate | undefined;

  /** Start on the linked tab and clear any visible invitation if directory access ends. */
  constructor(search: string, clearInvitation: () => void)
  {
    this.clearInvitation = clearInvitation;
    if (search === '?tab=' + Tab.Groups)
      this.selectedTabValue.set(Tab.Groups);
  }

  /** Update invitation controls when the directory supplies fresh permissions. */
  setInviteAllowed(allowed: boolean): void
  {
    this.inviteAllowedValue.set(allowed);
  }

  /** Load groups immediately when a link opens the Groups tab. */
  start(): void
  {
    if (this.selectedTab() === Tab.Groups)
      void this.load();
  }

  /** Stop outstanding requests when leaving the directory. */
  close(): void
  {
    this.request.abort();
  }

  /** Open the requested tab and read groups on their first visit. */
  select(tab: Tab): void
  {
    this.selectedTabValue.set(tab);
    if (tab === Tab.Groups && !this.loadedAt() && this.state() !== LoadState.Access)
      void this.load();
  }

  /** Start a fresh name draft while retaining any unconfirmed group request. */
  openDrawer(): void
  {
    if (!this.hasUnresolvedCreate())
      this.pendingCreate = undefined;
    this.drawerOpenValue.set(true);
    this.draftNameValue.set('');
    this.draftErrorValue.set('');
  }

  /** Dismiss the new group form without changing the pending request. */
  closeDrawer(): void
  {
    this.drawerOpenValue.set(false);
  }

  /** Clear the previous name error as soon as the draft changes. */
  nameChanged(name: string): void
  {
    this.draftNameValue.set(name);
    this.draftErrorValue.set('');
  }

  /** Check the proposed name against groups already visible to this account. */
  private duplicateName(): boolean
  {
    return isDuplicateName(this.draftName(), this.rows());
  }

  /** Preserve the typed spaces in the field while validating the trimmed proposal. */
  private trimmedName(): string
  {
    const draft = this.draftName();
    return draft.trim();
  }

  /** Reject an empty or overlong group name after trimming spaces. */
  invalidName(): boolean
  {
    const name = this.proposedName();
    return !name.length || name.length > this.nameLimit;
  }

  /** Allow creation only with a ready list, a valid name and no unresolved submission. */
  createDisabled(): boolean
  {
    const unresolvedCreate = this.hasUnresolvedCreate();
    return this.state() !== LoadState.Ready || this.invalidName() || this.duplicate()
      || this.sending() || unresolvedCreate;
  }

  /** Keep a command available while its result is uncertain or still applying. */
  hasUnresolvedCreate(): boolean
  {
    return this.pendingCreate !== undefined &&
      (this.operationKind() === PeopleNotice.Unconfirmed
        || this.operationKind() === PeopleNotice.Applying);
  }

  /** Explain whether the server has recorded the change or a status check is needed. */
  statusDetail(): string
  {
    if (this.operationKind() === PeopleNotice.Applying) {
      return 'The change was recorded. Its records are not current yet.';
    }
    if (this.retryAfterNotFound())
      return '';
    return 'Check its status before sending the same request again.';
  }

  /** Assign identifiers once so the same creation can be checked or retried. */
  async create(): Promise<void>
  {
    if (this.createDisabled())
      return;
    const name = this.proposedName();
    if (!this.pendingCreate) {
      // Keep these ids in memory so a status check or safe retry refers to this command.
      this.pendingCreate = { commandId: crypto.randomUUID(), groupId: newGroupId(name), name,
        receiptSeen: false };
    }
    const pendingCreate = this.pendingCreate;
    if (!pendingCreate)
      return;
    await this.sendPendingCreate(pendingCreate);
  }

  /** Send the original group details and follow the receipt after acceptance. */
  private async sendPendingCreate(pendingCreate: PendingCreate): Promise<void>
  {
    this.retryAfterNotFoundValue.set(false);
    this.sendingValue.set(true);
    const command = {
      commandId: pendingCreate.commandId,
      groupId: pendingCreate.groupId,
      name: pendingCreate.name,
    };
    const result = await sendCreateGroup(command, this.request.signal);
    if (this.request.signal.aborted)
      return;
    this.sendingValue.set(false);
    if (result.kind === GroupReply.Ok) {
      pendingCreate.receiptSeen = true;
      this.drawerOpenValue.set(false);
      this.changeReferenceValue.set(pendingCreate.commandId);
      this.operationValue.set(`Creating “${pendingCreate.name}”…`);
      this.operationKindValue.set(PeopleNotice.Applying);
      await this.completeCreate(pendingCreate);
      return;
    }
    await this.handleCreateFailure(result);
  }

  /** Refresh the group list without overwriting an outstanding change notice. */
  async load(): Promise<void>
  {
    const hadRows = this.loadedAt() !== undefined;
    if (this.readInFlight)
      return;
    this.readInFlight = true;
    this.stateValue.set(hadRows ? LoadState.Retrying : LoadState.Loading);
    const result = await fetchGroups(this.request.signal);
    this.readInFlight = false;
    if (this.request.signal.aborted)
      return;
    if (result.kind === GroupReply.Ok) {
      this.rowsValue.set(result.value);
      this.loadedAtValue.set(new Date().toISOString());
      this.stateValue.set(LoadState.Ready);
      if (this.operationKind() === PeopleNotice.Checking || this.operationKind() === PeopleNotice.Failed) {
        this.operationValue.set(groupsLoaded);
        this.operationKindValue.set(PeopleNotice.Checking);
      }
      return;
    }
    if (result.kind === GroupReply.AccessChanged) {
      this.clearForAccessChange(result.status);
      return;
    }
    this.stateValue.set(LoadState.Failed);
    if (this.operationKind() === PeopleNotice.Checking || this.operationKind() === PeopleNotice.Failed) {
      this.operationValue.set(groupsUnavailable);
      this.operationKindValue.set(PeopleNotice.Failed);
    }
  }

  /** Filter the loaded groups without another request. */
  setQuery(query: string): void
  {
    this.queryValue.set(query);
  }

  /** Read the result of the pending creation without sending another command. */
  async checkStatus(): Promise<void>
  {
    const pendingCreate = this.pendingCreate;
    if (!pendingCreate)
      return;
    await this.completeCreate(pendingCreate);
  }

  /** Repeat the original creation only when another submission is not running. */
  async resend(): Promise<void>
  {
    const pendingCreate = this.pendingCreate;
    if (!pendingCreate || this.sending())
      return;
    await this.sendPendingCreate(pendingCreate);
  }

  /** Match group names locally without regard to letter case. */
  private filteredRows(): GroupRow[]
  {
    const query = groupSearchKey(this.query());
    if (!query)
      return this.rows();
    const visibleRows: GroupRow[] = [];
    for (const row of this.rows()) {
      const name = row.name.toLocaleLowerCase('en-GB');
      if (name.includes(query))
        visibleRows.push(row);
    }
    return visibleRows;
  }

  /** Highlight the new group only after the saved change and access records agree. */
  private async completeCreate(pendingCreate: PendingCreate): Promise<void>
  {
    const checked = await followChange(pendingCreate.groupId, pendingCreate.commandId,
      this.request.signal);
    if (this.request.signal.aborted)
      return;
    if (checked.kind === GroupReply.AccessChanged) {
      this.clearForAccessChange(checked.status);
      return;
    }
    if (checked.kind !== GroupReply.Current) {
      this.changeReferenceValue.set(pendingCreate.commandId);
      if (checked.kind === GroupReply.NotFound) {
        this.retryAfterNotFoundValue.set(true);
        this.operationKindValue.set(PeopleNotice.Unconfirmed);
        this.operationValue.set(noGroupRecord);
        return;
      }
      if (pendingCreate.receiptSeen) {
        this.operationKindValue.set(PeopleNotice.Applying);
        this.operationValue.set(`Still applying “${pendingCreate.name}”`);
        return;
      }
      this.operationKindValue.set(PeopleNotice.Unconfirmed);
      this.operationValue.set(`Couldn't confirm “${pendingCreate.name}” was created`);
      return;
    }
    // Describe when both reads were current, not when the group was created.
    this.checkTimeValue.set(checkTimeLabel(checked.checkedAt));
    this.operationValue.set(`Group “${pendingCreate.name}” created`);
    this.operationKindValue.set(PeopleNotice.Confirmed);
    this.highlightedGroupIdValue.set(pendingCreate.groupId);
    this.pendingCreate = undefined;
    await this.load();
  }

  /** Keep uncertain commands for a status check and explain definite failures. */
  private async handleCreateFailure(result: GroupFailure): Promise<void>
  {
    const kind = result.kind;
    if (kind === GroupReply.Invalid) {
      this.pendingCreate = undefined;
      this.retryAfterNotFoundValue.set(false);
      const message = `The server refused this name. Use 1 to ${this.nameLimit} characters.`;
      this.draftErrorValue.set(message);
      this.showResendFailure('The server refused this name. Nothing was created.');
      return;
    }
    if (kind === GroupReply.Conflict) {
      this.pendingCreate = undefined;
      this.retryAfterNotFoundValue.set(false);
      this.draftErrorValue.set('This group changed or already exists. Nothing was created. ' +
        'Cancel, refresh the list and try again.');
      this.showResendFailure('This group changed or already exists. Nothing was created.');
      return;
    }
    if (kind === GroupReply.AccessChanged) {
      this.clearForAccessChange(result.status);
      return;
    }
    if (kind === GroupReply.Refused) {
      this.pendingCreate = undefined;
      this.retryAfterNotFoundValue.set(false);
      await this.load();
      if (!this.request.signal.aborted && this.state() !== LoadState.Access) {
        this.draftErrorValue.set('The server refused this change. Nothing was created.');
        this.showResendFailure('The server refused this change. Nothing was created.');
      }
      return;
    }
    this.drawerOpenValue.set(false);
    this.changeReferenceValue.set(this.pendingCreate?.commandId);
    const groupName = this.pendingCreate?.name ?? this.proposedName();
    this.operationValue.set(`Couldn't confirm “${groupName}” was created`);
    this.retryAfterNotFoundValue.set(false);
    this.operationKindValue.set(PeopleNotice.Unconfirmed);
  }

  /** Retire the change reference when the server has refused the request. */
  private showResendFailure(message: string): void
  {
    this.operationValue.set(message);
    this.operationKindValue.set(PeopleNotice.Refused);
    this.changeReferenceValue.set(undefined);
  }

  /** Stop later replies from restoring private rows or drafts after access is lost. */
  clearForAccessChange(status?: number): void
  {
    // Clear protected names and references before a late response can redraw them.
    this.clearInvitation();
    this.request.abort();
    this.rowsValue.set([]);
    this.inviteAllowedValue.set(false);
    this.queryValue.set('');
    this.loadedAtValue.set(undefined);
    this.highlightedGroupIdValue.set(undefined);
    this.draftNameValue.set('');
    this.drawerOpenValue.set(false);
    this.pendingCreate = undefined;
    this.retryAfterNotFoundValue.set(false);
    this.changeReferenceValue.set(undefined);
    this.stateValue.set(LoadState.Access);
    this.operationKindValue.set(PeopleNotice.AccessChanged);
    this.operationValue.set(accessChangedMessage);
    this.accessDetailValue.set(status === 401 ? expiredSession : permissionLost);
  }
}
