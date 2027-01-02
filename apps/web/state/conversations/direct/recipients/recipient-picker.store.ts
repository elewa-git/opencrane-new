/** @file Keep checked recipients together while the member starts a direct or group chat. */

import { computed, signal } from '@angular/core';
import { chatGroupSnapshotSchema, chatGroupsSchema } from '@opencrane/protocol-chat-participants';
import type {
  Colleague, OwnGroup, RecipientSelection, ReviewedSnapshot,
} from './recipient-picker.types';

const groupPageSize = 50;
const maximumParticipants = 97;
const previewSize = 3;

/** Count the sender once. Reviewed groups already include the person who chose them. */
export function exceedsDirectRecipientLimit(
  people: Colleague[], snapshot: ReviewedSnapshot | undefined,
): boolean
{
  const maximum = snapshot ? maximumParticipants : maximumParticipants - 1;
  return people.length > maximum;
}

/** Hold the proposed audience for one draft. Only the first message can create a conversation. */
export class RecipientPickerStore
{
  private readonly isCurrent: (groupId: string) => boolean;
  private readonly notify: (selection: RecipientSelection) => void;
  private readonly request = new AbortController();
  private readonly peopleValue = signal<Colleague[]>([]);
  private readonly groupsValue = signal<OwnGroup[]>([]);
  private readonly nextGroupPageValue = signal<string | null>(null);
  private readonly loadingMoreGroupsValue = signal(false);
  private readonly snapshotValue = signal<ReviewedSnapshot | undefined>(undefined);
  private readonly selectionErrorValue = signal('');
  private groupFocusPending = false;
  private searchFocusPending = false;

  /** Show recipients in the order chosen or in the reviewed group's order. */
  readonly people = this.peopleValue.asReadonly();
  /** Offer only the groups returned by the member's own list. */
  readonly groups = this.groupsValue.asReadonly();
  /** Keep the exact cursor supplied by the server. */
  readonly nextGroupPage = this.nextGroupPageValue.asReadonly();
  /** Prevent two clicks from appending the same page. */
  readonly loadingMoreGroups = this.loadingMoreGroupsValue.asReadonly();
  /** Keep the reviewed position with the member list for the first message. */
  readonly snapshot = this.snapshotValue.asReadonly();
  /** Explain a refusal without exposing a response body. */
  readonly selectionError = this.selectionErrorValue.asReadonly();
  /** Fit the first few names beside the controls on a phone. */
  readonly visiblePeople = computed(this.preview.bind(this));
  /** Open the full review when there are more people than visible names. */
  readonly hasMorePeople = computed(this.hasMore.bind(this));
  /** Use the same limit as the composer that enables the first message. */
  readonly overLimit = computed(this.exceedsLimit.bind(this));

  /** Check the live selector before using a reply and pass changes directly to the draft. */
  constructor(
    isCurrent: (groupId: string) => boolean,
    notify: (selection: RecipientSelection) => void,
  )
  {
    this.isCurrent = isCurrent;
    this.notify = notify;
  }

  /** Cancel outstanding group reads when the draft leaves the screen. */
  close(): void
  {
    this.request.abort();
  }

  /** Start with the first page of groups the member can select. */
  async loadGroups(): Promise<void>
  {
    await this.loadGroupPage();
  }

  /** Allow one request at a time for the next page. */
  async loadMoreGroups(): Promise<void>
  {
    const cursor = this.nextGroupPage();
    if (this.loadingMoreGroups() || !cursor)
      return;
    this.loadingMoreGroupsValue.set(true);
    try {
      await this.loadGroupPage(cursor);
    } finally {
      this.loadingMoreGroupsValue.set(false);
    }
  }

  /** Keep individual selection available if a page cannot be loaded. */
  private async loadGroupPage(after?: string): Promise<void>
  {
    const signal = this.request.signal;
    try {
      const parameters = new URLSearchParams({ limit: String(groupPageSize) });
      if (after)
        parameters.set('after', after);
      const response = await fetch(`/api/chat/groups?${parameters.toString()}`, {
        headers: { accept: 'application/json' },
        signal,
      });
      if (signal.aborted)
        return;
      if (!response.ok)
        throw new Error('Group list unavailable');
      const parsed = chatGroupsSchema.parse(await response.json());
      if (signal.aborted)
        return;
      this.groupsValue.set([...this.groups(), ...parsed.rows]);
      this.nextGroupPageValue.set(parsed.next);
    } catch {
      if (!signal.aborted)
        this.selectionErrorValue.set('Your groups could not be loaded. People can still be selected.');
    }
  }

