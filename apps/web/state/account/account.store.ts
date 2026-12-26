/** @file Check membership before showing private account data on each visit. */

import { afterNextRender, computed, inject, signal } from '@angular/core';
import { accountResponseSchema } from '@opencrane/protocol-people-members';
import { BrowserSessionStore } from '../identity/browser-session.store';
import { AccountRead, AccountStage, type AccountState } from './account.types';

/** Treat a hidden tab or a page entering the browser cache as private. */
const hiddenTab: DocumentVisibilityState = 'hidden';
/** Clear the view before the browser saves it for Back navigation. */
const pageHide = 'pagehide';
/** Distinguish a request deadline from a response the browser could not read. */
const timeoutName = 'TimeoutError';

const accountMessages = {
  [AccountStage.Loading]: 'Checking your account',
  [AccountStage.SignedOut]: 'Your session expired',
  [AccountStage.Refused]: 'You cannot access this account',
  [AccountStage.Failed]: "Couldn't load your account",
  [AccountStage.Ready]: 'Account details loaded',
} satisfies Record<AccountState['kind'], string>;

/** Read the current account without following redirects or accepting an unrecognised reply. */
async function readAccount(signal: AbortSignal): Promise<AccountState>
{
  const response = await fetch('/api/account', { cache: 'no-store', redirect: 'error', signal });
  signal.throwIfAborted();
  if (response.status === 401)
    return { kind: AccountStage.SignedOut };
  if (response.status === 403)
    return { kind: AccountStage.Refused };
  if (!response.ok)
  {
    console.warn('Account read failed', { cause: 'http', status: response.status });
    return { kind: AccountStage.Failed };
  }
  const result = accountResponseSchema.safeParse(await response.json());
  signal.throwIfAborted();
  if (!result.success)
  {
    console.warn('Account read failed', { cause: 'invalid-account' });
    return { kind: AccountStage.Failed };
  }
  return { kind: AccountStage.Ready, details: result.data };
}

/** Bind private account details and refusal checks to one visit. */
export class AccountStore
{
  private readonly session = inject(BrowserSessionStore);
  private readonly signingOut = this.session.signedOut.subscribe(this.clearSignedOutAccount.bind(this));
  private readonly render: () => void;
  private request?: AbortController;
  private pageHidden = document.visibilityState === hiddenTab;
  private readonly stateValue = signal<AccountState>({ kind: AccountStage.Loading });
  /** Expose details only for the current, successful membership check. */
  readonly state = this.stateValue.asReadonly();
  /** Explain why private account details are unavailable. */
  readonly message = computed(this.stateMessage.bind(this));

  /** Start the private account read when the browser opens this page. */
  constructor(render: () => void)
  {
    this.render = render;
    if (!this.session.isActive())
      this.clearSignedOutAccount();
    afterNextRender(this.startRead.bind(this));
  }

  /** Stop a pending read when the page closes so a late reply cannot restore details. */
  close(): void
  {
    this.signingOut.unsubscribe();
    this.request?.abort();
  }

  /** Replace the removed retry button with a stable focus target after checking again. */
  async retryAccount(focusHeading: () => void): Promise<void>
  {
    if (this.state().kind !== AccountStage.Failed)
      return;
    await this.loadAccount();
    focusHeading();
  }

  /** Drop private details on hide and require a new account read when the page returns. */
  updatePageVisibility(event?: PageTransitionEvent): void
  {
    if (event && !event.persisted)
      return;
    const hidden = event?.type === pageHide || document.visibilityState === hiddenTab;
    if (hidden === this.pageHidden)
      return;
    this.pageHidden = hidden;
    if (hidden)
    {
      this.clearAccount(AccountStage.Loading);
      // The browser can freeze a cached page before Angular runs change detection.
      this.render();
    }
    else
    {
      this.startRead();
    }
  }

  /** Clear details on a socket refusal and check whether the session or membership ended. */
  budgetAccessRefused(): void
  {
    if (this.state().kind === AccountStage.Ready)
      void this.loadAccount(AccountRead.BudgetRefused);
  }

  /** Distinguish an expired session from a refusal that may only apply to ChatGPT. */
  chatGptAccessRefused(status: 401 | 403): void
  {
    if (this.state().kind !== AccountStage.Ready)
      return;
    if (status === 401)
    {
      this.clearSignedOutAccount();
    }
    else
    {
      void this.loadAccount(AccountRead.PlanRefused);
    }
  }

  /** Announce only the state of the read, keeping private details out of the live region. */
  private stateMessage(): string
  {
    return accountMessages[this.state().kind];
  }

  /** Start the initial read. Loading failures are presented by the page. */
  private startRead(): void
  {
    void this.loadAccount();
  }

  /** Drop displayed details and cancel any read that could put them back. */
  private clearAccount(kind: typeof AccountStage.Loading | typeof AccountStage.SignedOut): void
  {
    this.request?.abort();
    this.stateValue.set({ kind });
  }

  /** Clear this page when the existing browser session ends. */
  private clearSignedOutAccount(): void
  {
    this.clearAccount(AccountStage.SignedOut);
  }

  /** Read fresh details and keep a refused card from making the same request automatically. */
  private async loadAccount(purpose: AccountRead = AccountRead.Open): Promise<void>
  {
    if (this.pageHidden)
      return;
    if (!this.session.isActive())
    {
      this.clearSignedOutAccount();
      return;
    }
    this.request?.abort();
    if (purpose !== AccountRead.PlanRefused)
      this.stateValue.set({ kind: AccountStage.Loading });
    if (purpose === AccountRead.BudgetRefused)
      this.render();
    const request = new AbortController();
    this.request = request;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    try
    {
      const result = await readAccount(signal);
      signal.throwIfAborted();
      if (purpose === AccountRead.BudgetRefused && result.kind === AccountStage.Ready)
      {
        this.stateValue.set({ kind: AccountStage.Failed });
      }
      else
      {
        this.stateValue.set(result);
      }
    }
    catch (error)
    {
      if (request.signal.aborted)
        return;
      // Keep diagnostics useful without logging any identity fields or response body.
      let cause = 'request';
      if (error instanceof SyntaxError)
        cause = 'invalid-json';
      else if (error instanceof DOMException && error.name === timeoutName)
        cause = 'timeout';
      console.warn('Account read failed', { cause });
      this.stateValue.set({ kind: AccountStage.Failed });
    }
  }
}
