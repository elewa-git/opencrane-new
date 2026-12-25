/** @file Explain missing personal connections for the assistant selected in chat. */

import { ChangeDetectionStrategy, Component, effect, HostListener, input, type OnDestroy }
  from '@angular/core';

import { PersonalConnectionReason } from '@opencrane/protocol/personal-connections';

import { PersonalConnectionNoticeStore }
  from '../../../../../../state/tools/personal/personal-connection-notice.store';

/** Show the next step for each app the selected assistant needs. */
@Component({
  selector: 'oc-personal-connection-notice',
  templateUrl: './personal-connection-notice.component.html',
  styleUrl: './personal-connection-notice.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalConnectionNoticeComponent implements OnDestroy
{
  /** Follow the assistant selected in the current workspace. */
  readonly assistantId = input.required<string>();
  /** Identify the conversation to resume after visiting My tools. */
  readonly conversationId = input('');
  /** Keep a draft available when the member follows a connection link. */
  readonly hasDraft = input(false);

  protected readonly reason = PersonalConnectionReason;
  protected readonly store = new PersonalConnectionNoticeStore();

  /** Follow the assistant selected in this workspace. */
  constructor()
  {
    effect(this._selectAssistant.bind(this));
  }

  /** Pass the current selection to the store when the workspace changes. */
  private _selectAssistant(): void
  {
    void this.store.select(this.assistantId());
  }

  /** Recheck the notice when the member returns from My tools. */
  @HostListener('window:focus')
  protected refresh(): void
  {
    void this.store.refresh();
  }

  /** End the visit when chat removes the notice. */
  ngOnDestroy(): void
  {
    this.store.close();
  }
}
