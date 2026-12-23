import { signal } from '@angular/core';
import { sessionIdentitySchema, siloClaimReplySchema, SiloClaimReason, SiloClaimStatus } from '@opencrane/protocol';
import { ClaimState } from './claim.types';

/** A saved claim needs the Created response as well as the server's confirmation. */
const createdStatus = 201;

/** Give the same advice when the reply is missing, unreadable or inconsistent. */
const unconfirmedClaim =
  'We could not confirm your claim. A later attempt will check whether an owner exists.';

/** Explain the refusal without displaying text supplied by the server. */
const messages: Record<string, string> = {
  [SiloClaimReason.TokenUsed]:
    'This token has already been used.',
  [SiloClaimReason.OwnerExists]:
    'This silo already has an owner. Ask them for an invitation.',
  [SiloClaimReason.MembersExist]:
    'This silo already has members. The installation token can only claim a fresh silo.',
  [SiloClaimReason.TokenExpired]:
    'This token has expired. Ask the installer for a new token.',
  [SiloClaimReason.WrongToken]:
    'That token is incorrect. Check it with the installer.',
  [SiloClaimReason.WrongOrganisation]:
    'Use an account from this silo’s organisation.',
  [SiloClaimReason.ConcurrentClaim]:
    'This silo changed while you were claiming it. Try again.',
  [SiloClaimReason.RateLimited]:
    'Too many attempts. Wait one minute before trying again.',
  [SiloClaimReason.NoSession]:
    'Your session has expired. Sign in again to claim.',
  [SiloClaimReason.WrongOrigin]:
    'This request came from another site. Reload this page.',
  [SiloClaimReason.InvalidRequest]:
    'Enter a display name, a valid contact email and the token.',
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

/**
 * Check the session and submit a first-owner claim. Keep the result for this visit
 * without copying the installation token into a signal or browser storage.
 */
export class ClaimStore
{
  /** Start with the form hidden until the current session has been checked. */
  private readonly stateValue = signal<ClaimState>(ClaimState.Loading);

  /** Block a second submission until the first request finishes. */
  private readonly pendingValue = signal(false);

  /** Keep the latest explanation visible until the member submits again. */
  private readonly messageValue = signal('');

  /** Suggest a display name only from the checked session. */
  private readonly nameValue = signal('');

  /** Tell the template whether to offer sign-in, the form or the next steps. */
  readonly state = this.stateValue.asReadonly();

  /** Tell the form when to leave the code field alone. */
  readonly pending = this.pendingValue.asReadonly();

  /** Give the page a safe explanation of a refusal or an uncertain outcome. */
  readonly message = this.messageValue.asReadonly();

  /** Let the member edit the suggested name without changing the session. */
  readonly name = this.nameValue.asReadonly();

  /** Read a fresh session so a signed-in owner can use the suggested display name. */
  async session(): Promise<void>
  {
    try
    {
      const options = { cache: 'no-store' } as const;
      const response = await fetch('/auth/me', options);
      const body = sessionIdentitySchema.parse(await response.json());
      if (!response.ok)
      {
        throw new Error('Session unavailable');
      }
      this.nameValue.set(body.user?.name ?? '');
      const state = body.authenticated ? ClaimState.Ready : ClaimState.SignIn;
      this.stateValue.set(state);
    }
    catch
    {
      this.stateValue.set(ClaimState.Unavailable);
    }
  }

  /** Submit the code once and wait for both the HTTP status and the ownership result. */
  async claim(
    token: string,
    displayName: FormDataEntryValue | null,
    email: FormDataEntryValue | null,
  ): Promise<void>
  {
    this.pendingValue.set(true);
    this.messageValue.set('');
    try
    {
      const command = { token, displayName, email };
      const options = {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(command),
      };
      const response = await fetch('/api/silo/claim', options);
      const body = siloClaimReplySchema.parse(await response.json());
      if (response.status === createdStatus && body.status === SiloClaimStatus.Claimed)
      {
        this.stateValue.set(ClaimState.Claimed);
        return;
      }
      if (body.status === SiloClaimStatus.Refused)
      {
        this.messageValue.set(_refusalMessage(body.reason));
        if (body.reason === SiloClaimReason.NoSession)
        {
          this.stateValue.set(ClaimState.SignIn);
        }
        return;
      }
      this.messageValue.set(unconfirmedClaim);
    }
    catch
    {
      this.messageValue.set(unconfirmedClaim);
    }
    finally
    {
      this.pendingValue.set(false);
    }
  }
}
