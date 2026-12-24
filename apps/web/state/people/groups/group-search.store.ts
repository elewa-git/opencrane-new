/** @file Search for members while the add panel is open and discard stale results. */

import { signal } from '@angular/core';
import { searchMembers } from '../members/search/member-search-api';
import { GroupReply } from './requests/groups.types';
import {
  MemberSearch, memberSearchLimit, type GroupSearchState, type MemberDirectory,
} from '../members/search/member-search.types';

type Candidate = MemberDirectory['rows'][number];
/** Delay the search while the administrator is typing. */
const typingDelayMs = 250;

/** Wait for typing to pause before requesting another page of matches. */
export class GroupSearchStore
{
  private readonly accessLost: (status: number) => void;
  private readonly queryValue = signal('');
  private readonly rowsValue = signal<Candidate[]>([]);
  private readonly nextValue = signal<string | null>(null);
  private readonly stateValue = signal<GroupSearchState>(MemberSearch.Idle);
  private readonly resultsVisibleValue = signal(true);

  /** Keep the search text accepted by the panel. */
  readonly query = this.queryValue.asReadonly();
  /** List distinct people from the current search. */
  readonly rows = this.rowsValue.asReadonly();
  /** Identify the next page when more results are available. */
  readonly next = this.nextValue.asReadonly();
  /** Tell the panel whether it can display or retry the current search. */
  readonly state = this.stateValue.asReadonly();
  /** Let Escape hide results without discarding the query. */
  readonly resultsVisible = this.resultsVisibleValue.asReadonly();
  private readonly request = new AbortController();
  private generation = 0;
  private timer: number | undefined;
  private loading = false;

  /** Tell the open group when a search reports that access has ended. */
  constructor(accessLost: (status: number) => void)
  {
    this.accessLost = accessLost;
  }

  /** Cancel delayed searches and ignore replies after the panel closes. */
  close(): void
  {
    this.generation += 1;
    this.request.abort();
    if (this.timer !== undefined)
      globalThis.clearTimeout(this.timer);
  }

  /** Limit the search text and wait for typing to pause before replacing results. */
  change(value: string): void
  {
    const query = value.slice(0, memberSearchLimit);
    this.queryValue.set(query);
    this.rowsValue.set([]);
    this.nextValue.set(null);
    this.stateValue.set(MemberSearch.Idle);
    this.resultsVisibleValue.set(true);
    this.generation += 1;
    this.loading = false;
    if (this.timer !== undefined)
      globalThis.clearTimeout(this.timer);
    if (query.trim())
      this.timer = globalThis.setTimeout(this.searchFirstPage.bind(this), typingDelayMs);
  }

  /** Close the result list without discarding the search text. */
  hideResults(): void
  {
    this.resultsVisibleValue.set(false);
  }

  /** Restart the current search at the first page after a failed read. */
  retry(): void
  {
    void this.read('');
  }

  /** Use the next page only when the previous search has finished. */
  showMore(): void
  {
    const cursor = this.next();
    if (!cursor || this.loading)
      return;
    void this.read(cursor);
  }

  /** Start at the first result after the delay for typing. */
  private searchFirstPage(): void
  {
    void this.read('');
  }

  /** Merge distinct results for the latest query and honour any live access refusal. */
  private async read(after: string): Promise<void>
  {
    const entered = this.query();
    const query = entered.trim();
    if (!query || this.request.signal.aborted || this.loading)
      return;
    this.loading = true;
    this.stateValue.set(MemberSearch.Loading);
    const generation = this.generation;
    const result = await searchMembers(query, after, this.request.signal);
    if (this.request.signal.aborted)
      return;
    if (result.kind === GroupReply.AccessChanged) {
      this.rowsValue.set([]);
      this.nextValue.set(null);
      this.accessLost(result.status ?? 403);
      return;
    }
    // Ignore old search replies, but honour an access denial from any live request.
    if (generation !== this.generation)
      return;
    this.loading = false;
    if (result.kind !== GroupReply.Ok) {
      this.stateValue.set(MemberSearch.Failed);
      return;
    }
    if (after) {
      const rows = this.rows();
      const ids = rows.map(memberId);
      const known = new Set(ids);
      const additional: Candidate[] = [];
      for (const member of result.value.rows) {
        if (known.has(member.memberId))
          continue;
        known.add(member.memberId);
        additional.push(member);
      }
      this.rowsValue.set([...this.rows(), ...additional]);
    } else {
      this.rowsValue.set(result.value.rows);
    }
    this.nextValue.set(result.value.next);
    this.stateValue.set(MemberSearch.Ready);
  }
}

/** Identify repeated members across pages of search results. */
function memberId(member: Candidate): string
{
  return member.memberId;
}
