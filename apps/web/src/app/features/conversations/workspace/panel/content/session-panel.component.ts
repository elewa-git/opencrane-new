/** @file Show the selected session tab in the desktop panel or the phone drawer. */

import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { ChatSessionStore } from '../../../../../../../state/conversations/session/chat-session.store';
import {
  TurnState, type ToolActivityRecord,
} from '../../../../../../../state/conversations/turns/chat-state.types';
import type {
  ActivityPanelStore,
} from '../../../../../../../state/conversations/workspace/activity-panel.store';
import type {
  WorkspacePanelStore,
} from '../../../../../../../state/conversations/workspace/workspace-panel.store';
import { WorkspaceTab } from '../../../../../../../state/conversations/workspace/workspace.types';
import {
  fileName, fileType, savedScanWarning,
} from '../../../../../../../state/files/file-presentation';
import { fileUrl } from '../../../../../../../state/files/file-url';
import type {
  WorkspaceFilesStore,
} from '../../../../../../../state/files/workspace/workspace-files.store';
import { shortTime } from '../../../../../../../state/presentation';
import { PresentationState } from '../../../../../core/presentation.types';
import { DogEar } from '../../../../../elements/appearance/paper';
import { ChatIconComponent } from '../../../../../elements/chat/icons/chat-icon.component';
import { SharedStateComponent } from '../../../../../elements/status/shared-state.component';
import { LiveViewComponent } from '../../../../computers/live-view/live-view.component';
import { MemoryPanelComponent } from '../../../../memory/memory-panel.component';

/** Keep files, activity and memory tied to the conversation that owns the panel. */
@Component({
  selector: 'oc-session-panel',
  imports: [ChatIconComponent, DogEar, LiveViewComponent, MemoryPanelComponent, SharedStateComponent],
  templateUrl: './session-panel.component.html',
  styleUrl: './session-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SessionPanelComponent
{
  /** Read the selected tab and request a preview without changing workspace focus. */
  readonly panel = input.required<WorkspacePanelStore>();
  /** Use the workspace file list and its active screenshot request. */
  readonly files = input.required<WorkspaceFilesStore>();
  /** Read the saved activity list and which command details are open. */
  readonly actions = input.required<ActivityPanelStore>();
  /** Keep the live computer viewer out of a closed session. */
  readonly isClosedConversation = input.required<boolean>();
  /** Ask the workspace to open the command or locate its original action. */
  readonly activitySelected = output<ToolActivityRecord>();
  /** Ask the workspace to close the phone drawer before it moves focus to the action. */
  readonly transcriptRequested = output<string>();

  protected readonly chat = inject(ChatSessionStore);
  protected readonly tabs = WorkspaceTab;
  protected readonly notice = PresentationState;
  protected readonly turnState = TurnState;
  protected readonly type = fileType;
  protected readonly name = fileName;
  protected readonly fileUrl = fileUrl;
  protected readonly savedScanWarning = savedScanWarning;
  protected readonly time = shortTime;

  /** Show the file fallback when the browser cannot load a thumbnail. */
  protected hideBrokenThumbnail(event: Event): void
  {
    const image = event.currentTarget;
    if (!(image instanceof HTMLImageElement))
      return;
    const fallback = image.nextElementSibling;
    if (fallback instanceof HTMLElement)
      fallback.hidden = false;
    image.hidden = true;
  }
}
