import { ChangeDetectionStrategy, Component, input, type OnInit } from '@angular/core';
import { ToolPermissionsStore } from '../../../../../../state/tools/personal/tool-permissions.store';

@Component({
  selector: 'oc-tool-permissions',
  templateUrl: './tool-permissions.component.html',
  styleUrl: './tool-permissions.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolPermissionsComponent implements OnInit
{
  readonly serverId = input.required<string>();
  protected readonly store = new ToolPermissionsStore(this.serverId);

  /** Read the saved modes when the member opens a tool’s permissions. */
  ngOnInit(): void
  {
    this.store.start();
  }
}