  /** Look up a choice only among the groups available to this member. */
  findGroup(groupId: string): OwnGroup | undefined
  {
    for (const group of this.groups())
    {
      if (group.groupId === groupId)
        return group;
    }
    return undefined;
  }

  /** Include each person at most once even when display names match. */
  select(colleague: Colleague): void
  {
    for (const person of this.people())
    {
      if (person.memberId === colleague.memberId)
        return;
    }
    this.peopleValue.set([...this.people(), colleague]);
    this.emitSelection();
  }

  /** Keep all remaining recipients in the order they were selected. */
  remove(colleague: Colleague): void
  {
    /** Remove only the chosen member even if two people have the same name. */
    function keepOtherMember(person: Colleague): boolean
    {
      return person.memberId !== colleague.memberId;
    }
    this.peopleValue.set(this.people().filter(keepOtherMember));
    this.emitSelection();
  }

  /** Review membership only while the sender still has this group selected. */
  async selectGroup(group: OwnGroup): Promise<void>
  {
    const signal = this.request.signal;
    this.selectionErrorValue.set('');
    try {
      const response = await fetch(`/api/chat/groups/${encodeURIComponent(group.groupId)}`, {
        headers: { accept: 'application/json' },
        signal,
      });
      if (signal.aborted || !this.isCurrent(group.groupId))
        return;
      if (response.status === 409)
      {
        this.selectionErrorValue.set('This group has more than 97 people. Select colleagues instead.');
        return;
      }
      if (!response.ok)
        throw new Error('Group snapshot unavailable');
      const snapshot = chatGroupSnapshotSchema.parse(await response.json());
      if (signal.aborted || !this.isCurrent(group.groupId))
        return;
      if (exceedsDirectRecipientLimit(snapshot.members, snapshot))
      {
        this.selectionErrorValue.set('This group has more than 97 people. Select a smaller group.');
        return;
      }
      this.snapshotValue.set(snapshot);
      this.peopleValue.set(snapshot.members);
      this.emitSelection();
    } catch {
      if (signal.aborted || !this.isCurrent(group.groupId))
        return;
      this.selectionErrorValue.set('The group changed or could not be reviewed. Choose it again.');
      this.snapshotValue.set(undefined);
    }
  }

  /** Drop the reviewed membership and return to the group choices after rendering. */
  clearGroup(): void
  {
    this.snapshotValue.set(undefined);
    this.peopleValue.set([]);
    this.groupFocusPending = true;
    this.emitSelection();
  }

  /** Allow the separate assistant flow only without selected colleagues. */
  canChooseAssistant(): boolean
  {
    if (!this.people().length)
      return true;
    this.selectionErrorValue.set(
      'People and an assistant cannot share a new conversation. Remove the people first.',
    );
    return false;
  }

  /** Clear the previous choice before asking the draft to return to search. */
  change(notifyChange: () => void): void
  {
    this.peopleValue.set([]);
    this.snapshotValue.set(undefined);
    notifyChange();
    this.searchFocusPending = true;
  }

  /** Focus the selector only once after a group has been cleared. */
  takeGroupFocus(): boolean
  {
    const pending = this.groupFocusPending;
    this.groupFocusPending = false;
    return pending;
  }

  /** Focus the search field only once when the sender reopens the picker. */
  takeSearchFocus(): boolean
  {
    const pending = this.searchFocusPending;
    this.searchFocusPending = false;
    return pending;
  }

  /** Include the group position only for a reviewed group. */
  private emitSelection(): void
  {
    const snapshot = this.snapshot();
    const people = this.people();
    if (snapshot)
      this.notify({ people, snapshot });
    else
      this.notify({ people });
  }

  /** Keep the compact summary separate from the full review. */
  private preview(): Colleague[]
  {
    return this.people().slice(0, previewSize);
  }

  /** Show the review button when a name would otherwise be hidden. */
  private hasMore(): boolean
  {
    return this.people().length > previewSize;
  }

  /** Count the sender consistently for both kinds of selection. */
  private exceedsLimit(): boolean
  {
    return exceedsDirectRecipientLimit(this.people(), this.snapshot());
  }
}
