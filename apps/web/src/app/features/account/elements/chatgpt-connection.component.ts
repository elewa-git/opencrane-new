import {
  ChangeDetectionStrategy, Component, inject, InjectionToken, input, output, type OnDestroy, type OnInit,
} from '@angular/core';
import { ChatGptConnectionStore } from '../../../../../state/account/chatgpt-connection.store';
import type { ReturnPage } from '../../../../../state/account/chatgpt-connection.types';
import { PlanUsage } from './plan-usage.component';

export const openChatGpt = new InjectionToken<(url: string) => void>('ChatGPT sign-in', {
  providedIn: 'root',
  /** Provide browser navigation separately so a sign-in test can observe the destination. */
  factory: () => (url: string) => window.location.assign(url),
});

@Component({
  selector: 'oc-chatgpt-connection',
  imports: [PlanUsage],
  templateUrl: './chatgpt-connection.component.html',
  styleUrl: './chatgpt-connection.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatGptConnection implements OnInit, OnDestroy
{
  readonly returnTo = input<ReturnPage>('account');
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
