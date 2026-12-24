/** @file Display a human conversation and connect the page store to the browser. */

import {
  ChangeDetectionStrategy, Component, ElementRef, HostListener, afterEveryRender, effect, inject,
  viewChild, type OnDestroy, type OnInit,
} from '@angular/core';
import type { ChatRow } from '@opencrane/protocol';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { PaperSurface } from '../../../elements/appearance/paper';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import { NavigationMenuComponent } from '../../../elements/dialogs/menu/navigation-menu.component';
import { CloseReviewDialogComponent } from '../elements/close/close-review-dialog.component';
import { exceedsDirectRecipientLimit } from '../../../../../state/conversations/recipient-picker.store';
import { RecipientPickerComponent } from '../recipients/recipient-picker.component';
import { ConnectionState, WebSocketService } from '../../../../../state/connection/websocket.service';
import { AssistantMarkdownComponent } from '../markdown/assistant-markdown.component';
import { ChatComposerComponent } from '../elements/chat-composer.component';
import { requestedDirectConversationId, updateDirectConversationAddress } from './presentation/direct-chat-address';
import {
  directConversationTitle, directInitials, directConversationHeaderTitle, directMessageText,
  directPendingNavigationTitle, formatDirectTime, focusDirectComposer,
  isDirectTranscriptNearNewest, directReceivedMessageNotice, scrollDirectTranscript,
  directAuthorName, directIsOwnMessage, directRecipientName, groupAuthorName,
  focusParticipantControl, phoneParticipantPicker, trapDirectDialogFocus,
} from './presentation/direct-chat-display';
import { DirectPageStore } from '../../../../../state/conversations/direct/page.store';
import { ChildAssistantState } from '../../../../../state/conversations/direct/review/child-review.types';
import { ReadState } from '../../../../../state/conversations/read-state.types';
import {
  PageState, type DirectPageView,
} from '../../../../../state/conversations/direct/page.types';

/** Show direct and group messages and keep focus and scrolling with this screen. */
@Component({
  selector: 'oc-direct-chat',
  imports: [SharedStateComponent, ChatComposerComponent, PaperSurface, NavigationMenuComponent, RecipientPickerComponent,
    OverlayPanelComponent, CloseReviewDialogComponent, AssistantMarkdownComponent],
  templateUrl: './direct-chat.component.html',
  styleUrl: './direct-chat.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WebSocketService],
})
export class DirectChatComponent implements OnInit, OnDestroy
{
  /** Display only text from a saved message. */
  protected readonly directDisplayText = directMessageText;
  /** Show the saved message time in the same format across transcripts. */
  protected readonly directTime = formatDirectTime;
  /** Use initials when the sender has no picture. */
  protected readonly directAvatar = directInitials;
  /** Name a colleague or group in the conversation list. */
  protected readonly conversationTitle = directConversationTitle;
  /** Describe the current recipient or group at the top of the page. */
  protected readonly headerTitle = directConversationHeaderTitle;
  /** Explain why a pending change prevents leaving the conversation. */
  protected readonly pendingNavigationTitle = directPendingNavigationTitle;
  /** Show the stored author of a group message. */
  protected readonly groupAuthor = groupAuthorName;
  /** Distinguish messages from the member currently signed in. */
  protected readonly ownMessage = directIsOwnMessage;
  /** Identify the colleague who sent a direct message. */
  protected readonly messageAuthor = directAuthorName;
  /** Display the chosen recipient without exposing a missing name. */
  protected readonly recipientDisplayName = directRecipientName;
  /** Disable sending when a reviewed group would exceed the recipient limit. */
  protected readonly exceedsDirectRecipientLimit = exceedsDirectRecipientLimit;
  /** Keep the page and its access notice on the same set of states. */
  protected readonly visitState = PageState;
  /** Show the list and transcript independently while their reads settle. */
  protected readonly readState = ReadState;
  /** Offer another assistant lookup only after the previous one failed. */
  protected readonly assistantListState = ChildAssistantState;
  /** Show retries using the same states as the connection service. */
  protected readonly connection = ConnectionState;
  /** Keep the review button for returning focus when the dialog closes. */
  protected childOpener: HTMLButtonElement | undefined;
  /** Create fresh state and a dedicated socket for each visit. */
  protected readonly page = new DirectPageStore(this.pageView(), inject(WebSocketService));
  private focusComposerAfterRead = false;
  private readonly composerElement = viewChild<ElementRef<HTMLElement>>('composer');
  private readonly accessHeading = viewChild<ElementRef<HTMLElement>>('accessHeading');
  private readonly participantHeading = viewChild<ElementRef<HTMLElement>>('participantHeading');
  private readonly participantOpener = viewChild<ElementRef<HTMLButtonElement>>(
    'participantOpener');
  private focusAccessHeading = false;
  private refreshHadFocus = false;
  private scrollToNewest = false;
  private followNewest = true;
  private readonly transcript = viewChild<ElementRef<HTMLElement>>('transcript');
  private returnParticipantFocus = false;

