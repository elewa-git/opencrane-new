/** @file Track an external provider sign-in for one personal tool. */

import { signal, type Signal } from '@angular/core';
import { z } from 'zod';

import {
  personalOAuthHandoffMs,
  PersonalOAuthOutcome,
  personalOAuthConsentSchema,
  personalOAuthCompletionSchema,
  savedPersonalOAuthAttemptSchema,
  type personalOAuthConsentCommandSchema,
} from '@opencrane/protocol-tools-personal';
import type { PersonalOAuthChat } from '@opencrane/protocol-tools-personal/types';

import { toolsConversation, workspaceLink } from '../../../navigation/personal-pages';
import { consentReview } from './oauth-scopes';

const secureConsentProtocol = 'https:';
const replacedAttempt = 412;
const accessLost = [401, 403];
const consentRefused = [400, ...accessLost];

/** Describe sign-in failures without logging the response or any credentials. */
const SignInFailure = {
  /** The provider or Server returned a reply outside the agreed contract. */
  InvalidReply: 'invalid_reply',
  /** The browser could not confirm the outcome of this attempt. */
  Unavailable: 'unavailable',
} as const;

class OAuthRequestRefused extends Error
{
  /** Identify when the member needs to sign in again or start a new attempt. */
  readonly status: number;

  /** Keep the refusal status without exposing the provider response. */
  constructor(status: number)
  {
    super('OAuth request refused');
    this.status = status;
  }
}

/** Check the original profile on return and stop using an expired sign-in link. */
export class PersonalOAuthStore
{
  private readonly serverId: Signal<string>;
  private readonly changed: () => void;
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private profileId: string | undefined;
  private chat: PersonalOAuthChat | undefined;
  private readonly request = new AbortController();
  private readonly busyValue = signal(false);
  private readonly pendingValue = signal(false);
  private readonly checkedValue = signal(false);
  private readonly connectedValue = signal(false);
  private readonly reviewValue = signal<ReturnType<typeof consentReview> | undefined>(undefined);
  private readonly messageValue = signal('See what the app asks for before you sign in.');
  private readonly returnToValue = signal('/workspace');

  /** Prevent overlapping requests while checking or preparing a sign-in. */
  readonly busy = this.busyValue.asReadonly();
  /** Keep the current attempt available while waiting for consent. */
  readonly pending = this.pendingValue.asReadonly();
  /** Show whether the outstanding attempt has been checked. */
  readonly checked = this.checkedValue.asReadonly();
  /** Report a confirmed connection for the chosen profile. */
  readonly connected = this.connectedValue.asReadonly();
  /** Describe the provider and requested access before opening its sign-in page. */
  readonly review = this.reviewValue.asReadonly();
  /** Explain what to do next or why a sign-in cannot continue. */
  readonly message = this.messageValue.asReadonly();
  /** Return the member to the conversation that needs the account. */
  readonly returnTo = this.returnToValue.asReadonly();

  /** Tie each consent attempt to the current server and refresh its parent on completion. */
  constructor(serverId: Signal<string>, changed: () => void)
  {
    this.serverId = serverId;
    this.changed = changed;
  }

  /**
   * Recover a sign-in attempt from this tab and check whether it finished while the page was
   * away.
   */
  start(): void
  {
    const saved = sessionStorage.getItem(this.storageKey());
    if (!saved)
    {
      return;
    }
    this.pendingValue.set(true);
    try {
      const attempt = savedPersonalOAuthAttemptSchema.parse(JSON.parse(saved));
      this.profileId = attempt.profileId;
      if ('consentUrl' in attempt) {
        const { chat, expiresAt, profileId: _profileId, ...consent } = attempt;
        if (expiresAt && expiresAt > Date.now())
        {
          this.showConsent(consent, expiresAt);
        }
        this.chat = chat;
      }
      void this.check(false);
    } catch (error) {
      this.clearPending();
      this.failed(error instanceof z.ZodError);
      this.messageValue.set('This sign-in link is no longer available. Check your saved accounts first.');
    }
  }

  /** Stop expiry reminders and outstanding requests when this connection view closes. */
  close(): void
  {
    clearTimeout(this.expiryTimer);
    this.request.abort();
  }

  /** Keep the saved sign-in attempt separate for each server in this tab. */
  private storageKey(): string
  {
    return `personal-oauth:${this.serverId()}`;
  }

