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
import { exceedsDirectRecipientLimit } from '../../../../../state/conversations/direct/recipients/recipient-picker.store';
import { RecipientPickerComponent } from '../recipients/recipient-picker.component';
import { WebSocketService } from '../../../../../state/connection/websocket.store';
import { ConnectionState } from '../../../../../state/connection/websocket.types';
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
import { ConversationMode } from '../../../../../state/conversations/list/conversation-list.types';
import { ConversationEvent } from '../../../../../state/conversations/conversation-event.types';
import {
  ChangeState,
} from '../../../../../state/conversations/direct/requests/chat-api.types';
import { ParticipantState } from '../../../../../state/conversations/direct/participants/participants.types';
import { SendPhase, SendState } from '../../../../../state/conversations/direct/sending/sending.types';
import { DirectViewStore } from '../../../../../state/conversations/direct/view/direct-view.store';
import { DirectFocus } from '../../../../../state/conversations/direct/view/direct-focus.types';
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
  protected readonly mode = ConversationMode;
  protected readonly events = ConversationEvent;
  protected readonly participantState = ParticipantState;
  protected readonly sendPhase = SendPhase;
  protected readonly sendState = SendState;
  protected readonly changeState = ChangeState;
  /** Show the list and transcript independently while their reads settle. */
  protected readonly readState = ReadState;
  /** Offer another assistant lookup only after the previous one failed. */
  protected readonly assistantListState = ChildAssistantState;
  /** Show retries using the same states as the connection service. */
  protected readonly connection = ConnectionState;
  /** Keep pending focus and scrolling with the current page visit. */
  protected readonly view = new DirectViewStore();
  /** Give the template the button that opened the current review. */
  protected readonly childOpener = this.view.childOpener;
  /** Create fresh state and a dedicated socket for each visit. */
  protected readonly page = new DirectPageStore(this.pageView(), inject(WebSocketService));
  private readonly composerElement = viewChild<ElementRef<HTMLElement>>('composer');
  private readonly accessHeading = viewChild<ElementRef<HTMLElement>>('accessHeading');
  private readonly participantHeading = viewChild<ElementRef<HTMLElement>>('participantHeading');
  private readonly participantOpener = viewChild<ElementRef<HTMLButtonElement>>(
    'participantOpener');
  private readonly transcript = viewChild<ElementRef<HTMLElement>>('transcript');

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
      rememberRefreshFocus: this.view.rememberRefreshFocus.bind(this.view),
      focusAfterRefresh: this.focusAfterRefresh.bind(this),
      focusComposer: this.view.focusComposer.bind(this.view),
      clearFocus: this.view.clearFocus.bind(this.view),
      focusAccess: this.view.focusAccess.bind(this.view),
      clearChildOpener: this.view.setChildOpener.bind(this.view),
      resetFollowing: this.view.resetFollowing.bind(this.view),
      followMessages: this.view.followMessages.bind(this.view),
      messageNotice: this.messageNotice.bind(this),
    };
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
    const remember = this.view.setChildOpener.bind(this.view, action);
    void this.page.childReview.open(row, this.page.list.selectedConversation()!, this.page.messages(), remember);
  }

  /** Restore focus only if the member used a refresh control. */
  private focusAfterRefresh(): void
  {
    this.view.focusAfterRefresh(Boolean(this.page.drafts.colleague()));
  }

  /** Move focus into the participant panel once the group membership is available. */
  protected async openParticipants(): Promise<void>
  {
    if (!this.page.selectedConversationId() || this.page.list.selectedConversation()?.mode !== ConversationMode.Group)
      return;
    this.view.enterParticipants();
    await this.page.participantManager.open();
    requestAnimationFrame(focusParticipantControl.bind(this, this.participantHeading));
  }

  /** Return focus only after the pending membership change has settled. */
  protected closeParticipants(): void
  {
    if (this.page.participantManager.state() === ParticipantState.Applying)
      return;
    this.page.participantManager.close();
    this.view.leaveParticipants();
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
    this.view.trackScrolling(isDirectTranscriptNearNewest(transcript));
    if (this.view.followsNewest())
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
    return this.view.followsNewest() && this.page.canReadPage()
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
    if (this.view.takeScrollRequest())
    {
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
    const target = this.view.takeFocusRequest();
    if (target === DirectFocus.Composer)
    {
      requestAnimationFrame(focusDirectComposer.bind(null, this.composerElement()?.nativeElement));
      return;
    }
    if (target === DirectFocus.Access)
    {
      const heading = this.accessHeading()?.nativeElement;
      heading?.focus();
      return;
    }
    if (target === DirectFocus.Participants)
    {
      requestAnimationFrame(focusParticipantControl.bind(this, this.participantOpener));
    }
  }

  /** Report the visible end of the transcript only while following new messages. */
  private async markReadAfterRender(): Promise<void>
  {
    const transcript = this.transcript()?.nativeElement;
    if (!transcript || !this.view.followsNewest())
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
