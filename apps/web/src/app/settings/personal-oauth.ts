import { personalOAuthConsentSchema as consentSchema,
  personalOAuthCompletionSchema as completionSchema, recordIdSchema } from '@opencrane/protocol';
import { ChangeDetectionStrategy, Component, input, output, signal,
  type OnInit, type OnDestroy } from '@angular/core';
import { z } from 'zod';
import { toolsConversation, workspaceLink } from './pages';

const chatSchema = z.strictObject({
  conversation: recordIdSchema, profileId: z.uuid(), expiresAt: z.int().positive(),
});
const savedConsentSchema = consentSchema.extend({ chat: chatSchema.optional() });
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
    } @else if (pending()) {
      <button type="button" (click)="check(true)" [disabled]="busy()">Check connection</button>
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
  protected readonly connected = signal(false);
  protected readonly consentUrl = signal('');
  protected readonly scopes = signal<string[]>([]);
  protected readonly message = signal('See what the app asks for before you sign in.');
  protected readonly returnTo = signal('/workspace');
  private chat: z.infer<typeof chatSchema> | undefined;
  private readonly request = new AbortController();

  ngOnInit(): void {
    const saved = sessionStorage.getItem(this.storageKey());
    if (saved) {
      this.pending.set(true);
      if (saved !== 'pending') {
        try {
          const raw: unknown = JSON.parse(saved);
          const { chat, ...consent } = savedConsentSchema.parse(raw);
          this.showConsent(consent);
          this.chat = chat;
        } catch (error) {
          this.failed(error);
        }
      }
      void this.check(false);
    }
  }
  ngOnDestroy(): void {
    this.request.abort();
  }
  private storageKey(): string {
    return `personal-oauth:${this.serverId()}`;
  }
  private async send(url: string, body?: object): Promise<unknown> {
    const options: RequestInit = { cache: 'no-store', signal: this.request.signal };
    if (body) {
      options.method = 'POST';
      options.headers = { 'content-type': 'application/json' };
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
    sessionStorage.setItem(this.storageKey(), 'pending');
    const command = { profileId: crypto.randomUUID(), changeRef: crypto.randomUUID() };
    try {
      const serverId = encodeURIComponent(this.serverId());
      const raw = await this.send(`/api/my/tools/${serverId}/oauth/consent`, command);
      const consent = this.showConsent(raw);
      const conversation = toolsConversation(this.serverId());
      if (conversation) {
        this.chat = { conversation, profileId: command.profileId, expiresAt: Date.now() + handoffLifetimeMs };
      }
      sessionStorage.setItem(this.storageKey(), JSON.stringify({ ...consent, chat: this.chat }));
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
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      const body = resume ? {} : undefined;
      const raw = await this.send('/api/my/tools/oauth/completion', body);
      const completion = completionSchema.parse(raw);
      if (completion.status === 'cancelled') {
        this.clearPending();
        this.message.set('Consent cancelled. Nothing was connected.');
        return;
      }
      if (completion.status !== 'connected' || completion.serverId !== this.serverId()) {
        throw new Error('Completion unknown');
      }
      if (this.chat?.profileId === completion.profileId && this.chat.expiresAt > Date.now()) {
        this.returnTo.set(workspaceLink(this.chat.conversation));
      }
      this.clearPending();
      this.connected.set(true);
      this.message.set('Connected. Return to chat and send your request.');
      this.changed.emit();
    } catch (error) {
      this.failed(error);
    } finally {
      this.busy.set(false);
    }
  }
  private showConsent(raw: unknown) {
    const consent = consentSchema.parse(raw);
    const url = new URL(consent.consentUrl);
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new Error('Invalid consent destination');
    }
    this.scopes.set(consent.scopes);
    this.consentUrl.set(url.href);
    this.message.set('Check the permissions below. You can cancel on the sign-in page.');
    return consent;
  }
  private clearPending(): void {
    sessionStorage.removeItem(this.storageKey());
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
    this.message.set('Connection not confirmed. Check the original connection before trying again.');
  }
}
