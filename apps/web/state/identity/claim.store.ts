import { signal } from '@angular/core';
import { sessionIdentitySchema, siloClaimReplySchema } from '@opencrane/protocol';

const messages: Record<string, string> = {
  token_used: 'This token has already been used.',
  owner_exists: 'This silo already has an owner. Ask them for an invitation.',
  members_exist: 'This silo already has members. The installation token can only claim a fresh silo.',
  token_expired: 'This token has expired. Ask the installer for a new token.',
  wrong_token: 'That token is incorrect. Check it with the installer.',
  wrong_organisation: 'Use an account from this silo’s organisation.',
  concurrent_claim: 'This silo changed while you were claiming it. Try again.',
  rate_limited: 'Too many attempts. Wait one minute before trying again.',
  no_session: 'Your session has expired. Sign in again to claim.',
  wrong_origin: 'This request came from another site. Reload this page.',
  invalid_request: 'Enter a display name, a valid contact email and the token.',
};

/**
 * Show only explanations listed by this page. The server may return a new reason
 * whose name is also an inherited property of a JavaScript object.
 */
function _refusalMessage(reason: string | undefined): string
{
  const key = reason ?? '';
  const message = Object.hasOwn(messages, key) ? messages[key] : undefined;
  return message ?? 'This claim was refused. Check with the installer.';
}

export class ClaimStore {
  private readonly stateValue = signal<'loading' | 'signin' | 'ready' | 'claimed' | 'unavailable'>('loading');
  private readonly pendingValue = signal(false);
  private readonly messageValue = signal('');
  private readonly nameValue = signal('');

  readonly state = this.stateValue.asReadonly();
  readonly pending = this.pendingValue.asReadonly();
  readonly message = this.messageValue.asReadonly();
  readonly name = this.nameValue.asReadonly();

  /** Read a fresh session so a signed-in owner can use the suggested display name. */
  async session(): Promise<void> {
    try {
      const response = await fetch('/auth/me', { cache: 'no-store' });
      const body = sessionIdentitySchema.parse(await response.json());
      if (!response.ok) throw new Error('Session unavailable');
      this.nameValue.set(body.user?.name ?? '');
      this.stateValue.set(body.authenticated ? 'ready' : 'signin');
    } catch {
      this.stateValue.set('unavailable');
    }
  }

  /** Submit the code once and wait for both the HTTP status and the ownership result. */
  async claim(
    token: string,
    displayName: FormDataEntryValue | null,
    email: FormDataEntryValue | null,
  ): Promise<void> {
    this.pendingValue.set(true);
    this.messageValue.set('');
    try {
      const response = await fetch('/api/silo/claim', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, displayName, email }),
      });
      const body = siloClaimReplySchema.parse(await response.json());
      if (response.status === 201 && body.status === 'claimed') {
        this.stateValue.set('claimed');
        return;
      }
      if (body.status === 'refused') {
        this.messageValue.set(_refusalMessage(body.reason));
        if (body.reason === 'no_session') this.stateValue.set('signin');
      } else {
        this.messageValue.set('We could not confirm your claim. A later attempt will check whether an owner exists.');
      }
    } catch {
      this.messageValue.set('We could not confirm your claim. A later attempt will check whether an owner exists.');
    } finally {
      this.pendingValue.set(false);
    }
  }
}
