/** @file Present the source choices and return keyboard focus after a registration check. */
import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, type OnInit } from '@angular/core';
import { McpInstallStore } from '../../../../../../state/tools/installation/mcp-install.store';
import {
  InstallPhase, InstallSource,
} from '../../../../../../state/tools/installation/installation.types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { AddFlowStepsComponent } from '../../elements/steps/add-flow-steps.component';
import { IntegrationsAccessLostComponent } from '../../elements/integrations-access-lost.component';
import { HostedInstallComponent } from '../hosted/hosted-install.component';
import { RegistrySearchComponent } from '../registry/registry-search.component';

/** Connect the installation forms to the current draft and discovery results. */
@Component({
  selector: 'oc-mcp-install',
  imports: [
    SharedStateComponent, RegistrySearchComponent, IntegrationsAccessLostComponent,
    AddFlowStepsComponent, HostedInstallComponent,
  ],
  templateUrl: './mcp-install.component.html',
  styleUrl: './mcp-install.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class McpInstallComponent implements OnInit
{
  private readonly document = inject(DOCUMENT);
  protected readonly phase = InstallPhase;
  protected readonly source = InstallSource;
  /** Keep unreviewed tools visibly blocked until the admin publishes a policy. */
  protected readonly blocked = 'blocked';
  protected readonly toolGroups = [true, false];

  /** Check any saved registration before showing a new source choice. */
  ngOnInit(): void
  {
    this.store.start();
  }

  /** Prevent a browser navigation when the person submits the address. */
  protected async submit(event: Event): Promise<void>
  {
    event.preventDefault();
    await this.store.submit();
  }

  /** Bring the registration result into keyboard focus. */
  private focusMcpStatus(): void
  {
    const heading = this.document.querySelector<HTMLElement>('#add-heading');
    heading?.focus();
  }

  /** Return focus to the address when the form is ready. */
  private focusAddress(): void
  {
    const address = this.document.querySelector<HTMLInputElement>('#remote-url');
    address?.focus();
  }

  /** Bring the access refusal into focus after the form closes. */
  private focusAccessHeading(): void
  {
    const heading = this.document.querySelector<HTMLElement>('#integration-access-heading');
    heading?.focus();
  }

  protected readonly store = new McpInstallStore({
    address: this.focusAddress.bind(this),
    status: this.focusMcpStatus.bind(this),
    access: this.focusAccessHeading.bind(this),
  });
}
