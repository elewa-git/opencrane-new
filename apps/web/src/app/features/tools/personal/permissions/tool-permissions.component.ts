/** @file Let a member review and tighten the organisation’s rules for a tool. */

import { ChangeDetectionStrategy, Component, input, type OnInit } from '@angular/core';
import { ToolMode } from '../../../../../../state/tools/policy/tool-policy-choices';
import { ToolPermissionsStore } from '../../../../../../state/tools/personal/tool-permissions.store';

/** Show the saved personal choice and send changes to the permissions store. */
@Component({
  selector: 'oc-tool-permissions',
  templateUrl: './tool-permissions.component.html',
  styleUrl: './tool-permissions.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolPermissionsComponent implements OnInit
{
  protected readonly ToolMode = ToolMode;

  /** Identify the integration whose personal permissions to display. */
  readonly serverId = input.required<string>();
  protected readonly inheritedLabel = 'Organisation default';
  protected readonly store = new ToolPermissionsStore(this.serverId);

  /** Read the saved modes when the member opens a tool’s permissions. */
  ngOnInit(): void
  {
    this.store.start();
  }
}
