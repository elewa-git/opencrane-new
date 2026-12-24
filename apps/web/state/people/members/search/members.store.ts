/** @file Keep each visit to the Members tab independent of earlier searches. */

import { signal } from '@angular/core';
import { searchMembers } from './member-search-api';
import { GroupReply } from '../../groups/requests/groups.types';
import {
  accessApplying, memberCountStatus, MemberSearch, memberSearchLimit,
  type DirectoryState, type MemberDirectory,
} from './member-search.types';

type Member = MemberDirectory['rows'][number];

/** Request pages for the current search and report permission changes. */
export class MembersStore
{
  private readonly accessLost: (status: number) => void;
  private readonly invitePermission: (allowed: boolean) => void;
  private readonly rowsValue = signal<Member[]>([]);
  private readonly stateValue = signal<DirectoryState>(MemberSearch.Loading);
  private readonly searchValue = signal('');
  private readonly nextValue = signal<string | null>(null);
  private readonly loadedAtValue = signal<string | undefined>(undefined);
  private readonly loadingMoreValue = signal(false);
  private readonly countValue = signal<number | undefined>(undefined);

  /** Present members matching the most recent search. */
  readonly rows = this.rowsValue.asReadonly();
  /** Show the latest read outcome or offer another check. */
  readonly state = this.stateValue.asReadonly();
  /** Keep the query used for the current result list. */
  readonly search = this.searchValue.asReadonly();
  /** Locate the next page for this search. */
  readonly next = this.nextValue.asReadonly();
  /** Show when the service returned these results. */
  readonly loadedAt = this.loadedAtValue.asReadonly();
  /** Prevent a second request for the same page. */
  readonly loadingMore = this.loadingMoreValue.asReadonly();
  /** Report the number of matching members. */
  readonly count = this.countValue.asReadonly();

  private readonly request = new AbortController();
  private generation = 0;
  private readInFlight = false;

  /** Pass directory permissions and access changes back to the current page. */
  constructor(accessLost: (status: number) => void, invitePermission: (allowed: boolean) => void)
  {
    this.accessLost = accessLost;
    this.invitePermission = invitePermission;
  }

  /** Start with the first page when the Members tab opens. */
  start(): void
  {
    void this.load('');
  }

  /** Cancel the directory read and invalidate earlier search results. */
  close(): void
  {
    this.generation += 1;
    this.request.abort();
  }

  /** Discard previous results before starting a new search. */
  searchChanged(value: string): void
  {
    const query = value.slice(0, memberSearchLimit);
    this.searchValue.set(query);
    this.generation += 1;
    this.readInFlight = false;
    this.clearRows();
    void this.load('');
  }

  /** Start over at the first page when the directory may be read again. */
  refresh(): void
  {
    if (this.readInFlight || this.state() === MemberSearch.Access)
      return;
    this.nextValue.set(null);
    void this.load('');
  }

  /** Follow the next page only when the current results are ready. */
  loadMore(): void
  {
    const cursor = this.next();
    if (!cursor || this.readInFlight || this.state() !== MemberSearch.Ready)
      return;
    void this.load(cursor);
  }

  /** Apply only the latest search results while respecting any live access refusal. */
  private async load(after: string): Promise<void>
  {
    if (this.readInFlight || this.request.signal.aborted || this.state() === MemberSearch.Access)
      return;
    this.readInFlight = true;
    const generation = this.generation;
    let replaceRows = !after;
    const query = this.search();
    const request = this.request.signal;
    /** Hide older names and invitation controls while access is being set up. */
    function applying(this: MembersStore)
    {
      if (request.aborted || generation !== this.generation) {
        return;
      }
      // Clear the previous directory before waiting for the current account.
      replaceRows = true;
      this.clearRows();
      this.loadingMoreValue.set(false);
      this.invitePermission(false);
      this.stateValue.set(MemberSearch.Loading);
    }
    if (after) {
      this.loadingMoreValue.set(true);
    } else {
      this.stateValue.set(MemberSearch.Loading);
    }
    const result = await searchMembers(query, after, request, applying.bind(this));
    if (this.request.signal.aborted)
      return;
    if (result.kind === GroupReply.AccessChanged) {
      this.clearForAccessChange(result.status);
      return;
    }
    // An older denial still withdraws access, but older data cannot replace a new search.
    if (generation !== this.generation)
      return;
    this.readInFlight = false;
    this.loadingMoreValue.set(false);
    if (result.kind === accessApplying) {
      this.stateValue.set(MemberSearch.Applying);
      return;
    }
    if (result.kind !== GroupReply.Ok) {
      this.stateValue.set(MemberSearch.Failed);
      return;
    }
    const directory = result.value;
    this.invitePermission(directory.permissions.invite);
    if (replaceRows) {
      this.rowsValue.set(directory.rows);
    } else {
      const rows = this.rows();
      const ids = rows.map(memberId);
      const known = new Set(ids);
      const additional: Member[] = [];
      for (const member of directory.rows) {
        if (!known.has(member.memberId))
          additional.push(member);
      }
      this.rowsValue.set([...this.rows(), ...additional]);
    }
    this.nextValue.set(directory.next);
    this.countValue.set(directory.counts.members.status === memberCountStatus.current
      ? directory.counts.members.value ?? undefined : undefined);
    const received = new Date();
    this.loadedAtValue.set(received.toISOString());
    this.stateValue.set(MemberSearch.Ready);
  }

  /** Stop pending reads and tell the directory to hide protected details. */
  private clearForAccessChange(status: number): void
  {
    // Stop older replies from showing names after the server withdraws access.
    this.generation += 1;
    this.request.abort();
    this.readInFlight = false;
    this.loadingMoreValue.set(false);
    this.searchValue.set('');
    this.clearRows();
    this.invitePermission(false);
    this.stateValue.set(MemberSearch.Access);
    this.accessLost(status);
  }

  /** Discard counts, page position and load time along with the old rows. */
  private clearRows(): void
  {
    this.rowsValue.set([]);
    this.nextValue.set(null);
    this.countValue.set(undefined);
    this.loadedAtValue.set(undefined);
  }
}

/** Recognise a person already displayed on an earlier page. */
function memberId(member: Member): string
{
  return member.memberId;
}
