/** @file Offer the current member a way to link or disconnect a ChatGPT plan. */

import {
  ChangeDetectionStrategy, Component, inject, InjectionToken, input, output, type OnDestroy, type OnInit,
} from '@angular/core';
import { ChatGptConnectionStore } from '../../../../../../state/account/plan/chatgpt-connection.store';
import {
  Action, PlanStatus, ReturnPage,
} from '../../../../../../state/account/plan/chatgpt-connection.types';
import { PlanUsageComponent } from '../usage/plan-usage.component';

/** Let the browser open the address checked by Protocol. */
function navigate(url: string): void
{
  window.location.assign(url);
}

/** Provide the browser action separately so tests can observe the checked address. */
function provideNavigation(): typeof navigate
{
  return navigate;
}

/** Open the checked consent address or let a test observe where the member would go. */
export const openChatGpt = new InjectionToken<(url: string) => void>('ChatGPT sign-in', {
  providedIn: 'root',
  factory: provideNavigation,
});

/** Display the saved link and ask the store to check any change. */
@Component({
  selector: 'oc-chatgpt-connection',
  imports: [PlanUsageComponent],
  templateUrl: './chatgpt-connection.component.html',
  styleUrl: './chatgpt-connection.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatGptConnectionComponent implements OnInit, OnDestroy
{
  protected readonly actions = Action;
  protected readonly statuses = PlanStatus;
  /** Reopen the card on the page that started consent. */
  readonly returnTo = input<ReturnPage>(ReturnPage.Account);
  /** Tell the page whether the session expired or access was denied. */
  readonly accessRefused = output<401 | 403>();
  protected readonly store = new ChatGptConnectionStore(
    this.returnTo, inject(openChatGpt), this.accessRefused.emit.bind(this.accessRefused),
  );

  /** Read the member’s actual plan status on first load and after returning from sign-in. */
  ngOnInit(): void
  {
    this.refresh();
  }

  /** Let Spending check both plan and organisation connections together. */
  refresh(): void
  {
    this.store.refresh();
  }

  /** Cancel a pending plan request when the member leaves. */
  ngOnDestroy(): void
  {
    this.store.close();
  }
}
