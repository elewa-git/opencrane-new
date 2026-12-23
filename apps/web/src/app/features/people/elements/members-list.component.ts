import {
  ChangeDetectionStrategy, Component, output, signal, type OnDestroy, type OnInit,
} from '@angular/core';
import { SharedState } from '../../../shared-state/shared-state';
import { GrainLoader } from '../../../ui/grain-loader';
import { checkTimeLabel } from '../../../../../state/people/group-wording';
import { searchMembers, type MemberDirectory } from '../../../../../state/people/member-search-api';

type Member = MemberDirectory['rows'][number];
type State = 'loading' | 'ready' | 'failed' | 'access' | 'applying';

@Component({
  selector: 'oc-members-list',
  imports: [SharedState, GrainLoader],
  templateUrl: './members-list.component.html',
  styleUrls: ['./people.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MembersList implements OnInit, OnDestroy {
  readonly accessLost = output<number>();
  readonly invitePermission = output<boolean>();
  protected readonly rows = signal<Member[]>([]);
  protected readonly state = signal<State>('loading');
  protected readonly search = signal('');
  protected readonly next = signal<string | null>(null);
  protected readonly loadedAt = signal<string | undefined>(undefined);
  protected readonly loadingMore = signal(false);
  protected readonly count = signal<number | undefined>(undefined);
  private readonly request = new AbortController();
  private generation = 0;
  private readInFlight = false;

  /** Load the first page when the directory opens. */
  ngOnInit(): void { void this.load(''); }
  /** Cancel the directory read and invalidate earlier search results. */
  ngOnDestroy(): void {
    this.generation += 1;
    this.request.abort();
  }

  /** Start a new search and discard results for the previous text. */
  protected searchChanged(event: Event): void {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) return;
    const query = field.value.slice(0, 100);
    this.search.set(query);
    this.generation += 1;
    this.readInFlight = false;
    this.clearRows();
    void this.load('');
  }

  /** Repeat the ordinary input action with an empty query and restore focus. */
  protected clearSearch(field: HTMLInputElement): void {
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.focus();
  }

  /** Start over at the first page when the directory may be read again. */
  protected refresh(): void {
    if (this.readInFlight || this.state() === 'access') return;
    this.next.set(null);
    void this.load('');
  }

  /** Follow the next page only when the current results are ready. */
  protected loadMore(): void {
    const cursor = this.next();
    if (!cursor || this.readInFlight || this.state() !== 'ready') return;
    void this.load(cursor);
  }

  /** Show when the directory was last read successfully in UTC. */
  protected loadedTime(): string {
    const value = this.loadedAt();
    return value ? `${checkTimeLabel(value)} UTC` : '';
  }

  /** Use the email address when a member has no display name. */
  protected memberName(member: Member): string {
    return member.displayName || member.email;
  }

  /** Show group membership alongside each person, including an empty list. */
  protected groupNames(member: Member): string {
    if (member.groups.length === 0) return 'No groups';
    const names = member.groups.map(groupName);
    return names.join(', ');
  }

  /** Apply only the latest search results while respecting any live access refusal. */
  private async load(after: string): Promise<void> {
    if (this.readInFlight || this.request.signal.aborted || this.state() === 'access') return;
    this.readInFlight = true;
    const generation = this.generation;
    let replaceRows = !after;
    const query = this.search();
    const request = this.request.signal;
    /** Hide older names and invitation controls while access is being set up. */
    function applying(this: MembersList) {
      if (request.aborted || generation !== this.generation) {
        return;
      }
      // Clear the previous directory before waiting for the current account.
      replaceRows = true;
      this.clearRows();
      this.loadingMore.set(false);
      this.invitePermission.emit(false);
      this.state.set('loading');
    }
    if (after) {
      this.loadingMore.set(true);
    } else {
      this.state.set('loading');
    }
    const result = await searchMembers(query, after, request, applying.bind(this));
    if (this.request.signal.aborted) return;
    if (result.kind === 'access_changed') {
      this.clearForAccessChange(result.status);
      return;
    }
    // An older denial still withdraws access, but older data cannot replace a new search.
    if (generation !== this.generation) return;
    this.readInFlight = false;
    this.loadingMore.set(false);
    if (result.kind === 'access_applying') {
      this.state.set('applying');
      return;
    }
    if (result.kind !== 'ok') {
      this.state.set('failed');
      return;
    }
    const directory = result.value;
    this.invitePermission.emit(directory.permissions.invite);
    if (replaceRows) {
      this.rows.set(directory.rows);
    } else {
      const known = new Set(this.rows().map(memberId));
      const additional: Member[] = [];
      for (const member of directory.rows) {
        if (!known.has(member.memberId)) additional.push(member);
      }
      this.rows.set([...this.rows(), ...additional]);
    }
    this.next.set(directory.next);
    this.count.set(directory.counts.members.status === 'current'
      ? directory.counts.members.value ?? undefined : undefined);
    this.loadedAt.set(new Date().toISOString());
    this.state.set('ready');
  }

  /** Stop pending reads and tell the directory to hide protected details. */
  private clearForAccessChange(status: number): void {
    // Stop older replies from showing names after the server withdraws access.
    this.generation += 1;
    this.request.abort();
    this.readInFlight = false;
    this.loadingMore.set(false);
    this.search.set('');
    this.clearRows();
    this.invitePermission.emit(false);
    this.state.set('access');
    this.accessLost.emit(status);
  }

  /** Discard counts, page position and load time along with the old rows. */
  private clearRows(): void {
    this.rows.set([]);
    this.next.set(null);
    this.count.set(undefined);
    this.loadedAt.set(undefined);
  }
}

/** Recognise a person already displayed on an earlier page. */
function memberId(member: Member): string { return member.memberId; }
/** Use each group’s display name in the member summary. */
function groupName(group: Member['groups'][number]): string { return group.name; }
