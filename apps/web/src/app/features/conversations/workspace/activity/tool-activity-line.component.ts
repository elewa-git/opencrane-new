/** @file Display a checked tool action and open its recorded details. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ChatIconComponent } from '../../../../elements/chat/icons/chat-icon.component';
import {
  toolActivityResult, toolActivityResultLabel, toolKind,
} from '../../../../../../state/conversations/turns/chat-state';
import { DisclosureStore } from '../../../../../../state/conversations/controls/chat-controls.store';
import { ToolStatus, type ToolActivityRecord } from '../../../../../../state/conversations/turns/chat-state.types';
import { utcDateTime } from '../../../../../../state/presentation';

const noServerName = '';

/** Keep each command preview closed until the member requests it. */
@Component({
  selector: 'oc-tool-activity-line',
  imports: [ChatIconComponent],
  templateUrl: './tool-activity-line.component.html',
  styleUrl: './tool-activity-line.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolActivityLineComponent
{
  /** Describe one tool action as recorded in the current transcript. */
  readonly record = input.required<ToolActivityRecord>();
  /** Give the workspace the button to focus when native details close. */
  readonly detailsOpened = output<HTMLElement>();
  protected readonly details = new DisclosureStore();
  protected readonly toolResult = toolActivityResult;
  protected readonly toolResultLabel = toolActivityResultLabel;
  protected readonly toolKind = toolKind;
  protected readonly toolTime = utcDateTime;

  /** Keep running and unconfirmed activity distinct from a finished call. */
  protected stateName(): string
  {
    const record = this.record();
    if (record.status === ToolStatus.Running)
      return ToolStatus.Running;
    if (record.status === ToolStatus.Unconfirmed)
      return ToolStatus.Unconfirmed;
    if (record.failed)
      return ToolStatus.Failed;
    return 'done';
  }

  /** Choose the icon that represents the reported tool result. */
  protected stateIcon(): string
  {
    if (this.record().status === ToolStatus.Running)
      return 'working';
    if (this.record().status === ToolStatus.Unconfirmed)
      return 'clock';
    if (this.record().failed)
      return ToolStatus.Failed;
    return 'done';
  }

  /** Describe the reported action or name the unsupported consent request. */
  protected lineLabel(): string
  {
    const record = this.record();
    if (record.nativeRequestId) {
      const server = record.serverName ? ` · ${record.serverName}` : noServerName;
      return `Unsupported native consent · Request ${record.nativeRequestId}${server}`;
    }
    if (record.status === ToolStatus.Running)
      return `${record.label} · Running`;
    if (record.status === ToolStatus.Unconfirmed)
      return `${record.label} · Unconfirmed`;
    if (record.status === ToolStatus.Completed)
      return `${record.label} · Completed`;
    if (record.status === ToolStatus.Failed)
      return `${record.label} · Failed`;
    if (record.status === ToolStatus.Finished)
      return `${record.label} · Finished`;
    if (record.command)
      return `${record.label} · ${record.detail}`;
    return record.label;
  }

  /** Open a consent drawer from its button or toggle inline activity details. */
  protected openDetails(event: MouseEvent): void
  {
    if (!(event.currentTarget instanceof HTMLElement)) {
      return;
    }
    if (this.record().nativeRequestId) {
      this.detailsOpened.emit(event.currentTarget);
      return;
    }
    this.details.toggle();
  }
}
