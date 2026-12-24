/** @file Connect the draft audience to checked recipient choices and keyboard focus. */

import {
  ChangeDetectionStrategy, Component, ElementRef, afterEveryRender, input, output, viewChild,
  type OnDestroy,
} from '@angular/core';
import { RecipientPickerStore } from '../../../../../state/conversations/direct/recipients/recipient-picker.store';
import { WorkspaceAddress } from '../../../../../state/navigation/workspace/workspace-addresses';
import { ReadState } from '../../../../../state/conversations/read-state.types';
import type {
  Colleague, RecipientSelection,
} from '../../../../../state/conversations/direct/recipients/recipient-picker.types';

/** Show the draft audience and keep keyboard focus with the control the sender needs next. */
@Component({
  selector: 'oc-recipient-picker',
  templateUrl: './recipient-picker.component.html',
  styleUrl: './recipient-picker.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipientPickerComponent implements OnDestroy
{
  /** Show the search result from direct chat while group pages load separately. */
  readonly searchState = input<ReadState>(ReadState.Ready);
  /** Use the search's own status names in the template. */
  protected readonly search = ReadState;
  /** Offer only colleagues found by the current search. */
  readonly colleagues = input.required<Colleague[]>();
  /** Keep the search field in sync with the parent draft. */
  readonly query = input.required<string>();
  /** Show the confirmed recipient until the sender asks to choose again. */
  readonly selected = input<Colleague | undefined>();
  /** Distinguish a new message from a conversation that already exists. */
  readonly draft = input(false);
  /** Keep the draft audience fixed while the first send is unresolved. */
  readonly disabled = input(false);
  /** Remind the sender when the full audience still needs a review. */
  readonly requireAudienceReview = input(false);

  /** Ask direct chat to search again. */
  readonly queryEdited = output<string>();
  /** Tell direct chat when one person has been confirmed. */
  readonly recipientSelected = output<Colleague>();
  /** Reopen the search for a new conversation. */
  readonly recipientChanged = output<void>();
  /** Keep the draft in sync with edits to the recipient list. */
  readonly selectionChanged = output<RecipientSelection>();
  /** Record that the sender opened the full list. */
  readonly audienceReviewOpened = output<void>();

  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchField');
  private readonly groupSelector = viewChild<ElementRef<HTMLSelectElement>>('groupSelector');
  private readonly audienceDialog = viewChild<ElementRef<HTMLDialogElement>>('audienceDialog');
  private readonly audienceReviewButton = viewChild<ElementRef<HTMLButtonElement>>(
    'audienceReviewButton',
  );

  /** Keep the chosen audience and pending reads private to this instance. */
  protected readonly store = new RecipientPickerStore(
    this.isCurrentGroupSelection.bind(this),
    this.selectionChanged.emit.bind(this.selectionChanged),
  );

  /** Load groups on entry and restore focus after the choices render. */
  constructor()
  {
    afterEveryRender(this.restoreFocus.bind(this));
    void this.store.loadGroups();
  }

  /** Stop group reads when leaving this draft. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Pass the search text to the colleague lookup. */
  protected queryChanged(event: Event): void
  {
    const field = event.target;
    if (field instanceof HTMLInputElement)
      this.queryEdited.emit(field.value);
  }

  /** Look up the choice by ID or clear a previous group. */
  protected groupChanged(event: Event): void
  {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement))
      return;
    const group = this.store.findGroup(target.value);
    if (group)
      void this.store.selectGroup(group);
    else
      this.clearGroup();
  }

  /** Remove the reviewed membership only when the draft is editable. */
  protected clearGroup(): void
  {
    if (!this.disabled())
      this.store.clearGroup();
  }

  /** Open the private assistant picker only for a draft without people. */
  protected chooseAssistant(): void
  {
    if (this.store.canChooseAssistant())
      globalThis.location.assign(WorkspaceAddress.Shared);
  }

  /** Reopen recipient search without keeping a previous group selection. */
  protected change(): void
  {
    if (!this.disabled())
      this.store.change(this.recipientChanged.emit.bind(this.recipientChanged));
  }

  /** Use the member ID when no display name is available. */
  protected displayName(colleague: Colleague): string
  {
    return colleague.displayName?.trim() || colleague.memberId;
  }

  /** Focus the full list so the sender can check everyone before sending. */
  protected openAudienceReview(): void
  {
    const dialog = this.audienceDialog()?.nativeElement;
    if (!dialog)
      return;
    dialog.showModal();
    this.focusAudienceTitle();
    this.audienceReviewOpened.emit();
  }

  /** Return focus to the control that opened the review. */
  protected closeAudienceReview(): void
  {
    const dialog = this.audienceDialog()?.nativeElement;
    if (dialog?.open)
      dialog.close();
    const button = this.audienceReviewButton()?.nativeElement;
    button?.focus();
  }

  /** Ignore a late response for a group the sender has left. */
  private isCurrentGroupSelection(groupId: string): boolean
  {
    return this.groupSelector()?.nativeElement.value === groupId;
  }

  /** Confirm one colleague only when no group review is pending. */
  protected finishSelection(): void
  {
    const people = this.store.people();
    if (people.length === 1 && !this.store.snapshot())
      this.recipientSelected.emit(people[0]!);
  }

  /** Wait for the requested control to reappear before moving focus. */
  private restoreFocus(): void
  {
    if (this.store.takeGroupFocus())
    {
      requestAnimationFrame(this.focusGroupSelector.bind(this));
      return;
    }
    if (this.store.takeSearchFocus())
      requestAnimationFrame(this.focusSearchField.bind(this));
  }

  /** Resume the search after changing recipients. */
  private focusSearchField(): void
  {
    const input = this.searchField()?.nativeElement;
    input?.focus();
  }

  /** Return to the list after clearing a group. */
  private focusGroupSelector(): void
  {
    const selector = this.groupSelector()?.nativeElement;
    selector?.focus();
  }

  /** Announce the audience before listing its members. */
  private focusAudienceTitle(): void
  {
    const dialog = this.audienceDialog()?.nativeElement;
    const heading = dialog?.querySelector('h2');
    heading?.focus();
  }
}
