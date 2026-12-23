import { signal, type Signal } from '@angular/core';
import { sessionStatusSchema, invitationJoinReplySchema } from '@opencrane/protocol';
import type { Navigate } from '../../src/app/core/navigate';
import { onboardingEntry, reportEntryFailure } from '../onboarding/entry';
import { EntryKind, EntryPage } from '../onboarding/entry.types';

export type InvitationLink = { memberId: string; invitationId: string };
type JoinState = 'loading' | 'signin' | 'fresh-signin' | 'ready' | 'joined' |
  'opening' | 'entry-failed' | 'access-denied' | 'wrong-account' | 'unavailable';
type JoinAttempt = { displayName: string; commandId: string };

const requestDeadlineMs = 10_000;
const uncertain = 'We could not confirm your request. Try again with the same display name.';

export class InvitationJoinStore {
  private readonly invitation: Signal<InvitationLink>;
  private readonly navigate: Navigate;
  private readonly entryRequest = new AbortController();
  private attempt?: JoinAttempt;
  private readonly stateValue = signal<JoinState>('loading');
  private readonly sendingValue = signal(false);
  private readonly messageValue = signal('');

  readonly state = this.stateValue.asReadonly();
  readonly sending = this.sendingValue.asReadonly();
  readonly message = this.messageValue.asReadonly();

  /** Keep the accepted link and navigation tied to this visit. */
  constructor(invitation: Signal<InvitationLink>, navigate: Navigate) {
    this.invitation = invitation;
    this.navigate = navigate;
  }

  /** Check sign-in before allowing this invitation to be accepted. */
  start(): Promise<void> {
    return this.checkSession();
  }

  /** Stop waiting for the next page when the invitation closes. */
  close(): void {
    this.entryRequest.abort();
  }

  /** Keep the invitation address through sign-in and request fresh authentication when needed. */
  signInLink(fresh = false): string {
    const { memberId, invitationId } = this.invitation();
    const path = `/join/${memberId}/${invitationId}`;
    const query = new URLSearchParams({ returnTo: path });
    if (fresh) {
      query.set('fresh', '1');
    }
    return `/auth/login?${query}`;
  }

  /** Reuse the same command for a repeated display name after an uncertain reply. */
  async accept(name: string): Promise<void> {
    if (this.state() !== 'ready' || this.sending()) {
      return;
    }
    const displayName = name.trim();
    if (!displayName || displayName.length > 200) {
      this.messageValue.set('Enter a display name of up to 200 characters.');
      return;
    }
    this.sendingValue.set(true);
    this.messageValue.set('');
    try {
      // A lost reply can be checked by repeating the same command.
      if (this.attempt?.displayName !== displayName) {
        this.attempt = { displayName, commandId: crypto.randomUUID() };
      }
      const command = { ...this.invitation(), ...this.attempt };
      const response = await fetch('/members/join', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(requestDeadlineMs),
      });
      if (response.status === 401) {
        this.requireSignIn();
        return;
      }
      const reply = invitationJoinReplySchema.parse(await response.json());
      if (response.ok && (reply.status === 'joined' || reply.status === 'already_joined')) {
        await this.openEntry();
      } else if (reply.status === 'refused') {
        this.refuse(reply.reason);
      } else {
        this.messageValue.set(uncertain);
      }
    } catch {
      this.messageValue.set(uncertain);
    } finally {
      this.sendingValue.set(false);
    }
  }

  /** Wait for membership to become visible before choosing the first page. */
  async openEntry(): Promise<void> {
    this.stateValue.set('opening');
    const signal = this.entryRequest.signal;
    try {
      const entry = await onboardingEntry(signal, true);
      if (signal.aborted) {
        return;
      }
      switch (entry.kind) {
        case EntryKind.Destination:
          this.navigate(entry.path);
          break;
        case EntryKind.Disabled:
          this.stateValue.set('joined');
          break;
        case EntryKind.SignedOut:
          this.requireSignIn();
          break;
        case EntryKind.Denied:
          this.stateValue.set('access-denied');
          break;
      }
    } catch (error) {
      if (!signal.aborted) {
        const failure = error instanceof Error || error instanceof DOMException ? error : undefined;
        reportEntryFailure(failure, EntryPage.Invitation);
        this.stateValue.set('entry-failed');
      }
    }
  }

  /** Check sign-in without saving the session response in the browser cache. */
  private async checkSession(): Promise<void> {
    try {
      const response = await fetch('/auth/me', {
        cache: 'no-store',
        signal: AbortSignal.timeout(requestDeadlineMs),
      });
      if (!response.ok) {
        this.stateValue.set('unavailable');
        return;
      }
      const session = sessionStatusSchema.parse(await response.json());
      this.stateValue.set(session.authenticated ? 'ready' : 'signin');
    } catch {
      this.stateValue.set('unavailable');
    }
  }

  /** Offer the appropriate next step without exposing the invited account. */
  private refuse(reason: string | undefined): void {
    if (reason === 'no_session') {
      this.requireSignIn();
    } else if (reason === 'sign_in_again') {
      this.stateValue.set('fresh-signin');
    } else if (reason === 'wrong_identity' || reason === 'wrong_silo') {
      this.stateValue.set('wrong-account');
    } else if (reason === 'expired_invitation') {
      this.messageValue.set('This invitation has expired. Ask for a new invitation.');
    } else {
      this.messageValue.set('This invitation could not be accepted. Ask the person who invited you to check it.');
    }
  }

  /** Keep the link usable when the session expires during acceptance. */
  private requireSignIn(): void {
    this.stateValue.set('signin');
    this.messageValue.set('Your session has expired. Sign in again to continue.');
  }
}
