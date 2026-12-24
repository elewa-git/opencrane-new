import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ChatIconComponent } from '../../../../elements/chat-icon.component';
import {
  toolActivityResult, toolActivityResultLabel, toolKind,
} from '../../../../../../state/conversations/turns/chat-state';
import { DisclosureStore } from '../../../../../../state/conversations/controls/chat-controls.store';
import type { ToolActivityRecord } from '../../../../../../state/conversations/turns/chat-state.types';
import { utcDateTime } from '../../../../../../state/presentation';

@Component({
  selector: 'oc-tool-activity-line',
  imports: [ChatIconComponent],
  templateUrl: './tool-activity-line.component.html',
  styleUrl: './tool-activity-line.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolActivityLineComponent
{
  readonly record = input.required<ToolActivityRecord>();
  readonly detailsOpened = output<HTMLElement>();
  protected readonly details = new DisclosureStore();
  protected readonly toolResult = toolActivityResult;
  protected readonly toolResultLabel = toolActivityResultLabel;
  protected readonly toolKind = toolKind;
  protected readonly toolTime = utcDateTime;

  /** Keep running and unconfirmed activity distinct from a finished call. */
  protected stateName(): string {
    const record = this.record();
    if (record.status === 'running') return 'running';
    if (record.status === 'unconfirmed') return 'unconfirmed';
    if (record.failed) return 'failed';
    return 'done';
  }

  /** Choose the icon that represents the reported tool result. */
  protected stateIcon(): string {
    if (this.record().status === 'running') return 'working';
    if (this.record().status === 'unconfirmed') return 'clock';
    if (this.record().failed) return 'failed';
    return 'done';
  }

  /** Describe the reported action or name the unsupported consent request. */
  protected lineLabel(): string {
    const record = this.record();
    if (record.nativeRequestId) {
      const server = record.serverName ? ` · ${record.serverName}` : '';
      return `Unsupported native consent · Request ${record.nativeRequestId}${server}`;
    }
    if (record.status === 'running') return `${record.label} · Running`;
    if (record.status === 'unconfirmed') return `${record.label} · Unconfirmed`;
    if (record.status === 'completed') return `${record.label} · Completed`;
    if (record.status === 'failed') return `${record.label} · Failed`;
    if (record.status === 'finished') return `${record.label} · Finished`;
    if (record.command) return `${record.label} · ${record.detail}`;
    return record.label;
  }

  /** Open a consent drawer from its button or toggle inline activity details. */
  protected openDetails(event: MouseEvent): void {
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