  /** Keep personal sign-in responses out of the cache and preserve refusal codes for recovery. */
  private async send<Reply, Input>(
    url: string,
    schema: z.ZodType<Reply, Input>,
    body?: z.input<typeof personalOAuthConsentCommandSchema> | Record<string, never>,
    headers: Record<string, string> = {},
  ): Promise<Reply>
  {
    const options: RequestInit = { cache: 'no-store', signal: this.request.signal, headers };
    if (body) {
      options.method = 'POST';
      headers['content-type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const response = await fetch(url, options);
    if (!response.ok) {
      throw new OAuthRequestRefused(response.status);
    }
    return schema.parse(await response.json());
  }

  /** Save a reference before requesting consent so a lost reply can be checked on return. */
  async prepare(): Promise<void>
  {
    if (this.busy() || this.pending()) {
      return;
    }
    this.busyValue.set(true);
    this.pendingValue.set(true);
    const command = { profileId: crypto.randomUUID(), changeRef: crypto.randomUUID() };
    this.profileId = command.profileId;
    sessionStorage.setItem(this.storageKey(), JSON.stringify({ profileId: this.profileId }));
    const expiresAt = Date.now() + personalOAuthHandoffMs;
    try {
      const serverId = encodeURIComponent(this.serverId());
      const url = `/api/my/tools/${serverId}/oauth/consent`;
      const consent = await this.send(url, personalOAuthConsentSchema, command);
      this.showConsent(consent, expiresAt);
      const conversation = toolsConversation(this.serverId());
      if (conversation) {
        this.chat = { conversation, profileId: command.profileId, expiresAt };
      }
      const saved = { ...consent, profileId: command.profileId, expiresAt, chat: this.chat };
      sessionStorage.setItem(this.storageKey(), JSON.stringify(saved));
    } catch (error) {
      if (error instanceof OAuthRequestRefused && consentRefused.includes(error.status)) {
        this.clearPending();
        this.messageValue.set('Sign-in was refused. Review the permissions to try again.');
      } else {
        this.failed(error instanceof z.ZodError);
      }
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Check the exact server and profile, resuming the handover only when requested. */
  async check(resume: boolean): Promise<void>
  {
    if (this.busy() || !this.pending() || !this.profileId)
    {
      return;
    }
    this.busyValue.set(true);
    try {
      const body = resume ? {} : undefined;
      const headers = { 'x-opencrane-oauth-server': this.serverId(),
        'x-opencrane-oauth-profile': this.profileId };
      const url = '/api/my/tools/oauth/completion';
      const completion = await this.send(url, personalOAuthCompletionSchema, body, headers);
      if (completion.status === PersonalOAuthOutcome.Cancelled) {
        this.clearPending();
        this.messageValue.set('Consent cancelled. Nothing was connected.');
        return;
      }
      if (completion.status !== PersonalOAuthOutcome.Connected)
        throw new Error('Completion unknown');
      if (completion.serverId !== this.serverId() || completion.profileId !== this.profileId) {
        throw new OAuthRequestRefused(replacedAttempt);
      }
      if (this.chat?.profileId === completion.profileId && this.chat.expiresAt > Date.now()) {
        this.returnToValue.set(workspaceLink(this.chat.conversation));
      }
      this.clearPending();
      this.connectedValue.set(true);
      this.messageValue.set('Connected. Return to chat and send your request.');
      this.changed();
    } catch (error) {
      this.checkFailed(error instanceof Error ? error : undefined);
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Discard attempts replaced in another tab or invalidated by a change in access. */
  private checkFailed(error: Error | undefined): void
  {
    if (error instanceof OAuthRequestRefused && error.status === replacedAttempt) {
      this.clearPending();
      this.messageValue.set('A sign-in in another tab replaced this one. Start again here if needed.');
      return;
    }
    if (error instanceof OAuthRequestRefused && accessLost.includes(error.status)) {
      this.clearPending();
      this.messageValue.set('Your access changed. Sign in again to check your saved accounts.');
      this.changed();
      return;
    }
    this.checkedValue.set(true);
    this.failed(error instanceof z.ZodError);
  }

  /** Require a status check before abandoning an attempt that no longer has a live consent link. */
  restart(): void
  {
    if (this.busy() || !this.checked() || this.review())
    {
      return;
    }
    this.clearPending();
    this.messageValue.set('Review the permissions again when you’re ready.');
  }

  /** Hide an expired link while keeping the attempt available for a status check. */
  private expire(): void
  {
    this.reviewValue.set(undefined);
    this.messageValue.set('This sign-in link has expired. Check your connection before trying again.');
  }

  /**
   * Offer only an unexpired HTTPS destination without embedded credentials and show the requested
   * scopes.
   */
  private showConsent(consent: z.infer<typeof personalOAuthConsentSchema>, expiresAt: number): void
  {
    const url = new URL(consent.consentUrl);
    if (url.protocol !== secureConsentProtocol || url.username || url.password) {
      throw new Error('Invalid consent destination');
    }
    const remaining = expiresAt - Date.now();
    if (remaining <= 0 || remaining > personalOAuthHandoffMs)
    {
      throw new Error('Consent expired');
    }
    this.expiryTimer = setTimeout(this.expire.bind(this), remaining);
    this.reviewValue.set(consentReview(url, consent.scopes));
    this.messageValue.set('The app requests these permissions. You can cancel during sign-in.');
  }

  /** Remove this tab’s sign-in details and cancel its timer when the attempt ends. */
  private clearPending(): void
  {
    clearTimeout(this.expiryTimer);
    this.checkedValue.set(false);
    sessionStorage.removeItem(this.storageKey());
    this.profileId = undefined;
    this.chat = undefined;
    this.pendingValue.set(false);
    this.reviewValue.set(undefined);
  }

  /** Report the kind of failure without logging personal sign-in data. */
  private failed(invalidReply: boolean): void
  {
    if (this.request.signal.aborted) {
      return;
    }
    const category = invalidReply ? SignInFailure.InvalidReply : SignInFailure.Unavailable;
    console.warn('Personal sign-in could not finish', { category });
    this.messageValue.set('We couldn’t confirm sign-in. Check your connection before trying again.');
  }
}
