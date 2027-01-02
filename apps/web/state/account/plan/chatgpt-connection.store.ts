/** @file Keep a personal ChatGPT connection private to the current page visit. */

import { signal, type Signal } from '@angular/core';
import { chatGptResultSchema, type ChatGptUsage } from '@opencrane/protocol-models-chatgpt';
import { currentPlanUsage } from './current-plan-usage';
import { Action, PlanStatus, type ReturnPage, type Status } from './chatgpt-connection.types';

/** Explain a cancelled or incomplete return while leaving account status to the server. */
function returnMessage()
{
  const outcome = new URLSearchParams(window.location.search).get('chatgpt');
  if (outcome === PlanStatus.Cancelled)
    return 'You cancelled sign-in. You can try again any time.';
  if (outcome === PlanStatus.NeedsConsent)
    return 'Allow access to your plan in ChatGPT to finish linking.';
  if (outcome === PlanStatus.Failed)
    return 'We couldn’t finish signing in. Please try again.';
  return '';
}

/** Keep the plan and any outstanding consent or disconnect tied to this visit. */
export class ChatGptConnectionStore
{
  private readonly returnTo: Signal<ReturnPage>;
  private readonly navigate: (url: string) => void;
  private readonly accessRefused: (status: 401 | 403) => void;
  private readonly controller = new AbortController();
  private readonly accountValue = signal<Status | undefined>(undefined);
  private readonly pendingValue = signal<Action | undefined>(undefined);
  private readonly messageValue = signal(returnMessage());
  private readonly helpOpenValue = signal(false);
  private readonly recoverableValue = signal(false);
  private readonly confirmingValue = signal(false);

  /** Show only the last checked result for this visit. */
  readonly account = this.accountValue.asReadonly();
  /** Describe the action whose reply the card is waiting for. */
  readonly pending = this.pendingValue.asReadonly();
  /** Explain the return from sign-in or a confirmed disconnect. */
  readonly message = this.messageValue.asReadonly();
  /** Show help when the member asks how to link their plan. */
  readonly helpOpen = this.helpOpenValue.asReadonly();
  /** Offer another status check when the provider could not confirm the link. */
  readonly recoverable = this.recoverableValue.asReadonly();
  /** Wait for the member to confirm before disconnecting the plan. */
  readonly confirming = this.confirmingValue.asReadonly();
  /** Hide reported limits as their individual deadlines pass. */
  readonly usage = currentPlanUsage(this.accountUsage.bind(this));

  /** Use the page that opened the control for both consent and access refusals. */
  constructor(
    returnTo: Signal<ReturnPage>,
    navigate: (url: string) => void,
    accessRefused: (status: 401 | 403) => void,
  )
  {
    this.returnTo = returnTo;
    this.navigate = navigate;
    this.accessRefused = accessRefused;
  }

  /** Explain the sign-in requirement only when the member asks. */
  toggleHelp(): void
  {
    this.helpOpenValue.set(!this.helpOpen());
  }

  /** Leave the connection in place until the member confirms removal. */
  confirmDisconnect(open: boolean): void
  {
    this.confirmingValue.set(open);
  }

  /** Preserve an open disconnect confirmation while the surrounding page refreshes. */
  refresh(): void
  {
    if (!this.confirming())
      void this.request(Action.Check);
  }

  /** Stop showing usage and cancel account requests when the member leaves this view. */
  close(): void
  {
    this.controller.abort();
  }

  /** Use only the connected account's most recent reading. */
  private accountUsage(): ChatGptUsage | undefined
  {
    const account = this.account();
    if (account?.status === PlanStatus.Connected)
      return account.usage;
    return undefined;
  }

  /** Allow only one personal plan action at a time and follow a redirect only to start sign-in. */
  async request(action: Action): Promise<void>
  {
    if (this.pending())
      return;
    this.pendingValue.set(action);
    this.confirmingValue.set(false);
    const signal = AbortSignal.any([this.controller.signal, AbortSignal.timeout(20_000)]);
    try
    {
      const options: RequestInit = { cache: 'no-store', signal, redirect: 'error' };
      if (action !== Action.Check)
      {
        const body = action === Action.Start ? { action, returnTo: this.returnTo() } : { action };
        options.method = 'POST';
        options.headers = { 'content-type': 'application/json' };
        options.body = JSON.stringify(body);
      }
      const response = await fetch('/api/me/chatgpt', options);
      signal.throwIfAborted();
      if (!response.ok)
      {
        if (response.status === 401 || response.status === 403)
        {
          this.accessRefused(response.status);
        }
        throw new Error('Account unavailable');
      }
      const result = chatGptResultSchema.parse(await response.json());
      signal.throwIfAborted();
      if (result.status === PlanStatus.Redirect)
      {
        if (action !== Action.Start)
          throw new Error('Unexpected redirect');
        this.navigate(result.url);
        return;
      }
      this.recoverableValue.set(result.status === PlanStatus.Failed && action === Action.Check);
      this.accountValue.set(result);
      if (action !== Action.Check)
        this.messageValue.set('');
      if (action === Action.Disconnect && result.status === PlanStatus.Ready)
      {
        this.messageValue.set('ChatGPT disconnected from OpenCrane.');
      }
    }
    catch
    {
      if (this.controller.signal.aborted)
        return;
      this.recoverableValue.set(false);
      this.accountValue.set({ status: PlanStatus.Failed });
      this.messageValue.set('');
    }
    finally
    {
      this.pendingValue.set(undefined);
    }
  }
}
