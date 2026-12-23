import {
  ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild,
  type AfterViewInit, type OnDestroy,
} from '@angular/core';
import { NAVIGATE } from '../../../core/navigate';
import { organisationName } from '../../../core/organisation-name';
import { SignOut } from '../../../elements/sign-out.component';
import { onboardingEntry, reportEntryFailure } from '../../../../../state/onboarding/entry';
import { DogEar, PaperSurface } from '../../../ui/paper';
import { SharedState } from '../../../shared-state/shared-state';

const REJECTION_COPY = {
  unavailable: {
    message: 'We could not reach your identity provider',
    detail: 'No workspace session was created. Please try again. Nothing was created.',
  },
  rejected: {
    message: 'Your sign-in could not be completed',
    detail: 'The attempt may have expired or been refused. Please start again. Nothing was created.',
  },
} as const;

@Component({
  selector: 'oc-sign-in',
  imports: [SharedState, PaperSurface, DogEar, SignOut],
  templateUrl: './sign-in.component.html',
  styleUrl: './sign-in.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignIn implements AfterViewInit, OnDestroy {
  private readonly navigate = inject(NAVIGATE);
  private readonly sessionRequest = new AbortController();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancelButton');
  private readonly ssoButton = viewChild<ElementRef<HTMLButtonElement>>('ssoButton');
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('heading');

  protected readonly organisation = organisationName() || 'this organisation';
  protected readonly invited = Boolean(new URLSearchParams(globalThis.location.search).get('invitation'));
  protected readonly handoff = globalThis.location.pathname === '/signin/handoff';
  protected readonly rejected = globalThis.location.pathname === '/signin/rejected';
  protected readonly rejection = this.rejectionCopy();
  protected readonly authenticated = signal(false);
  protected readonly checkingEntry = signal(false);
  protected readonly entryFailed = signal(false);
  protected readonly accessDenied = signal(false);
  protected readonly authenticatedAt = signal<string | undefined>(undefined);
  protected readonly error = signal('');

  /** Focus the right control before waiting for sign-in or checking the session. */
  ngAfterViewInit(): void {
    if (this.handoff) {
      this.cancelButton()?.nativeElement.focus();
      this.timer = setTimeout(() => this.navigate('/auth/login?returnTo=/'), 2500);
      return;
    }
    if (this.rejected) {
      this.heading()?.nativeElement.focus();
      return;
    }
    void this.checkSession();
  }

  /** Prevent a late reply or timer from navigating after the card closes. */
  ngOnDestroy(): void {
    clearTimeout(this.timer);
    this.sessionRequest.abort();
  }

  /** Stop the pending redirect and return to the start page. */
  protected cancel(): void {
    clearTimeout(this.timer);
    this.navigate('/');
  }

  /** Open the cancellable handoff before sending the browser to single sign-on. */
  protected signIn(): void {
    this.navigate('/signin/handoff');
  }

  /** Choose fixed wording so the card never echoes an untrusted rejection reason. */
  private rejectionCopy(): { message: string; detail: string } {
    const reason = new URLSearchParams(globalThis.location.search).get('reason');
    const copy = {
      organisation: {
        message: `Your account isn't part of ${this.organisation}`,
        detail: 'This account has no access here. Ask an admin for help. Nothing was created.',
      },
      unavailable: REJECTION_COPY.unavailable,
      rejected: REJECTION_COPY.rejected,
    };
    if (reason === 'organisation' || reason === 'unavailable') return copy[reason];
    return copy.rejected;
  }

  /** Look up the next page only for a confirmed session. */
  private async checkSession(): Promise<void> {
    try {
      const response = await fetch('/auth/me');
      const body: unknown = await response.json();
      const authenticated = response.ok && typeof body === 'object' && body !== null
        && 'authenticated' in body && body.authenticated === true;
      if (this.sessionRequest.signal.aborted) {
        return;
      }
      if (authenticated) {
        this.authenticatedAt.set(new Date().toISOString());
        await this.openEntry();
      } else {
        this.ssoButton()?.nativeElement.focus();
      }
    } catch {
      if (this.sessionRequest.signal.aborted) {
        return;
      }
      this.error.set('We could not check your session. You can try signing in again.');
    }
  }

  /** Check saved progress once before opening a workspace or showing the disabled fallback. */
  protected async openEntry(): Promise<void> {
    if (this.checkingEntry()) {
      return;
    }
    this.checkingEntry.set(true);
    this.entryFailed.set(false);
    const signal = this.sessionRequest.signal;
    try {
      const entry = await onboardingEntry(signal);
      if (signal.aborted) {
        return;
      }
      switch (entry.kind) {
        case 'destination':
          this.navigate(entry.path);
          break;
        case 'disabled':
          this.authenticated.set(true);
          break;
        case 'signed-out':
          this.authenticatedAt.set(undefined);
          this.error.set('Your session has expired. Sign in again to continue.');
          break;
        case 'denied':
          this.accessDenied.set(true);
          break;
      }
    } catch (error) {
      if (!signal.aborted) {
        reportEntryFailure(error, 'sign-in');
        this.entryFailed.set(true);
      }
    } finally {
      this.checkingEntry.set(false);
    }
  }
}
