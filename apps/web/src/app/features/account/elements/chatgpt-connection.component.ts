import { PlanUsage } from './plan-usage.component';
import { currentPlanUsage } from '../../../../../state/account/current-plan-usage';
import { ChangeDetectionStrategy, Component, inject, InjectionToken, input, output, signal,
  type OnDestroy, type OnInit } from '@angular/core';
import {
  chatGptResultSchema,
  type ChatGptResult, type ChatGptUsage,
} from '@opencrane/protocol';

export const openChatGpt = new InjectionToken<(url: string) => void>('ChatGPT sign-in', {
  providedIn: 'root',
  /** Provide browser navigation separately so a sign-in test can observe the destination. */
  factory: () => (url: string) => window.location.assign(url),
});

type Status = Exclude<ChatGptResult, { status: 'redirect' }>;
type Action = 'status' | 'start' | 'disconnect';

/** Explain a cancelled or incomplete return while leaving account status to the server. */
function returnMessage() {
  const outcome = new URLSearchParams(window.location.search).get('chatgpt');
  if (outcome === 'cancelled') return 'You cancelled sign-in. You can try again any time.';
  if (outcome === 'needs_consent') return 'Allow access to your plan in ChatGPT to finish linking.';
  if (outcome === 'failed') return 'We couldn’t finish signing in. Please try again.';
  return '';
}

@Component({
  selector: 'oc-chatgpt-connection',
  imports: [PlanUsage],
  templateUrl: './chatgpt-connection.component.html',
  styleUrl: './chatgpt-connection.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatGptConnection implements OnInit, OnDestroy {
  readonly returnTo = input<'spending' | 'account'>('account');
  readonly accessRefused = output<401 | 403>();
  protected readonly account = signal<Status | undefined>(undefined);
  protected readonly usage = currentPlanUsage(this.accountUsage.bind(this));
  protected readonly pending = signal<Action | undefined>(undefined);
  protected readonly message = signal(returnMessage());
  protected readonly helpOpen = signal(false);
  protected readonly recoverable = signal(false);
  protected readonly confirming = signal(false);
  private readonly navigate = inject(openChatGpt);
  private readonly controller = new AbortController();

  /** Read the member’s actual plan status on first load and after returning from sign-in. */
  ngOnInit(): void {
    this.refresh();
  }

  /** Preserve an open disconnect confirmation while the surrounding page refreshes. */
  refresh(): void {
    if (!this.confirming()) void this.request('status');
  }

  /** Stop showing usage and cancel account requests when the member leaves this view. */
  ngOnDestroy(): void {
    this.controller.abort();
  }

  /** Use only the connected account's most recent reading. */
  private accountUsage(): ChatGptUsage | undefined {
    const account = this.account();
    if (account?.status === 'connected') return account.usage;
    return undefined;
  }

  /** Allow only one personal plan action at a time and follow a redirect only to start sign-in. */
  protected async request(action: Action): Promise<void> {
    if (this.pending()) return;
    this.pending.set(action);
    this.confirming.set(false);
    const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(20_000)]);
    try {
      const response = await fetch('/api/me/chatgpt', {
        cache: 'no-store', signal, redirect: 'error',
        ...(action === 'status' ? {} : {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify(action === 'start' ? { action, returnTo: this.returnTo() } : { action }),
        }),
      });
      signal.throwIfAborted();
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          this.accessRefused.emit(response.status);
        }
        throw new Error('Account unavailable');
      }
      const body: unknown = await response.json();
      const result = chatGptResultSchema.parse(body);
      signal.throwIfAborted();
      if (result.status === 'redirect') {
        if (action !== 'start') throw new Error('Unexpected redirect');
        this.navigate(result.url);
        return;
      }
      this.recoverable.set(result.status === 'failed' && action === 'status');
      this.account.set(result);
      if (action !== 'status') this.message.set('');
      if (action === 'disconnect' && result.status === 'ready') {
        this.message.set('ChatGPT disconnected from OpenCrane.');
      }
    } catch {
      if (this.controller.signal.aborted) return;
      this.recoverable.set(false);
      this.account.set({ status: 'failed' });
      this.message.set('');
    } finally {
      this.pending.set(undefined);
    }
  }
}
