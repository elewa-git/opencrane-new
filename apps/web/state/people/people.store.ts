/** @file Keep the selected directory tab and an unfinished group creation across searches. */

import { computed, signal } from '@angular/core';
import type { GroupRow } from '@opencrane/protocol';
import { fetchGroups, followChange, sendCreateGroup } from './groups/requests/groups-api';
import { isDuplicateName, newGroupId, checkTimeLabel } from './group-wording';

type LoadState = 'loading' | 'ready' | 'failed' | 'retrying' | 'access';
/** Choose the directory view for members, groups or invitations. */
export type Tab = 'members' | 'groups' | 'invitations';
type PendingCreate = { commandId: string; groupId: string; name: string; receiptSeen: boolean };

/** Filter groups and follow one creation request for the directory visit. */
export class PeopleStore {
  private readonly clearInvitation: () => void;
  private readonly rowsValue = signal<GroupRow[]>([]);
  private readonly stateValue = signal<LoadState>('loading');
  private readonly selectedTabValue = signal<Tab>('members');
  private readonly queryValue = signal('');
  private readonly loadedAtValue = signal<string | undefined>(undefined);
  private readonly drawerOpenValue = signal(false);
  private readonly draftNameValue = signal('');
  private readonly sendingValue = signal(false);
  private readonly operationValue = signal('Loading groups…');
  private readonly operationKindValue = signal<'checking' | 'applying' | 'confirmed' | 'unknown'
    | 'failed' | 'access_changed' | 'not_configured' | 'refused' | 'removed'>('checking');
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
  constructor(search: string, clearInvitation: () => void) {
    this.clearInvitation = clearInvitation;
    if (search === '?tab=groups') this.selectedTabValue.set('groups');
  }

  /** Update invitation controls when the directory supplies fresh permissions. */
  setInviteAllowed(allowed: boolean): void {
    this.inviteAllowedValue.set(allowed);
  }

  /** Load groups immediately when a link opens the Groups tab. */
  start(): void {
    if (this.selectedTab() === 'groups') void this.load();
  }
  /** Stop outstanding requests when leaving the directory. */
  close(): void {
    this.request.abort();
  }

  /** Open the requested tab and read groups on their first visit. */
  select(tab: Tab): void {
    this.selectedTabValue.set(tab);
    if (tab === 'groups' && !this.loadedAt() && this.state() !== 'access') void this.load();
  }
  /** Start a fresh name draft while retaining any unconfirmed group request. */
  openDrawer(): void {
    if (!this.hasUnresolvedCreate()) this.pendingCreate = undefined;
    this.drawerOpenValue.set(true);
    this.draftNameValue.set('');
    this.draftErrorValue.set('');
  }
  /** Dismiss the new group form without changing the pending request. */
  closeDrawer(): void { this.drawerOpenValue.set(false); }
  /** Clear the previous name error as soon as the draft changes. */
  nameChanged(name: string): void {
    this.draftNameValue.set(name);
    this.draftErrorValue.set('');
  }
  /** Check the proposed name against groups already visible to this account. */
  private duplicateName(): boolean { return isDuplicateName(this.draftName(), this.rows()); }
  /** Reject an empty or overlong group name after trimming spaces. */
  invalidName(): boolean {
    const name = this.draftName().trim();
    return name.length < 1 || name.length > 200;
  }
  /** Allow creation only with a ready list, a valid name and no unresolved submission. */
  createDisabled(): boolean {
    const unresolvedCreate = this.hasUnresolvedCreate();
    return this.state() !== 'ready' || this.invalidName() || this.duplicate() || this.sending() ||
      unresolvedCreate;
  }
  /** Keep a command available while its result is uncertain or still applying. */
  hasUnresolvedCreate(): boolean {
    return this.pendingCreate !== undefined &&
      (this.operationKind() === 'unknown' || this.operationKind() === 'applying');
  }
  /** Explain whether the server has recorded the change or a status check is needed. */
  statusDetail(): string {
    if (this.operationKind() === 'applying') {
      return 'The change was recorded. Its records are not current yet.';
    }
    if (this.retryAfterNotFound()) return '';
    return 'Check its status before sending the same request again.';
  }
  /** Assign identifiers once so the same creation can be checked or retried. */
  async create(): Promise<void> {
    if (this.createDisabled()) return;
    const name = this.draftName().trim();
    if (!this.pendingCreate) {
      // Keep these ids in memory so a status check or safe retry refers to this command.
      this.pendingCreate = { commandId: crypto.randomUUID(), groupId: newGroupId(name), name,
        receiptSeen: false };
    }
    const pendingCreate = this.pendingCreate;
    if (!pendingCreate) return;
    await this.sendPendingCreate(pendingCreate);
  }

