/** @file Check the current browser session before opening company sign-in or a welcome page. */

import { signal } from '@angular/core';
import { SignInPath } from '@opencrane/protocol-identity-sessions/sign-in';
import { sessionStatusSchema } from '@opencrane/protocol-identity-sessions';
import type { Navigate } from '../../../src/app/core/navigate';
import { onboardingEntry, reportEntryFailure } from '../../onboarding/entry';
import { EntryKind, EntryPage } from '../../onboarding/entry.types';

/** Leave enough time for the person to cancel before redirecting to company sign-in. */
const handoffDelayMs = 2_500;

/** Own the redirect, entry check and visible sign-in result for one visit. */
export class SignInStore
{
  private readonly navigate: Navigate;
  private readonly focusSignIn: () => void;
  private readonly sessionRequest = new AbortController();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly authenticatedValue = signal(false);
  private readonly checkingEntryValue = signal(false);
  private readonly entryFailedValue = signal(false);
  private readonly accessDeniedValue = signal(false);
  private readonly authenticatedAtValue = signal<string | undefined>(undefined);
  private readonly errorValue = signal('');

  /** Show the signed-in fallback only when the installation skips setup. */
  readonly authenticated = this.authenticatedValue.asReadonly();
  /** Prevent a second request while looking up the next page. */
  readonly checkingEntry = this.checkingEntryValue.asReadonly();
  /** Offer another attempt when the browser cannot choose a destination. */
  readonly entryFailed = this.entryFailedValue.asReadonly();
  /** Explain a refusal separately from a failed request. */
  readonly accessDenied = this.accessDeniedValue.asReadonly();
  /** Show when this visit confirmed the session until the session expires. */
  readonly authenticatedAt = this.authenticatedAtValue.asReadonly();
  /** Offer a safe message for a failed session check or expired sign-in. */
  readonly error = this.errorValue.asReadonly();

  /** Keep the session check and redirect timer local to this visit. */
  constructor(navigate: Navigate, focusSignIn: () => void)
  {
    this.navigate = navigate;
    this.focusSignIn = focusSignIn;
  }

  /** Give the person time to cancel before the browser opens company sign-in. */
  startHandoff(): void
  {
    this.timer = setTimeout(this.openSignIn.bind(this), handoffDelayMs);
  }

  /** Keep the return address fixed when leaving for single sign-on. */
  private openSignIn(): void
  {
    this.navigate('/auth/login?returnTo=/');
  }

  /** Prevent a late reply or timer from navigating after the card closes. */
  close(): void
  {
    clearTimeout(this.timer);
    this.sessionRequest.abort();
  }

  /** Stop the pending redirect and return to the start page. */
  cancel(): void
  {
    clearTimeout(this.timer);
    this.navigate('/');
  }

  /** Open the cancellable handoff before sending the browser to single sign-on. */
  signIn(): void
  {
    this.navigate(SignInPath.Handoff);
  }

  /** Look up the next page only for a confirmed session. */
  async checkSession(): Promise<void>
  {
    try {
      const response = await fetch('/auth/me');
      const session = sessionStatusSchema.safeParse(await response.json());
      const authenticated = response.ok && session.success && session.data.authenticated;
      if (this.sessionRequest.signal.aborted) {
        return;
      }
      if (authenticated) {
        this.authenticatedAtValue.set(new Date().toISOString());
        await this.openEntry();
      } else {
        this.focusSignIn();
      }
    } catch {
      if (this.sessionRequest.signal.aborted) {
        return;
      }
      this.errorValue.set('We could not check your session. You can try signing in again.');
    }
  }

  /** Check saved progress once before opening a workspace or showing the disabled fallback. */
  async openEntry(): Promise<void>
  {
    if (this.checkingEntry()) {
      return;
    }
    this.checkingEntryValue.set(true);
    this.entryFailedValue.set(false);
    const signal = this.sessionRequest.signal;
    try {
      const entry = await onboardingEntry(signal);
      if (signal.aborted) {
        return;
      }
      switch (entry.kind) {
        case EntryKind.Destination:
          this.navigate(entry.path);
          break;
        case EntryKind.Disabled:
          this.authenticatedValue.set(true);
          break;
        case EntryKind.SignedOut:
          this.authenticatedAtValue.set(undefined);
          this.errorValue.set('Your session has expired. Sign in again to continue.');
          break;
        case EntryKind.Denied:
          this.accessDeniedValue.set(true);
          break;
      }
    } catch (error) {
      if (!signal.aborted) {
        const failure = error instanceof Error || error instanceof DOMException ? error : undefined;
        reportEntryFailure(failure, EntryPage.SignIn);
        this.entryFailedValue.set(true);
      }
    } finally {
      this.checkingEntryValue.set(false);
    }
  }
}
