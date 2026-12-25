/** @file Present the rules an administrator can set for an integration. */

import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, inject, input, type OnDestroy, type OnInit,
} from '@angular/core';
import { ToolPolicyState, type PolicyTool } from '../../../../../../state/tools/policy/tool-policy.types';
import { ToolPolicyStore } from '../../../../../../state/tools/policy/tool-policy.store';
import { TOOL_MODE_OPTIONS, ToolMode, modeWords } from '../../../../../../state/tools/policy/tool-policy-choices';
import { PresentationState } from '../../../../core/presentation.types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { AddFlowStepsComponent } from '../../elements/steps/add-flow-steps.component';
import { IntegrationsAccessLostComponent } from '../../elements/integrations-access-lost.component';
import { IntegrationDetailComponent } from '../../integrations/details/integration-detail.component';
import { ToolAudienceComponent } from '../tool-audience.component';

/** Connect each rule to its explanation and restore focus after a save or refusal. */
@Component({
  selector: 'oc-tool-policy',
  imports: [
    SharedStateComponent, IntegrationsAccessLostComponent, AddFlowStepsComponent,
    IntegrationDetailComponent, ToolAudienceComponent,
  ],
  templateUrl: './tool-policy.component.html',
  styleUrl: './tool-policy.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolPolicyComponent implements OnInit, OnDestroy
{
  protected readonly noToolName = '';
  protected readonly ToolMode = ToolMode;
  protected readonly ToolPolicyState = ToolPolicyState;
  protected readonly PresentationState = PresentationState;

  private readonly document = inject(DOCUMENT);
  /** Identify the integration whose current rules the page should load. */
  readonly serverId = input.required<string>();
  protected readonly modeOptions = TOOL_MODE_OPTIONS;

  /** Focus the current tool status when it is available. */
  private focusToolStatusRegion(): void
  {
    const statusRegion = this.document.querySelector<HTMLElement>('#tool-status');
    statusRegion?.focus();
  }

  /** Focus the button for checking the outstanding change. */
  private focusCheckStatusAction(): void
  {
    const action = this.document.querySelector<HTMLButtonElement>(
      '.tool-policy > .notice-actions .state-action',
    );
    action?.focus();
  }

  /** Focus the refusal after it replaces the editable rules. */
  private focusAccessHeading(): void
  {
    const heading = this.document.querySelector<HTMLElement>('#integration-access-heading');
    heading?.focus();
  }

  protected readonly store = new ToolPolicyStore(this.serverId, {
    status: this.focusToolStatusRegion.bind(this),
    action: this.focusCheckStatusAction.bind(this),
    access: this.focusAccessHeading.bind(this),
  });

  /** Open this server’s current rules and recover any review in progress. */
  ngOnInit(): void
  {
    this.store.start();
  }

  /** Cancel requests that can no longer update this page. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Connect a tool to its explanation using a safe HTML identifier. */
  protected toolDescriptionId(tool: PolicyTool): string
  {
    return `tool-unreviewed-${encodeURIComponent(tool.name)}`;
  }

  /** Name the affected tool on its save button. */
  protected saveLabel(tool: PolicyTool): string
  {
    return `Save mode for ${tool.name}`;
  }

  /** Describe the suggested choice separately from the saved mode. */
  protected suggestion(tool: PolicyTool): string
  {
    const suggestedMode = modeWords(tool.suggestion === ToolMode.allow ? ToolMode.allow : ToolMode.ask);
    return `Suggested: ${suggestedMode}. Suggestions do not grant access.`;
  }
}