  /** Send the original group details and follow the receipt after acceptance. */
  private async sendPendingCreate(pendingCreate: PendingCreate): Promise<void> {
    this.retryAfterNotFoundValue.set(false);
    this.sendingValue.set(true);
    const command = {
      commandId: pendingCreate.commandId,
      groupId: pendingCreate.groupId,
      name: pendingCreate.name,
    };
    const result = await sendCreateGroup(command, this.request.signal);
    if (this.request.signal.aborted) return;
    this.sendingValue.set(false);
    if (result.kind === 'ok') {
      pendingCreate.receiptSeen = true;
      this.drawerOpenValue.set(false);
      this.changeReferenceValue.set(pendingCreate.commandId);
      this.operationValue.set(`Creating “${pendingCreate.name}”…`);
      this.operationKindValue.set('applying');
      await this.completeCreate(pendingCreate);
      return;
    }
    await this.handleCreateFailure(result);
  }

  /** Refresh the group list without overwriting an outstanding change notice. */
  async load(): Promise<void> {
    const hadRows = this.loadedAt() !== undefined;
    if (this.readInFlight) return;
    this.readInFlight = true;
    this.stateValue.set(hadRows ? 'retrying' : 'loading');
    const result = await fetchGroups(this.request.signal);
    this.readInFlight = false;
    if (this.request.signal.aborted) return;
    if (result.kind === 'ok') {
      this.rowsValue.set(result.value);
      this.loadedAtValue.set(new Date().toISOString());
      this.stateValue.set('ready');
      if (this.operationKind() === 'checking' || this.operationKind() === 'failed') {
        this.operationValue.set('Groups loaded');
        this.operationKindValue.set('checking');
      }
      return;
    }
    if (result.kind === 'access_changed') {
      this.clearForAccessChange(result.status);
      return;
    }
    this.stateValue.set('failed');
    if (this.operationKind() === 'checking' || this.operationKind() === 'failed') {
      this.operationValue.set('Groups are unavailable right now');
      this.operationKindValue.set('failed');
    }
  }

  /** Filter the loaded groups without another request. */
  setQuery(query: string): void {
    this.queryValue.set(query);
  }

  /** Read the result of the pending creation without sending another command. */
  async checkStatus(): Promise<void> {
    const pendingCreate = this.pendingCreate;
    if (!pendingCreate) return;
    await this.completeCreate(pendingCreate);
  }
  /** Repeat the original creation only when another submission is not running. */
  async resend(): Promise<void> {
    const pendingCreate = this.pendingCreate;
    if (!pendingCreate || this.sending()) return;
    await this.sendPendingCreate(pendingCreate);
  }