  /** Run focus and scroll updates after rendering and watch for socket reconnections. */
  constructor()
  {
    afterEveryRender(this.afterRender.bind(this));
    effect(this.page.subscribeWhenConnected.bind(this.page));
  }

  /** Wait until the screen opens before starting requests. */
  ngOnInit(): void
  {
    void this.page.load();
  }

  /** Release requests and subscriptions when leaving the screen. */
  ngOnDestroy(): void
  {
    this.page.destroy();
  }

  /** Run browser actions at the point requested by the current page visit. */
  private pageView(): DirectPageView
  {
    return {
      requestedId: requestedDirectConversationId,
      showConversation: updateDirectConversationAddress,
      rememberRefreshFocus: this.rememberRefreshFocus.bind(this),
      focusAfterRefresh: this.focusAfterRefresh.bind(this),
      focusComposer: this.focusComposer.bind(this),
      clearFocus: this.clearFocus.bind(this),
      focusAccess: this.focusAccess.bind(this),
      clearChildOpener: this.setChildOpener.bind(this),
      resetFollowing: this.resetFollowing.bind(this),
      followMessages: this.followMessages.bind(this),
      messageNotice: this.messageNotice.bind(this),
    };
  }

  /** Save the refresh control's focus before the list starts loading. */
  private rememberRefreshFocus(): void
  {
    const active = document.activeElement;
    this.refreshHadFocus = Boolean(active?.classList.contains('retry-page')
      || active?.closest('.refresh-error'));
  }

  /** Focus the editor on the next render of a selected or confirmed chat. */
  private focusComposer(): void
  {
    this.focusComposerAfterRead = true;
  }

  /** Discard pending focus and scroll requests after a refusal. */
  private clearFocus(): void
  {
    this.focusComposerAfterRead = false;
    this.scrollToNewest = false;
    this.returnParticipantFocus = false;
  }

  /** Focus the access heading once the protected content has gone. */
  private focusAccess(): void
  {
    this.focusAccessHeading = true;
  }

  /** Start each new transcript at its latest message. */
  private resetFollowing(): void
  {
    this.followNewest = true;
  }

  /** Avoid scrolling away from the older messages a member is reading. */
  private followMessages(): void
  {
    this.scrollToNewest = this.followNewest;
  }

  /** Announce a message from another person using the names on this screen. */
  private messageNotice(row: ChatRow): string | undefined
  {
    return directReceivedMessageNotice(row, this.page.currentMemberId,
      this.page.list.selectedConversation(), this.page.drafts.colleague(), this.page.people.known());
  }

  /** Capture the actual opener only when the selected message can enter review. */
  protected openChild(row: ChatRow, action: EventTarget | null): void
  {
    if (!(action instanceof HTMLButtonElement))
      return;
    const remember = this.setChildOpener.bind(this, action);
    void this.page.childReview.open(row, this.page.list.selectedConversation()!, this.page.messages(), remember);
  }

  /** Return focus to the same button and forget it when the session changes. */
  private setChildOpener(button?: HTMLButtonElement): void
  {
    this.childOpener = button;
  }

