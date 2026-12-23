import { signal } from '@angular/core';
import { sessionStatusSchema } from '@opencrane/protocol';
import type { Navigate } from '../../src/app/core/navigate';
import { onboardingEntry, reportEntryFailure } from '../onboarding/entry';
import { EntryKind, EntryPage } from '../onboarding/entry.types';

export class SignInStore {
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

  readonly authenticated = this.authenticatedValue.asReadonly();
  readonly checkingEntry = this.checkingEntryValue.asReadonly();
  readonly entryFailed = this.entryFailedValue.asReadonly();
  readonly accessDenied = this.accessDeniedValue.asReadonly();
  readonly authenticatedAt = this.authenticatedAtValue.asReadonly();
  readonly error = this.errorValue.asReadonly();

  /** Keep the session check and redirect timer local to this visit. */
  constructor(navigate: Navigate, focusSignIn: () => void) {
    this.navigate = navigate;
    this.focusSignIn = focusSignIn;
  }

  /** Give the person time to cancel before the browser opens company sign-in. */
  startHandoff(): void {
    this.timer = setTimeout(this.openSignIn.bind(this), 2500);
  }

  /** Keep the return address fixed when leaving for single sign-on. */
  private openSignIn(): void {
    this.navigate('/auth/login?returnTo=/');
  }

  /** Prevent a late reply or timer from navigating after the card closes. */
  close(): void {
    clearTimeout(this.timer);
    this.sessionRequest.abort();
  }

  /** Stop the pending redirect and return to the start page. */
  cancel(): void {
    clearTimeout(this.timer);
    this.navigate('/');
  }

  /** Open the cancellable handoff before sending the browser to single sign-on. */
  signIn(): void {
    this.navigate('/signin/handoff');
  }

  /** Look up the next page only for a confirmed session. */
  async checkSession(): Promise<void> {
    try {
      const response = await fetch('/auth/me');
      const body: unknown = await response.json();
      const session = sessionStatusSchema.safeParse(body);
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
  async openEntry(): Promise<void> {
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