  /** Match group names locally without regard to letter case. */
  private filteredRows(): GroupRow[] {
    const query = this.query().trim().toLocaleLowerCase('en-GB');
    if (!query) return this.rows();
    const visibleRows: GroupRow[] = [];
    for (const row of this.rows()) {
      if (row.name.toLocaleLowerCase('en-GB').includes(query)) visibleRows.push(row);
    }
    return visibleRows;
  }
  /** Highlight the new group only after the saved change and access records agree. */
  private async completeCreate(pendingCreate: PendingCreate): Promise<void> {
    const checked = await followChange(pendingCreate.groupId, pendingCreate.commandId,
      this.request.signal);
    if (this.request.signal.aborted) return;
    if (checked.kind === 'access_changed') {
      this.clearForAccessChange(checked.status);
      return;
    }
    if (checked.kind !== 'current') {
      this.changeReferenceValue.set(pendingCreate.commandId);
      if (checked.kind === 'not_found') {
        this.retryAfterNotFoundValue.set(true);
        this.operationKindValue.set('unknown');
        this.operationValue.set('No record of this change yet. It may still arrive.');
        return;
      }
      if (pendingCreate.receiptSeen) {
        this.operationKindValue.set('applying');
        this.operationValue.set(`Still applying “${pendingCreate.name}”`);
        return;
      }
      this.operationKindValue.set('unknown');
      this.operationValue.set(`Couldn't confirm “${pendingCreate.name}” was created`);
      return;
    }
    // Describe when both reads were current, not when the group was created.
    this.checkTimeValue.set(checkTimeLabel(checked.checkedAt));
    this.operationValue.set(`Group “${pendingCreate.name}” created`);
    this.operationKindValue.set('confirmed');
    this.highlightedGroupIdValue.set(pendingCreate.groupId);
    this.pendingCreate = undefined;
    await this.load();
  }
  /** Keep uncertain commands for a status check and explain definite failures. */
  private async handleCreateFailure(result: Exclude<Awaited<ReturnType<typeof sendCreateGroup>>,
    { kind: 'ok' }>): Promise<void> {
    const kind = result.kind;
    if (kind === 'invalid') {
      this.pendingCreate = undefined;
      this.retryAfterNotFoundValue.set(false);
      this.draftErrorValue.set('The server refused this name. Use 1 to 200 characters.');
      this.showResendFailure('The server refused this name. Nothing was created.');
      return;
    }
    if (kind === 'conflict') {
      this.pendingCreate = undefined;
      this.retryAfterNotFoundValue.set(false);
      this.draftErrorValue.set('This group changed or already exists. Nothing was created. ' +
        'Cancel, refresh the list and try again.');
      this.showResendFailure('This group changed or already exists. Nothing was created.');
      return;
    }
    if (kind === 'access_changed') {
      this.clearForAccessChange(result.status);
      return;
    }
    if (kind === 'refused') {
      this.pendingCreate = undefined;
      this.retryAfterNotFoundValue.set(false);
      await this.load();
      if (!this.request.signal.aborted && this.state() !== 'access') {
        this.draftErrorValue.set('The server refused this change. Nothing was created.');
        this.showResendFailure('The server refused this change. Nothing was created.');
      }
      return;
    }
    this.drawerOpenValue.set(false);
    this.changeReferenceValue.set(this.pendingCreate?.commandId);
    const groupName = this.pendingCreate?.name ?? this.draftName().trim();
    this.operationValue.set(`Couldn't confirm “${groupName}” was created`);
    this.retryAfterNotFoundValue.set(false);
    this.operationKindValue.set('unknown');
  }
  /** Retire the change reference when the server has refused the request. */
  private showResendFailure(message: string): void {
    this.operationValue.set(message);
    this.operationKindValue.set('refused');
    this.changeReferenceValue.set(undefined);
  }
  /** Stop later replies from restoring private rows or drafts after access is lost. */
  clearForAccessChange(status?: number): void {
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
    this.stateValue.set('access');
    this.operationKindValue.set('access_changed');
    this.operationValue.set('Your access changed');
    this.accessDetailValue.set(status === 401
      ? 'People and group details were cleared. Your session ended. Sign in again to continue.'
      : 'People and group details were cleared. Managing them needs the Owner or Admin role.');
  }
}