  /** Restore focus only if the member had used a refresh control. */
  private focusAfterRefresh(): void
  {
    if (!this.refreshHadFocus)
      return;
    this.refreshHadFocus = false;
    this.focusComposerAfterRead = Boolean(this.page.drafts.colleague());
    if (!this.page.drafts.colleague())
      this.focusAccessHeading = true;
  }

  /** Move focus into the participant panel once the group membership is available. */
  protected async openParticipants(): Promise<void>
  {
    if (!this.page.selectedConversationId() || this.page.list.selectedConversation()?.mode !== 'group')
      return;
    this.returnParticipantFocus = false;
    this.focusComposerAfterRead = false;
    await this.page.participantManager.open();
    requestAnimationFrame(focusParticipantControl.bind(this, this.participantHeading));
  }

  /** Return focus only after the pending membership change has settled. */
  protected closeParticipants(): void
  {
    if (this.page.participantManager.state() === 'applying')
      return;
    this.page.participantManager.close();
    this.returnParticipantFocus = true;
  }

  /** Accept search text only from the participant input. */
  protected editParticipantQuery(event: Event): void
  {
    const input = event.target;
    if (input instanceof HTMLInputElement)
      this.page.participantManager.setQuery(input.value);
  }

  /** Use a modal participant picker when the screen is narrow. */
  protected readonly phoneParticipantPicker = phoneParticipantPicker;

  /** Keep keyboard navigation inside the modal picker. */
  protected readonly trapParticipantFocus = trapDirectDialogFocus;

  /** Follow new messages only while the member stays near the latest row. */
  protected transcriptScrolled(): void
  {
    const transcript = this.transcript()?.nativeElement;
    if (!transcript)
      return;
    this.followNewest = isDirectTranscriptNearNewest(transcript);
    if (this.followNewest)
      void this.markReadAfterRender();
  }

  /** Keep the member on this page while their change is unresolved. */
  protected protectPendingNavigation(event: MouseEvent): void
  {
    if (this.page.pendingNavigationBlocked())
      event.preventDefault();
  }

  /** Do not scroll a different conversation after a delayed render. */
  private shouldFollowTranscript(conversationId: string): boolean
  {
    return this.followNewest && this.page.canReadPage()
      && conversationId === this.page.selectedConversationId();
  }

  /** Restore focus and scroll position only after Angular updates the transcript and panel. */
  private afterRender(): void
  {
    if (this.page.pageState() === PageState.AccessChanged)
    {
      const transcript = this.transcript()?.nativeElement;
      if (transcript)
        transcript.scrollTop = 0;
    }
    if (this.scrollToNewest)
    {
      this.scrollToNewest = false;
      const transcript = this.transcript()?.nativeElement;
      const conversationId = this.page.selectedConversationId();
      const shouldScroll = this.shouldFollowTranscript.bind(this, conversationId);
      if (transcript)
      {
        const scrolling = scrollDirectTranscript(transcript, shouldScroll);
        void scrolling.then(this.markReadAfterRender.bind(this));
      }
    }
    else
    {
      void this.markReadAfterRender();
    }
    if (this.focusComposerAfterRead)
    {
      this.focusComposerAfterRead = false;
      requestAnimationFrame(focusDirectComposer.bind(null, this.composerElement()?.nativeElement));
      return;
    }
    if (this.focusAccessHeading)
    {
      this.focusAccessHeading = false;
      this.accessHeading()?.nativeElement.focus();
      return;
    }
    if (this.returnParticipantFocus)
    {
      this.returnParticipantFocus = false;
      requestAnimationFrame(focusParticipantControl.bind(this, this.participantOpener));
    }
  }

  /** Report the visible end of the transcript only while following new messages. */
  private async markReadAfterRender(): Promise<void>
  {
    const transcript = this.transcript()?.nativeElement;
    if (!transcript || !this.followNewest)
      return;
    const nearNewest = isDirectTranscriptNearNewest(transcript);
    await this.page.rendered(document.visibilityState === 'visible', nearNewest);
  }

  /** Check again when a background tab becomes visible. */
  @HostListener('document:visibilitychange')
  protected visibilityChanged(): void
  {
    if (document.visibilityState === 'visible')
      void this.markReadAfterRender();
  }
}
