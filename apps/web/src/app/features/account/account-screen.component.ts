import {
  afterNextRender, ChangeDetectionStrategy, ChangeDetectorRef, Component, computed, ElementRef,
  inject, signal, viewChild,
  type OnDestroy,
} from '@angular/core';
import { accountResponseSchema, type AccountResponse } from '@opencrane/protocol';
import { BrowserSession } from '../../../../state/identity/browser-session';
import { organisationName } from '../../core/organisation-name';
import { SharedState } from '../../shared-state/shared-state';
import { AccountBudget } from './elements/account-budget.component';
import { ChatGptConnection } from './elements/chatgpt-connection.component';
import { workspaceLink } from '../../../../state/navigation/personal-pages';

type AccountState =
  | { kind: 'loading' | 'signed-out' | 'refused' | 'failed' }
  | { kind: 'ready'; details: AccountResponse };

type AccountRead = 'open' | 'chatgpt-refused' | 'budget-refused';

const accountMessages = {
  loading: 'Checking your account',
  'signed-out': 'Your session expired',
  refused: 'You cannot access this account',
  failed: "Couldn't load your account",
  ready: 'Account details loaded',
} satisfies Record<AccountState['kind'], string>;

const roleLabels = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
} satisfies Record<AccountResponse['role'], string>;

/** Use a neutral label when a sign-in claim or the configured organisation name is absent. */
function displayValue(value: string | null): string {
  return value?.trim() || 'Not provided';
}

/** Read the current account without following redirects or accepting an unrecognised reply. */
async function readAccount(signal: AbortSignal): Promise<AccountState> {
  const response = await fetch('/api/account', { cache: 'no-store', redirect: 'error', signal });
  signal.throwIfAborted();
  if (response.status === 401) return { kind: 'signed-out' };
  if (response.status === 403) return { kind: 'refused' };
  if (!response.ok) {
    console.warn('Account read failed', { cause: 'http', status: response.status });
    return { kind: 'failed' };
  }
  const body: unknown = await response.json();
  signal.throwIfAborted();
  const result = accountResponseSchema.safeParse(body);
  if (!result.success) {
    console.warn('Account read failed', { cause: 'invalid-account' });
    return { kind: 'failed' };
  }
  return { kind: 'ready', details: result.data };
}

/** Keep diagnostics useful without logging identity fields or a response body. */
function readFailure(error: unknown): string {
  if (error instanceof SyntaxError) return 'invalid-json';
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'timeout';
  return 'request';
}

@Component({
  selector: 'oc-account-screen',
  imports: [SharedState, AccountBudget, ChatGptConnection],
  templateUrl: './account-screen.component.html',
  styleUrl: './account-screen.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:visibilitychange)': 'updatePageVisibility()',
    '(window:pagehide)': 'updatePageVisibility($event)',
    '(window:pageshow)': 'updatePageVisibility($event)',
  },
})
export class AccountScreen implements OnDestroy {
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('accountHeading');
  private readonly session = inject(BrowserSession);
  private readonly signingOut = this.session.signedOut.subscribe(this.clearSignedOutAccount.bind(this));
  private readonly changeDetector = inject(ChangeDetectorRef);
  private request?: AbortController;
  private pageHidden = document.visibilityState === 'hidden';
  protected readonly state = signal<AccountState>({ kind: 'loading' });
  protected readonly message = computed(this.stateMessage.bind(this));
  protected readonly orgName = displayValue(organisationName());
  protected readonly roleLabels = roleLabels;
  protected readonly displayValue = displayValue;
  protected readonly workspace = workspaceLink();

  /** Start the private account read when the browser opens this page. */
  constructor() {
    if (!this.session.isActive()) this.clearSignedOutAccount();
    afterNextRender(this.startRead.bind(this));
  }

  /** Stop a pending read when the page closes so a late reply cannot restore details. */
  ngOnDestroy(): void {
    this.signingOut.unsubscribe();
    this.request?.abort();
  }

  /** Replace the removed retry button with a stable focus target after checking again. */
  protected async retryAccount(): Promise<void> {
    if (this.state().kind !== 'failed') return;
    await this.loadAccount();
    this.heading()?.nativeElement.focus();
  }

  /** Drop private details on hide and require a new account read when the page returns. */
  protected updatePageVisibility(event?: PageTransitionEvent): void {
    if (event && !event.persisted) return;
    const hidden = event?.type === 'pagehide' || document.visibilityState === 'hidden';
    if (hidden === this.pageHidden) return;
    this.pageHidden = hidden;
    if (hidden) {
      this.clearAccount('loading');
      // The browser can freeze a cached page before Angular runs change detection.
      this.changeDetector.detectChanges();
    } else {
      this.startRead();
    }
  }

  /** Clear details on a socket refusal and check whether the session or membership ended. */
  protected budgetAccessRefused(): void {
    if (this.state().kind === 'ready') void this.loadAccount('budget-refused');
  }

  /** Distinguish an expired session from a refusal that may only apply to ChatGPT. */
  protected chatGptAccessRefused(status: 401 | 403): void {
    if (this.state().kind !== 'ready') return;
    if (status === 401) {
      this.clearSignedOutAccount();
    } else {
      void this.loadAccount('chatgpt-refused');
    }
  }

  /** Announce only the state of the read, keeping private details out of the live region. */
  private stateMessage(): string {
    return accountMessages[this.state().kind];
  }

  /** Start the initial read. Loading failures are presented by the page. */
  private startRead(): void {
    void this.loadAccount();
  }

  /** Drop displayed details and cancel any read that could put them back. */
  private clearAccount(kind: 'loading' | 'signed-out'): void {
    this.request?.abort();
    this.state.set({ kind });
  }

  /** Clear this page when the existing browser session ends. */
  private clearSignedOutAccount(): void {
    this.clearAccount('signed-out');
  }

  /** Read fresh details and keep a refused card from making the same request automatically. */
  private async loadAccount(purpose: AccountRead = 'open'): Promise<void> {
    if (this.pageHidden) return;
    if (!this.session.isActive()) {
      this.clearSignedOutAccount();
      return;
    }
    this.request?.abort();
    if (purpose !== 'chatgpt-refused') this.state.set({ kind: 'loading' });
    if (purpose === 'budget-refused') this.changeDetector.detectChanges();
    const request = new AbortController();
    this.request = request;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    try {
      const result = await readAccount(signal);
      signal.throwIfAborted();
      if (purpose === 'budget-refused' && result.kind === 'ready') {
        this.state.set({ kind: 'failed' });
      } else {
        this.state.set(result);
      }
    } catch (error: unknown) {
      if (request.signal.aborted) return;
      console.warn('Account read failed', { cause: readFailure(error) });
      this.state.set({ kind: 'failed' });
    }
  }
}
