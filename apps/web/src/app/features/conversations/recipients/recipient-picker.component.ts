import {
  ChangeDetectionStrategy, Component, ElementRef, afterEveryRender, input, output, signal,
  viewChild,
} from '@angular/core';
import { chatGroupSnapshotSchema, chatGroupsSchema } from '@opencrane/protocol';

export type Colleague = { memberId: string; displayName: string | null };
type OwnGroup = { groupId: string; name: string };
export type ReviewedSnapshot = {
  groupId: string; name: string; position: number; members: Colleague[];
};

@Component({
  selector: 'oc-recipient-picker',
  templateUrl: './recipient-picker.component.html',
  styleUrl: './recipient-picker.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipientPicker {
  readonly searchState = input<'idle' | 'loading' | 'ready' | 'failed'>('ready');
  readonly colleagues = input.required<Colleague[]>();
  readonly query = input.required<string>();
  readonly selected = input<Colleague | undefined>();
  readonly draft = input(false);
  readonly disabled = input(false);
  readonly requireAudienceReview = input(false);
  readonly people = signal<Colleague[]>([]);
  readonly groups = signal<OwnGroup[]>([]);
  readonly nextGroupPage = signal<string | null>(null);
  readonly loadingMoreGroups = signal(false);
  readonly snapshot = signal<ReviewedSnapshot | undefined>(undefined);
  readonly selectionError = signal('');
  readonly queryEdited = output<string>();
  readonly recipientSelected = output<Colleague>();
  readonly recipientChanged = output<void>();
  readonly selectionChanged = output<{ people: Colleague[]; snapshot?: ReviewedSnapshot }>();
  readonly audienceReviewOpened = output<void>();
  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchField');
  private readonly groupSelector = viewChild<ElementRef<HTMLSelectElement>>('groupSelector');
  private readonly audienceDialog = viewChild<ElementRef<HTMLDialogElement>>('audienceDialog');
  private readonly audienceReviewButton = viewChild<ElementRef<HTMLButtonElement>>(
    'audienceReviewButton',
  );
  private focusSearch = false;
  private focusGroupChoice = false;

  /** Load groups on entry and restore focus after the choices render. */
  constructor() {
    afterEveryRender(this.restoreFocus.bind(this));
    void this.loadGroups();
  }

  /** Start with the first page of groups the member can select. */
  async loadGroups(): Promise<void> {
    await this.loadGroupPage();
  }

  /** Allow one request at a time for the next page. */
  protected async loadMoreGroups(): Promise<void> {
    if (this.loadingMoreGroups() || !this.nextGroupPage()) return;
    this.loadingMoreGroups.set(true);
    try {
      await this.loadGroupPage(this.nextGroupPage() ?? undefined);
    } finally {
      this.loadingMoreGroups.set(false);
    }
  }

  /** Keep individual selection available if the group list cannot load. */
  private async loadGroupPage(after?: string): Promise<void> {
    try {
      const parameters = new URLSearchParams({ limit: '50' });
      if (after) parameters.set('after', after);
      const response = await fetch(`/api/chat/groups?${parameters.toString()}`, {
        headers: { accept: 'application/json' },
      });
      if (!response.ok) throw new Error('Group list unavailable');
      const parsed = chatGroupsSchema.parse(await response.json());
      this.groups.update(appendGroups.bind(null, parsed.rows));
      this.nextGroupPage.set(parsed.next);
    } catch {
      this.selectionError.set('Your groups could not be loaded. People can still be selected.');
    }
  }

  /** Pass the search text to the colleague lookup. */
  protected queryChanged(event: Event): void {
    const field = event.target;
    if (!(field instanceof HTMLInputElement)) return;
    this.queryEdited.emit(field.value);
  }

  /** Include each person at most once. */
  protected select(colleague: Colleague): void {
    if (this.people().some(isSameMember.bind(null, colleague.memberId))) return;
    this.people.update(addPerson.bind(null, colleague));
    this.emitSelection();
  }

  /** Notify the draft when someone leaves its recipient list. */
  protected remove(colleague: Colleague): void {
    this.people.update(removePerson.bind(null, colleague.memberId));
    this.emitSelection();
  }

  /** Review the current membership before accepting a group as the audience. */
  protected async selectGroup(group: OwnGroup): Promise<void> {
    this.selectionError.set('');
    try {
      const response = await fetch(`/api/chat/groups/${encodeURIComponent(group.groupId)}`, {
        headers: { accept: 'application/json' },
      });
      if (!this.isCurrentGroupSelection(group.groupId)) return;
      if (response.status === 409) {
        this.selectionError.set('This group has more than 97 people. Select colleagues instead.');
        return;
      }
      if (!response.ok) throw new Error('Group snapshot unavailable');
      const snapshot = chatGroupSnapshotSchema.parse(await response.json());
      if (!this.isCurrentGroupSelection(group.groupId)) return;
      if (snapshot.members.length > 97) {
        this.selectionError.set('This group has more than 97 people. Select a smaller group.');
        return;
      }
      this.snapshot.set(snapshot);
      this.people.set(snapshot.members);
      this.emitSelection();
    } catch {
      if (!this.isCurrentGroupSelection(group.groupId)) return;
      this.selectionError.set('The group changed or could not be reviewed. Choose it again.');
      this.snapshot.set(undefined);
    }
  }

  /** Look up the choice by id or clear a previous group. */
  protected groupChanged(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    const group = this.groups().find(findGroup.bind(null, target.value));
    if (group) void this.selectGroup(group);
    else this.clearGroup();
  }

  /** Remove the reviewed membership and return focus to the group selector. */
  protected clearGroup(): void {
    if (this.disabled()) return;
    this.snapshot.set(undefined);
    this.people.set([]);
    this.focusGroupChoice = true;
    this.emitSelection();
  }

  /** Prevent a new conversation from mixing people and an assistant. */
  protected chooseAssistant(): void {
    if (this.people().length) {
      this.selectionError.set(
        'People and an assistant cannot share a new conversation. Remove the people first.',
      );
      return;
    }
    globalThis.location.assign('/workspace/shared');
  }

  /** Reopen recipient search without keeping a previous group selection. */
  protected change(): void {
    if (this.disabled()) return;
    this.people.set([]);
    this.snapshot.set(undefined);
    this.recipientChanged.emit();
    this.focusSearch = true;
  }

  /** Use the member id when no display name is available. */
  protected displayName(colleague: Colleague): string {
    return colleague.displayName?.trim() || colleague.memberId;
  }

  /** Limit the summary to the first three people. */
  protected visiblePeople(): Colleague[] {
    return this.people().slice(0, 3);
  }

  /** Focus the full list so the sender can check everyone before sending. */
  protected openAudienceReview(): void {
    const dialog = this.audienceDialog()?.nativeElement;
    if (!dialog) return;
    dialog.showModal();
    this.focusAudienceTitle();
    this.audienceReviewOpened.emit();
  }

  /** Return focus to the control that opened the review. */
  protected closeAudienceReview(): void {
    const dialog = this.audienceDialog()?.nativeElement;
    if (dialog?.open) dialog.close();
    this.audienceReviewButton()?.nativeElement.focus();
  }

  /** Include the reviewed group position only when there is a group. */
  private emitSelection(): void {
    const snapshot = this.snapshot();
    if (snapshot) this.selectionChanged.emit({ people: this.people(), snapshot });
    else this.selectionChanged.emit({ people: this.people() });
  }

  /** Ignore a late response for a group the sender has left. */
  private isCurrentGroupSelection(groupId: string): boolean {
    return this.groupSelector()?.nativeElement.value === groupId;
  }

  /** Confirm one colleague only when no group review is pending. */
  protected finishSelection(): void {
    const people = this.people();
    if (people.length === 1 && !this.snapshot()) this.recipientSelected.emit(people[0]!);
  }

  /** Wait for the requested control to reappear before moving focus. */
  private restoreFocus(): void {
    if (this.focusGroupChoice) {
      this.focusGroupChoice = false;
      requestAnimationFrame(this.focusGroupSelector.bind(this));
      return;
    }
    if (!this.focusSearch) return;
    this.focusSearch = false;
    requestAnimationFrame(this.focusSearchField.bind(this));
  }

  /** Resume the search after changing recipients. */
  private focusSearchField(): void {
    this.searchField()?.nativeElement.focus();
  }

  /** Return to the list after clearing a group. */
  private focusGroupSelector(): void {
    this.groupSelector()?.nativeElement.focus();
  }

  /** Announce the audience before listing its members. */
  private focusAudienceTitle(): void {
    this.audienceDialog()?.nativeElement.querySelector('h2')?.focus();
  }
}

/** Use the stable member id even when display names match. */
function isSameMember(memberId: string, colleague: Colleague): boolean {
  return colleague.memberId === memberId;
}

/** Append a new recipient without changing the previous selection. */
function addPerson(colleague: Colleague, people: Colleague[]): Colleague[] {
  return [...people, colleague];
}

/** Keep all other recipients in their original order. */
function removePerson(memberId: string, people: Colleague[]): Colleague[] {
  return people.filter(keepDifferentMember.bind(null, memberId));
}

/** Exclude only the member the sender removed. */
function keepDifferentMember(memberId: string, colleague: Colleague): boolean {
  return colleague.memberId !== memberId;
}

/** Match the selected group by its stable id. */
function findGroup(groupId: string, group: OwnGroup): boolean {
  return group.groupId === groupId;
}

/** Preserve the order of groups across page boundaries. */
function appendGroups(newGroups: OwnGroup[], existingGroups: OwnGroup[]): OwnGroup[] {
  return [...existingGroups, ...newGroups];
}
