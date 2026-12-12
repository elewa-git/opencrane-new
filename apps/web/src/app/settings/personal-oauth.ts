import { personalOAuthConsentSchema as consentSchema,
  personalOAuthCompletionSchema as completionSchema, recordIdSchema } from '@opencrane/protocol';
import { ChangeDetectionStrategy, Component, input, output, signal,
  type OnInit, type OnDestroy } from '@angular/core';
import { z } from 'zod';
import { toolsConversation, workspaceLink } from './pages';

const chatSchema = z.strictObject({
  conversation: recordIdSchema, profileId: z.uuid(), expiresAt: z.int().positive(),
});
const savedConsentSchema = consentSchema.extend({
  profileId: z.uuid(), chat: chatSchema.optional(), expiresAt: z.int().positive().optional(),
});
const pendingSchema = z.strictObject({ profileId: z.uuid() });
const savedAttemptSchema = z.union([pendingSchema, savedConsentSchema]);
const handoffLifetimeMs = 10 * 60 * 1000;

class OAuthRequestRefused extends Error {
  readonly status: number;

  constructor(status: number) {
    super('OAuth request refused');
    this.status = status;
  }
}

@Component({
  selector: 'oc-personal-oauth',
  template: `<section aria-label="Connect with sign-in">
    <h2>Connect your account</h2>
    <p role="status">{{ message() }}</p>
    @if (scopes().length) {
      <p>Permissions requested by the app</p>
      <ul>@for (scope of scopes(); track scope) { <li>{{ scope }}</li> }</ul>
    }
    @if (consentUrl()) {
      <p>Your personal assistant can use this account for permitted tools.
        You choose whether to include other assistants.</p>
      <a rel="noopener noreferrer" [href]="consentUrl()">Continue to sign-in</a>
    }
    @if (pending()) {
      <button type="button" (click)="check(true)" [disabled]="busy()">Check connection</button>
      @if (checked() && !consentUrl()) {
        <p>Check your saved accounts first. Starting again clears this sign-in link only.</p>
        <button type="button" data-action="restart" (click)="restart()" [disabled]="busy()">
          Start again
        </button>
      }
    } @else if (!connected()) {
      <button type="button" (click)="prepare()" [disabled]="busy()">Review sign-in permissions</button>
    }
    @if (connected()) { <a [href]="returnTo()">Return to chat</a> }
  </section>`,
  styles: `:host { display: block; } p, li { overflow-wrap: anywhere; }
    section { padding: 16px; background: var(--oc-surface-paper); border-radius: var(--oc-radius-card); }
    h2 { margin: 0; font-size: 1.15rem; }
    p { color: var(--oc-ink-muted); }
    ul { padding-inline-start: 1.25rem; }
    button, a { display: inline-block; padding: .75rem 1rem; min-height: 44px; box-sizing: border-box;
      color: var(--oc-on-strong); background: var(--oc-accent-active); border: 0; cursor: pointer;
      border-radius: var(--oc-radius-button); text-decoration: none; font-weight: 600; }
    button:hover, a:hover { background: var(--oc-accent-dark); }
    button:disabled { cursor: wait; opacity: .7; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalOAuth implements OnInit, OnDestroy {
  readonly serverId = input.required<string>();
  readonly changed = output();
  protected readonly busy = signal(false);
  protected readonly pending = signal(false);
  protected readonly checked = signal(false);
  private expiryTimer?: ReturnType<typeof setTimeout>;
  protected readonly connected = signal(false);
  protected readonly consentUrl = signal('');
  protected readonly scopes = signal<string[]>([]);
  protected readonly message = signal('See what the app asks for before you sign in.');
  protected readonly returnTo = signal('/workspace');
  private profileId: string | undefined;
  private chat: z.infer<typeof chatSchema> | undefined;
  private readonly request = new AbortController();

  ngOnInit(): void {
    const saved = sessionStorage.getItem(this.storageKey());
    if (!saved) return;
    this.pending.set(true);
    try {
      const attempt = savedAttemptSchema.parse(JSON.parse(saved));
      this.profileId = attempt.profileId;
      if ('consentUrl' in attempt) {
        const { chat, expiresAt, profileId: _profileId, ...consent } = attempt;
        if (expiresAt && expiresAt > Date.now()) this.showConsent(consent, expiresAt);
        this.chat = chat;
      }
      void this.check(false);
    } catch (error) {
      this.clearPending();
      this.failed(error);
      this.message.set('This sign-in link is no longer available. Check your saved accounts first.');
    }
  }
  ngOnDestroy(): void {
    clearTimeout(this.expiryTimer);
    this.request.abort();
  }
  private storageKey(): string {
    return `personal-oauth:${this.serverId()}`;
  }
  private async send(url: string, body?: object, headers: Record<string, string> = {}): Promise<unknown> {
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
    return response.json();
  }
  protected async prepare(): Promise<void> {
    if (this.busy() || this.pending()) {
      return;
    }
    this.busy.set(true);
    this.pending.set(true);
    const command = { profileId: crypto.randomUUID(), changeRef: crypto.randomUUID() };
    this.profileId = command.profileId;
    sessionStorage.setItem(this.storageKey(), JSON.stringify({ profileId: this.profileId }));
    const expiresAt = Date.now() + handoffLifetimeMs;
    try {
      const serverId = encodeURIComponent(this.serverId());
      const raw = await this.send(`/api/my/tools/${serverId}/oauth/consent`, command);
      const consent = this.showConsent(raw, expiresAt);
      const conversation = toolsConversation(this.serverId());
      if (conversation) {
        this.chat = { conversation, profileId: command.profileId, expiresAt };
      }
      const saved = { ...consent, profileId: command.profileId, expiresAt, chat: this.chat };
      sessionStorage.setItem(this.storageKey(), JSON.stringify(saved));
    } catch (error) {
      if (error instanceof OAuthRequestRefused && [400, 401, 403].includes(error.status)) {
        this.clearPending();
        this.message.set('Sign-in was refused. Review the permissions to try again.');
      } else {
        this.failed(error);
      }
    } finally {
      this.busy.set(false);
    }
  }
  protected async check(resume: boolean): Promise<void> {
    if (this.busy() || !this.pending() || !this.profileId) return;
    this.busy.set(true);
    try {
      const body = resume ? {} : undefined;
      const headers = { 'x-opencrane-oauth-server': this.serverId(),
        'x-opencrane-oauth-profile': this.profileId };
      const raw = await this.send('/api/my/tools/oauth/completion', body, headers);
      const completion = completionSchema.parse(raw);
      if (completion.status === 'cancelled') {
        this.clearPending();
        this.message.set('Consent cancelled. Nothing was connected.');
        return;
      }
      if (completion.status !== 'connected') throw new Error('Completion unknown');
      if (completion.serverId !== this.serverId() || completion.profileId !== this.profileId) {
        throw new OAuthRequestRefused(412);
      }
      if (this.chat?.profileId === completion.profileId && this.chat.expiresAt > Date.now()) {
        this.returnTo.set(workspaceLink(this.chat.conversation));
      }
      this.clearPending();
      this.connected.set(true);
      this.message.set('Connected. Return to chat and send your request.');
      this.changed.emit();
    } catch (error) {
      this.checkFailed(error);
    } finally {
      this.busy.set(false);
    }
  }
  private checkFailed(error: unknown): void {
    if (error instanceof OAuthRequestRefused && error.status === 412) {
      this.clearPending();
      this.message.set('A sign-in in another tab replaced this one. Start again here if needed.');
      return;
    }
    if (error instanceof OAuthRequestRefused && [401, 403].includes(error.status)) {
      this.clearPending();
      this.message.set('Your access changed. Sign in again to check your saved accounts.');
      this.changed.emit();
      return;
    }
    this.checked.set(true);
    this.failed(error);
  }
  protected restart(): void {
    if (this.busy() || !this.checked() || this.consentUrl()) return;
    this.clearPending();
    this.message.set('Review the permissions again when you’re ready.');
  }
  private expire(): void {
    this.consentUrl.set('');
    this.scopes.set([]);
    this.message.set('This sign-in link has expired. Check your connection before trying again.');
  }
  private showConsent(raw: unknown, expiresAt: number) {
    const consent = consentSchema.parse(raw);
    const url = new URL(consent.consentUrl);
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new Error('Invalid consent destination');
    }
    const remaining = expiresAt - Date.now();
    if (remaining <= 0 || remaining > handoffLifetimeMs) throw new Error('Consent expired');
    this.expiryTimer = setTimeout(this.expire.bind(this), remaining);
    this.scopes.set(consent.scopes);
    this.consentUrl.set(url.href);
    this.message.set('Check the permissions below. You can cancel on the sign-in page.');
    return consent;
  }
  private clearPending(): void {
    clearTimeout(this.expiryTimer);
    this.checked.set(false);
    sessionStorage.removeItem(this.storageKey());
    this.profileId = undefined;
    this.chat = undefined;
    this.pending.set(false);
    this.consentUrl.set('');
    this.scopes.set([]);
  }
  private failed(error: unknown): void {
    if (this.request.signal.aborted) {
      return;
    }
    const category = error instanceof z.ZodError ? 'invalid_reply' : 'unavailable';
    console.warn('Personal sign-in could not finish', { category });
    this.message.set('We couldn’t confirm sign-in. Check your connection before trying again.');
  }
}
