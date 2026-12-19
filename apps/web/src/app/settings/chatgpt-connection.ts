import { ChangeDetectionStrategy, Component, inject, InjectionToken, input, output, signal,
  type OnDestroy, type OnInit } from '@angular/core';
import {
  CHATGPT_USAGE_MAX_AGE_SECONDS, chatGptResultSchema, currentChatGptUsage,
  type ChatGptResult, type ChatGptUsage,
} from '@opencrane/protocol';

export const openChatGpt = new InjectionToken<(url: string) => void>('ChatGPT sign-in', {
  providedIn: 'root',
  /** Provide browser navigation separately so a sign-in test can observe the destination. */
  factory: () => (url: string) => window.location.assign(url),
});

type Status = Exclude<ChatGptResult, { status: 'redirect' }>;
type Action = 'status' | 'start' | 'disconnect';

const localDateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  timeZoneName: 'shortOffset',
});

const percentageFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

/** Explain a cancelled or incomplete return while leaving account status to the server. */
function returnMessage() {
  const outcome = new URLSearchParams(window.location.search).get('chatgpt');
  if (outcome === 'cancelled') return 'You cancelled sign-in. You can try again any time.';
  if (outcome === 'needs_consent') return 'Allow access to your plan in ChatGPT to finish linking.';
  if (outcome === 'failed') return 'We couldn’t finish signing in. Please try again.';
  return '';
}

/** Wake as soon as any part of the displayed usage needs to be checked again. */
function nextUsageExpiry(usage: ChatGptUsage): number {
  let deadline = usage.checkedAt + CHATGPT_USAGE_MAX_AGE_SECONDS;
  for (const limit of usage.windows) {
    deadline = Math.min(deadline, limit.resetsAt);
  }
  for (const expiry of usage.manualResets?.expiresAt ?? []) {
    deadline = Math.min(deadline, expiry);
  }
  return deadline;
}

@Component({
  selector: 'oc-chatgpt-connection',
  templateUrl: './chatgpt-connection.html',
  styleUrl: './chatgpt-connection.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:visibilitychange)': 'updateUsage()' },
})
export class ChatGptConnection implements OnInit, OnDestroy {
  readonly returnTo = input<'spending' | 'account'>('account');
  readonly accessRefused = output<401 | 403>();
  protected readonly account = signal<Status | undefined>(undefined);
  protected readonly usage = signal<ChatGptUsage | undefined>(undefined);
  protected readonly pending = signal<Action | undefined>(undefined);
  protected readonly message = signal(returnMessage());
  protected readonly helpOpen = signal(false);
  protected readonly recoverable = signal(false);
  protected readonly confirming = signal(false);
  private readonly navigate = inject(openChatGpt);
  private readonly controller = new AbortController();
  private usageTimer: ReturnType<typeof setTimeout> | undefined;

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
    clearTimeout(this.usageTimer);
    this.controller.abort();
  }

  /** Shorten whole days and hours while preserving the provider's exact window length. */
  protected windowLabel(minutes: number): string {
    const minutesInHour = 60;
    const minutesInDay = 24 * minutesInHour;
    if (minutes % minutesInDay === 0) return `${minutes / minutesInDay}-day limit`;
    if (minutes % minutesInHour === 0) return `${minutes / minutesInHour}-hour limit`;
    return `${minutes}-minute limit`;
  }

  /** Show the same remaining percentage beside the meter and to assistive technology. */
  protected remainingLabel(percentage: number): string {
    return `${percentageFormat.format(percentage)}% remaining`;
  }

  /** Show the provider's timestamp in the browser's timezone. */
  protected localTime(seconds: number): string {
    return localDateTime.format(seconds * 1000);
  }

  /** Preserve the provider's instant in the machine-readable part of a time element. */
  protected dateTime(seconds: number): string {
    return new Date(seconds * 1000).toISOString();
  }

  /** Retire usage locally, including when a background tab becomes visible again. */
  protected updateUsage(): void {
    clearTimeout(this.usageTimer);
    this.usageTimer = undefined;
    const status = this.account();
    const usage = status?.status === 'connected' ? status.usage : undefined;
    const now = Date.now();
    const current = currentChatGptUsage(usage, Math.floor(now / 1000));
    this.usage.set(current);
    if (current) {
      const delay = nextUsageExpiry(current) * 1000 - now;
      this.usageTimer = setTimeout(this.updateUsage.bind(this), delay);
    }
  }

  /** Use the latest account response when deciding which usage to show. */
  private setAccount(status: Status): void {
    this.account.set(status);
    this.updateUsage();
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
      this.setAccount(result);
      if (action !== 'status') this.message.set('');
      if (action === 'disconnect' && result.status === 'ready') {
        this.message.set('ChatGPT disconnected from OpenCrane.');
      }
    } catch {
      if (this.controller.signal.aborted) return;
      this.recoverable.set(false);
      this.setAccount({ status: 'failed' });
      this.message.set('');
    } finally {
      this.pending.set(undefined);
    }
  }
}
