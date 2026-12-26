/** @file Keep pending focus and scroll requests with one visit to direct chat. */

import { signal } from '@angular/core';
import { DirectFocus } from './direct-focus.types';

/** Hold browser requests until Angular has rendered their destinations. */
export class DirectViewStore
{
  private focusComposerAfterRead = false;
  private focusAccessHeading = false;
  private refreshHadFocus = false;
  private scrollToNewest = false;
  private followNewest = true;
  private returnParticipantFocus = false;
  private readonly opener = signal<HTMLButtonElement | undefined>(undefined);

  /** Return keyboard focus to the button that opened the assistant review. */
  readonly childOpener = this.opener.asReadonly();

  /** Save the refresh control's focus before the list starts loading. */
  rememberRefreshFocus(): void
  {
    const active = document.activeElement;
    this.refreshHadFocus = Boolean(active?.classList.contains('retry-page')
      || active?.closest('.refresh-error'));
  }

  /** Focus the editor on the next render of a selected or confirmed chat. */
  focusComposer(): void
  {
    this.focusComposerAfterRead = true;
  }

  /** Discard pending focus and scroll requests after a refusal. */
  clearFocus(): void
  {
    this.focusComposerAfterRead = false;
    this.scrollToNewest = false;
    this.returnParticipantFocus = false;
  }

  /** Focus the access heading once the protected content has gone. */
  focusAccess(): void
  {
    this.focusAccessHeading = true;
  }

  /** Start each new transcript at its latest message. */
  resetFollowing(): void
  {
    this.followNewest = true;
  }

  /** Avoid scrolling away from the older messages a member is reading. */
  followMessages(): void
  {
    this.scrollToNewest = this.followNewest;
  }

  /** Remember the review button and forget it when the conversation changes. */
  setChildOpener(button?: HTMLButtonElement): void
  {
    this.opener.set(button);
  }

  /** Restore focus only when the member was using the refresh control. */
  focusAfterRefresh(hasColleague: boolean): void
  {
    if (!this.refreshHadFocus)
      return;
    this.refreshHadFocus = false;
    this.focusComposerAfterRead = hasColleague;
    if (!hasColleague)
      this.focusAccessHeading = true;
  }

  /** Keep a pending composer request from stealing focus from the participant list. */
  enterParticipants(): void
  {
    this.returnParticipantFocus = false;
    this.focusComposerAfterRead = false;
  }

  /** Ask to return to the list button after the panel closes. */
  leaveParticipants(): void
  {
    this.returnParticipantFocus = true;
  }

  /** Pause automatic scrolling when the member moves up to read older messages. */
  trackScrolling(nearNewest: boolean): void
  {
    this.followNewest = nearNewest;
  }

  /** Allow new messages to count as read only while the member follows the end. */
  followsNewest(): boolean
  {
    return this.followNewest;
  }

  /** Handle a new message once, even if Angular renders the same chat again. */
  takeScrollRequest(): boolean
  {
    const requested = this.scrollToNewest;
    this.scrollToNewest = false;
    return requested;
  }

  /** Take one request and keep lower priority requests for a later render. */
  takeFocusRequest(): DirectFocus | undefined
  {
    if (this.focusComposerAfterRead)
    {
      this.focusComposerAfterRead = false;
      return DirectFocus.Composer;
    }
    if (this.focusAccessHeading)
    {
      this.focusAccessHeading = false;
      return DirectFocus.Access;
    }
    if (this.returnParticipantFocus)
    {
      this.returnParticipantFocus = false;
      return DirectFocus.Participants;
    }
    return undefined;
  }
}
