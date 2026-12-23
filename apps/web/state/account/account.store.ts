import { afterNextRender, computed, inject, signal } from '@angular/core';
import { accountResponseSchema } from '@opencrane/protocol';
import { BrowserSession } from '../identity/browser-session';
import type { AccountRead, AccountState } from './account.types';

const accountMessages = {
  loading: 'Checking your account',
  'signed-out': 'Your session expired',
  refused: 'You cannot access this account',
  failed: "Couldn't load your account",
  ready: 'Account details loaded',
} satisfies Record<AccountState['kind'], string>;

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
  const result = accountResponseSchema.safeParse(await response.json());
  signal.throwIfAborted();
  if (!result.success) {
    console.warn('Account read failed', { cause: 'invalid-account' });
    return { kind: 'failed' };
  }
  return { kind: 'ready', details: result.data };
}

/** Bind private account details and refusal checks to one visit. */
export class AccountStore
{
  private readonly session = inject(BrowserSession);
  private readonly signingOut = this.session.signedOut.subscribe(this.clearSignedOutAccount.bind(this));
  private readonly render: () => void;
  private request?: AbortController;
  private pageHidden = document.visibilityState === 'hidden';
  private readonly stateValue = signal<AccountState>({ kind: 'loading' });
  readonly state = this.stateValue.asReadonly();
  readonly message = computed(this.stateMessage.bind(this));

  /** Start the private account read when the browser opens this page. */
  constructor(render: () => void)
  {
    this.render = render;
    if (!this.session.isActive()) this.clearSignedOutAccount();
    afterNextRender(this.startRead.bind(this));
  }

  /** Stop a pending read when the page closes so a late reply cannot restore details. */
  close(): void {
    this.signingOut.unsubscribe();
    this.request?.abort();
  }

  /** Replace the removed retry button with a stable focus target after checking again. */
  async retryAccount(focusHeading: () => void): Promise<void>
  {
    if (this.state().kind !== 'failed') return;
    await this.loadAccount();
    focusHeading();
  }

  /** Drop private details on hide and require a new account read when the page returns. */
  updatePageVisibility(event?: PageTransitionEvent): void {
    if (event && !event.persisted) return;
    const hidden = event?.type === 'pagehide' || document.visibilityState === 'hidden';
    if (hidden === this.pageHidden) return;
    this.pageHidden = hidden;
    if (hidden) {
      this.clearAccount('loading');
      // The browser can freeze a cached page before Angular runs change detection.
      this.render();
    } else {
      this.startRead();
    }
  }

  /** Clear details on a socket refusal and check whether the session or membership ended. */
  budgetAccessRefused(): void {
    if (this.state().kind === 'ready') void this.loadAccount('budget-refused');
  }

  /** Distinguish an expired session from a refusal that may only apply to ChatGPT. */
  chatGptAccessRefused(status: 401 | 403): void {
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
    this.stateValue.set({ kind });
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
    if (purpose !== 'chatgpt-refused') this.stateValue.set({ kind: 'loading' });
    if (purpose === 'budget-refused') this.render();
    const request = new AbortController();
    this.request = request;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    try {
      const result = await readAccount(signal);
      signal.throwIfAborted();
      if (purpose === 'budget-refused' && result.kind === 'ready') {
        this.stateValue.set({ kind: 'failed' });
      } else {
        this.stateValue.set(result);
      }
    } catch (error) {
      if (request.signal.aborted) return;
      // Keep diagnostics useful without logging any identity fields or response body.
      let cause = 'request';
      if (error instanceof SyntaxError)
        cause = 'invalid-json';
      else if (error instanceof DOMException && error.name === 'TimeoutError')
        cause = 'timeout';
      console.warn('Account read failed', { cause });
      this.stateValue.set({ kind: 'failed' });
    }
  }
}
