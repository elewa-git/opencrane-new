import { PersonalOAuth } from './personal-oauth.component';
import { toolsConversation, workspaceLink } from '../../../settings/pages';
import { ChangeDetectionStrategy, Component, ElementRef, input, output, signal, ViewChild,
  type OnChanges, type OnDestroy, type OnInit, type SimpleChanges } from '@angular/core';
import { personalConnectionSettingsSchema, personalProfileMetadataSchema, personalKeyCommandSchema,
  recordIdSchema,
  type PersonalProfileMetadata } from '@opencrane/protocol';
import { z } from 'zod';

const stringSchema = z.string();
const changeRefSchema = stringSchema.uuid();
const integerSchema = z.int();
const positiveIntegerSchema = integerSchema.positive();
const pendingSchema = z.object({
  kind: z.enum(['key', 'selection']),
  profileId: recordIdSchema,
  changeRef: changeRefSchema,
});
const savedSchema = z.object({
  status: z.enum(['verified', 'saved_unverified']),
  sequence: positiveIntegerSchema,
  changeRef: z.string(),
});
const changeSchema = z.object({ status: z.literal('confirmed'), changeRef: z.string() });
const selectionSchema = z.object({ status: z.literal('selected'), changeRef: z.string() });
type Pending = z.infer<typeof pendingSchema>;

