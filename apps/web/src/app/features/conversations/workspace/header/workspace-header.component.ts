/** @file Keep the active session title and actions together at the top of the workspace. */

import {
  ChangeDetectionStrategy, Component, type ElementRef, inject, input, viewChild,
} from '@angular/core';
import type { CloseReviewStore } from '../../../../../../state/conversations/controls/close-review.store';
import { ChatSessionStore } from '../../../../../../state/conversations/session/chat-session.store';
import { TurnState } from '../../../../../../state/conversations/turns/chat-state.types';
import type {
  WorkspacePanelStore,
} from '../../../../../../state/conversations/workspace/workspace-panel.store';
import { ChatIcon } from '../../../../elements/chat/icons/chat-icon.types';
import { ChatIconComponent } from '../../../../elements/chat/icons/chat-icon.component';
import {
  CloseReviewDialogComponent,
} from '../../elements/close/close-review-dialog.component';

/** Show the current session, its approval status and the controls for both side panels. */
@Component({
  selector: 'header[ocWorkspaceHeader]',
  imports: [ChatIconComponent, CloseReviewDialogComponent],
  templateUrl: './workspace-header.component.html',
  styleUrl: './workspace-header.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceHeaderComponent
{
  /** Display the safe title chosen by the workspace after checking access. */
  readonly title = input.required<string>();
  /** Show a read-only session as soon as the workspace sees a closure. */
  readonly isClosedConversation = input.required<boolean>();
  /** Ask the existing close review for confirmation before the conversation is closed. */
  readonly closeReview = input.required<CloseReviewStore>();
  /** Let the workspace remember which menu or panel the member opened. */
  readonly panel = input.required<WorkspacePanelStore>();
  /** Restore keyboard focus to this button when the phone menu closes. */
  readonly navigationOpener = viewChild<ElementRef<HTMLButtonElement>>('navigationOpener');

  protected readonly chat = inject(ChatSessionStore);
  protected readonly icons = ChatIcon;
  protected readonly turnState = TurnState;
}
