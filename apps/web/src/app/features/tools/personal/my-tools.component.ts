/** @file Present personal tool connections and open the app selected from chat. */

import { afterNextRender, ChangeDetectionStrategy, Component, ElementRef, inject, Injector, input, viewChild, type OnDestroy, type OnInit } from '@angular/core';
import type { MyTool } from '@opencrane/protocol/personal-connections';
import { MyToolsStore } from '../../../../../state/tools/personal/my-tools.store';
import { ToolListState } from '../../../../../state/tools/personal/my-tools.types';
import { AddonRequestsComponent } from '../elements/requests/addon-requests.component';
import { AppLogoComponent } from '../elements/app-logo.component';
import { ToolPermissionsComponent } from './permissions/tool-permissions.component';
import { ToolConnectionsComponent } from './connections/tool-connections.component';

/** Show the member's apps and move focus between search results and a new request. */
@Component({
  selector: 'oc-my-tools',
  imports: [AppLogoComponent, ToolConnectionsComponent, AddonRequestsComponent, ToolPermissionsComponent],
  templateUrl: './my-tools.component.html',
  styleUrl: './my-tools.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyToolsComponent implements OnInit, OnDestroy
{
  /** Open the app named in a chat link when it is available. */
  readonly serverId = input('');
  /** Allow an app shortcut to prefill the existing request form. */
  protected readonly requests = viewChild(AddonRequestsComponent);
  /** Schedule focus only after the filtered list has rendered. */
  private readonly injector = inject(Injector);
  /** Move to the first visible result after a shortcut is used. */
  private readonly firstMatch = viewChild<ElementRef<HTMLHeadingElement>>('match');
  /** Match the same list states as the catalogue store. */
  protected readonly ToolListState = ToolListState;
  /** Discard the search and any cached rows on navigation. */
  protected readonly store = new MyToolsStore(this.serverId);
  /** Describe the tool status separately from setup and sign-in. */
  protected readonly statusLabels: Record<MyTool['status'], string> = {
    ready: 'Ready for you',
    needs_account: 'Needs your account',
    unavailable: 'Not available to you',
  };

  /** Start the request once the initial server name can be read. */
  ngOnInit(): void
  {
    this.store.start();
  }

  /** Cancel requests for the page being closed. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Take the member to an available match or prefill a request for a missing app. */
  protected chooseApp(name: string, found: boolean): void
  {
    if (found)
    {
      this.store.searchChanged(name);
      afterNextRender(this.focusFirstMatch.bind(this), { injector: this.injector });
    } else {
      this.requests()?.prepareRequest(name);
    }
  }

  /** Move focus to the first rendered match so keyboard users can continue from the results. */
  private focusFirstMatch(): void
  {
    const heading = this.firstMatch()?.nativeElement;
    heading?.focus();
    heading?.scrollIntoView?.({ block: 'center' });
  }
}
