import {
  afterNextRender, ChangeDetectionStrategy, ChangeDetectorRef, Component, computed, ElementRef,
  inject, signal, viewChild,
  type OnDestroy,
} from '@angular/core';
import { accountResponseSchema, type AccountResponse } from '@opencrane/protocol';
import { BrowserSession } from '../core/browser-session';
import { organisationName } from '../core/organisation-name';
import { SharedState } from '../shared-state/shared-state';
import { AccountBudget } from './account-budget';
import { ChatGptConnection } from './chatgpt-connection';
import { workspaceLink } from './pages';

type AccountState =
  | { kind: 'loading' | 'signed-out' | 'refused' | 'failed' }
  | { kind: 'ready'; details: AccountResponse };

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
  templateUrl: './account-screen.html',
  styleUrl: './account-screen.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:pagehide)': 'hideCachedAccount($event)',
    '(window:pageshow)': 'restoreCachedAccount($event)',
  },
})
export class AccountScreen implements OnDestroy {
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('accountHeading');
  private readonly session = inject(BrowserSession);
  private readonly signingOut = this.session.signedOut.subscribe(this.clearSignedOutAccount.bind(this));
  private readonly changeDetector = inject(ChangeDetectorRef);
  private request?: AbortController;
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

  /** Strip private details from the page before the browser keeps it for Back navigation. */
  protected hideCachedAccount(event: PageTransitionEvent): void {
    if (!event.persisted) return;
    this.clearAccount('loading');
    this.changeDetector.detectChanges();
  }

  /** Recheck membership before revealing an Account page kept in browser history. */
  protected restoreCachedAccount(event: PageTransitionEvent): void {
    if (event.persisted) this.startRead();
  }

  /** A policy refusal on the budget feed ends access to the account details and connections. */
  protected budgetAccessRefused(): void {
    if (this.state().kind === 'ready') this.clearAccount('refused');
  }

  /** Distinguish an expired session from a refusal that may only apply to ChatGPT. */
  protected chatGptAccessRefused(status: 401 | 403): void {
    if (this.state().kind !== 'ready') return;
    if (status === 401) {
      this.clearSignedOutAccount();
    } else {
      void this.loadAccount(true);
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
  private clearAccount(kind: 'loading' | 'signed-out' | 'refused'): void {
    this.request?.abort();
    this.state.set({ kind });
  }

  /** Clear this page when the existing browser session ends. */
  private clearSignedOutAccount(): void {
    this.clearAccount('signed-out');
  }

  /** Replace account data after the read, keeping a refused ChatGPT request from running again. */
  private async loadAccount(keepCards = false): Promise<void> {
    if (!this.session.isActive()) {
      this.clearSignedOutAccount();
      return;
    }
    this.request?.abort();
    if (!keepCards) this.state.set({ kind: 'loading' });
    const request = new AbortController();
    this.request = request;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    try {
      const result = await readAccount(signal);
      signal.throwIfAborted();
      this.state.set(result);
    } catch (error: unknown) {
      if (request.signal.aborted) return;
      console.warn('Account read failed', { cause: readFailure(error) });
      this.state.set({ kind: 'failed' });
    }
  }
}