@Component({
  selector: 'oc-personal-key',
  imports: [PersonalOAuth],
  templateUrl: './personal-key.component.html',
  styles: `:host { display: block; margin-block: 1.5rem; }
    form { display: grid; gap: .75rem; max-width: 36rem; }
    input { min-width: 0; width: 100%; box-sizing: border-box; padding: .75rem; }
    button { padding: .65rem 1rem; justify-self: start; }
    a { display: inline-flex; align-items: center; min-height: 44px; margin-bottom: 12px;
      color: var(--oc-accent-dark); font-weight: 600; }
    p { overflow-wrap: anywhere; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalKey implements OnInit, OnDestroy, OnChanges {
  readonly serverId = input.required<string>();
  readonly profile = input<PersonalProfileMetadata | null>(null);
  readonly profileSaved = output<PersonalProfileMetadata>();
  readonly changed = output();
  @ViewChild('keyInput') private keyInput?: ElementRef<HTMLInputElement>;
  @ViewChild('status') private status?: ElementRef<HTMLParagraphElement>;
  protected readonly settings = signal<z.infer<typeof personalConnectionSettingsSchema> | null>(null);
  protected readonly pending = signal<Pending | null>(null);
  protected readonly busy = signal(false);
  protected readonly returnTo = signal('');
  protected readonly message = signal('Checking connection settings…');
  private request = new AbortController();

  /** Recover only a valid unfinished change before checking how this server connects. */
  ngOnInit(): void {
    const stored = sessionStorage.getItem(this.storageKey());
    if (stored) {
      try {
        const raw: unknown = JSON.parse(stored);
        const parsed = pendingSchema.parse(raw);
        this.pending.set(parsed);
      } catch {
        sessionStorage.removeItem(this.storageKey());
      }
    }
    void this.loadSettings();
  }

  /** Clear the previous tool’s key input and pending requests before loading another connection. */
  ngOnChanges(changes: SimpleChanges): void {
    const serverChange = changes['serverId'];
    if (!serverChange || serverChange.firstChange) {
      return;
    }
    this.clearInput();
    this.request.abort();
    this.request = new AbortController();
    this.settings.set(null);
    this.returnTo.set('');
    this.pending.set(null);
    void this.loadSettings();
  }

  /** Remove the key from the form before cancelling the remaining requests. */
  ngOnDestroy(): void {
    this.clearInput();
    this.request.abort();
  }

  /** Keep an unfinished selection with its own server in this tab. */
  private storageKey(): string {
    return `personal-key:${this.serverId()}`;
  }

  /** Use the current server ID as one escaped part of the request path. */
  private baseUrl(): string {
    return `/api/my/tools/${encodeURIComponent(this.serverId())}`;
  }

  /** Prevent the form from retaining a key after use or a change in access. */
  private clearInput(): void {
    if (this.keyInput) {
      this.keyInput.nativeElement.value = '';
    }
  }

  /** Check the server identity before showing connection settings or an unfinished change. */
  private async loadSettings(): Promise<void> {
    try {
      const response = await this.get(`${this.baseUrl()}/connection`);
      const raw: unknown = await response.json();
      if (this.request.signal.aborted) {
        return;
      }
      const settings = personalConnectionSettingsSchema.parse(raw);
      if (settings.serverId !== this.serverId()) {
        throw new Error('Wrong server');
      }
      this.settings.set(settings);
      if (this.pending()) {
        this.message.set('Outcome unknown. Check the original change.');
      } else if (!this.returnTo() && settings.authentication !== 'oauth') {
        this.message.set('We’ll check which account this key belongs to before you choose it.');
        requestAnimationFrame(this.focusInput.bind(this));
      }
    } catch {
      if (this.request.signal.aborted) {
        return;
      }
      this.settings.set(null);
      this.message.set('We couldn’t check how to connect this app. Try again later.');
    }
  }

  /** Let the person type as soon as the key field appears. */
  private focusInput(): void {
    this.keyInput?.nativeElement.focus();
  }

  /**
   * Keep only the change references needed after a reload, leaving the key out of browser
   * storage.
   */
  private remember(pending: Pending): void {
    const stored = JSON.stringify(pending);
    sessionStorage.setItem(this.storageKey(), stored);
    this.returnTo.set('');
    this.pending.set(pending);
  }

  /** Discard the reference once the original outcome is known. */
  private forget(): void {
    sessionStorage.removeItem(this.storageKey());
    this.pending.set(null);
  }

  /** Read current connection details without reusing a cached reply. */
  private async get(url: string): Promise<Response> {
    const options: RequestInit = { cache: 'no-store', signal: this.request.signal };
    const response = await fetch(url, options);
    this.requireSuccess(response);
    return response;
  }

  /** Clear private details and end the visit when access is refused. */
  private requireSuccess(response: Response): void {
    if (response.status === 401 || response.status === 403) {
      this.clearInput();
      this.settings.set(null);
      this.forget();
      this.request.abort();
      this.message.set('Access changed. Connection details were cleared.');
    }
    if (!response.ok) {
      throw new Error('Connection unavailable');
    }
  }

  /** Keep an uncertain save available for a check and reload conflicts before another choice. */
  private async post(path: string, body: object): Promise<unknown> {
    const signal = AbortSignal.any([this.request.signal, AbortSignal.timeout(30_000)]);
    const options: RequestInit = {
      method: 'POST',
      cache: 'no-store',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    };
    const response = await fetch(`${this.baseUrl()}/${path}`, options);
    if (response.status === 409 && this.pending()?.kind === 'selection') {
      this.forget();
      await this.loadSettings();
      this.message.set('Selection changed in another tab. Choose Use this key again.');
    }
    if (response.status === 422) {
      this.forget();
      this.message.set('Identity not verified. Check your key and try again.');
    }
    this.requireSuccess(response);
    return response.json() as Promise<unknown>;
  }

  /** Clear the input before checking the key and sending it once for this profile. */
  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const settings = this.settings();
    if (!settings || this.busy() || this.pending()) {
      return;
    }
    const material = this.keyInput?.nativeElement.value ?? '';
    // Clear the key before validation or the request so it does not stay in the page after reading it.
    this.clearInput();
    const validation = personalKeyCommandSchema.shape.material.safeParse(material);
    if (!validation.success) {
      this.message.set('Enter a single API key without spaces or line breaks.');
      return;
    }
    const pending: Pending = {
      kind: 'key',
      profileId: crypto.randomUUID(),
      changeRef: crypto.randomUUID(),
    };
    this.remember(pending);
    this.busy.set(true);
    this.message.set('Checking and saving your key…');
    try {
      const body = {
        action: 'create',
        connectionId: settings.connectionId,
        changeRef: pending.changeRef,
        expectedSequence: 0,
        expectedGeneration: 0,
        material,
      };
      const raw = await this.post(`profiles/${pending.profileId}/key`, body);
      if (this.request.signal.aborted) {
        return;
      }
      const receipt = savedSchema.parse(raw);
      if (receipt.changeRef !== pending.changeRef) {
        throw new Error('Wrong change');
      }
      await this.saved(pending);
    } catch {
      if (!this.request.signal.aborted && this.pending()) {
        this.message.set('Outcome unknown. Check the original change before saving another key.');
      }
    } finally {
      this.clearInput();
      this.busy.set(false);
    }
  }

  /** Show a verified account only after matching both the server and the profile. */
  private async saved(pending: Pending): Promise<void> {
    const response = await this.get(`${this.baseUrl()}/profiles/${pending.profileId}`);
    const raw: unknown = await response.json();
    if (this.request.signal.aborted) {
      return;
    }
    const profile = personalProfileMetadataSchema.parse(raw);
    if (profile.serverId !== this.serverId() || profile.profileId !== pending.profileId) {
      throw new Error('Wrong profile');
    }
    this.profileSaved.emit(profile);
    this.forget();
    if (profile.status === 'verified') {
      this.message.set(`Verified as ${profile.accountLabel ?? 'your account'}. Choose Use this key.`);
    } else {
      this.message.set('Identity not verified. This key cannot be used.');
    }
    this.status?.nativeElement.focus();
  }

  /** Select the verified profile against the last known selection and profile revisions. */
  protected async use(): Promise<void> {
    const profile = this.profile();
    const settings = this.settings();
    if (!profile || profile.status !== 'verified' || profile.adminBlocked ||
        !settings || this.busy() || this.pending()) {
      return;
    }
    const pending: Pending = {
      kind: 'selection',
      profileId: profile.profileId,
      changeRef: crypto.randomUUID(),
    };
    this.remember(pending);
    this.busy.set(true);
    try {
      const body = {
        action: 'select',
        connectionId: settings.connectionId,
        profileId: profile.profileId,
        profileRevision: profile.profileRevision,
        changeRef: pending.changeRef,
        expectedSequence: settings.selectionRevision,
      };
      const raw = await this.post('selection', body);
      const receipt = selectionSchema.parse(raw);
      if (receipt.changeRef !== pending.changeRef) {
        throw new Error('Wrong change');
      }
      this.selected();
    } catch {
      if (!this.request.signal.aborted && this.pending()) {
        this.message.set('Outcome unknown. Check status.');
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** Offer the way back to chat only after the server confirms the selected key. */
  private selected(): void {
    if (this.request.signal.aborted) {
      return;
    }
    this.forget();
    this.message.set('This key is selected. Return to chat and send your request.');
    this.returnTo.set(workspaceLink(toolsConversation(this.serverId())));
    this.changed.emit();
    void this.loadSettings();
  }

  /** Check the original key or selection reference without sending the change again. */
  protected async checkStatus(): Promise<void> {
    const pending = this.pending();
    if (!pending || this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      let path = `profiles/${pending.profileId}/changes/${pending.changeRef}`;
      if (pending.kind === 'selection') {
        path = `selection/changes/${pending.changeRef}`;
      }
      const response = await this.get(`${this.baseUrl()}/${path}`);
      const raw: unknown = await response.json();
      const receipt = changeSchema.parse(raw);
      if (receipt.changeRef !== pending.changeRef) {
        throw new Error('Wrong change');
      }
      if (pending.kind === 'selection') {
        this.selected();
      } else {
        await this.saved(pending);
      }
    } catch {
      if (!this.request.signal.aborted) {
        this.message.set('Still unknown. Check again later.');
      }
    } finally {
      this.busy.set(false);
    }
  }
}
