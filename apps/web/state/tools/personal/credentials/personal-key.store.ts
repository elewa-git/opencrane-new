/** @file Check a member’s personal key and let them choose the verified account. */

import { signal, type Signal } from '@angular/core';
import type { z } from 'zod';
import {
  personalConnectionSettingsSchema,
  personalProfileMetadataSchema,
  personalKeyCommandSchema,
  pendingPersonalKeySchema,
  savedPersonalKeySchema,
  personalKeyChangeSchema,
  personalKeySelectionSchema,
  type connectionSelectionBodySchema,
} from '@opencrane/protocol-tools-personal';
import type {
  PendingPersonalKey,
  PersonalConnectionSettings,
  PersonalProfileMetadata
} from '@opencrane/protocol-tools-personal/types';
import { toolsConversation, workspaceLink } from '../../../navigation/personal-pages';

/** Give the store access to the form only when submitting a key or reporting a result. */
export interface PersonalKeyControls {
  /** Read the typed key at submission time. */
  readInput(): string;
  /** Remove the key from the field as soon as it is no longer needed. */
  clearInput(): void;
  /** Return focus to the key field for another attempt. */
  focusInput(): void;
  /** Move focus to the result so a screen reader announces it. */
  focusStatus(): void;
  /** Show the verified profile before the member decides to use it. */
  profileSaved(profile: PersonalProfileMetadata): void;
  /** Refresh the surrounding list when the account selection changes. */
  changed(): void;
}

/** Keep key verification, account selection and lost replies tied to the chosen tool. */
export class PersonalKeyStore {
  private readonly serverId: Signal<string>;
  private readonly profile: Signal<PersonalProfileMetadata | null>;
  private readonly controls: PersonalKeyControls;
  private request = new AbortController();
  private readonly settingsValue = signal<PersonalConnectionSettings | null>(null);
  private readonly pendingValue = signal<PendingPersonalKey | null>(null);
  private readonly busyValue = signal(false);
  private readonly returnToValue = signal('');
  private readonly messageValue = signal('Checking connection settings…');

  /** Expose the checked sign-in options for this tool. */
  readonly settings = this.settingsValue.asReadonly();
  /** Remember which command to check when a reply goes missing. */
  readonly pending = this.pendingValue.asReadonly();
  /** Prevent overlapping attempts while waiting for the server. */
  readonly busy = this.busyValue.asReadonly();
  /** Link back to the conversation that requested the account. */
  readonly returnTo = this.returnToValue.asReadonly();
  /** Explain the current step or the result of the last check. */
  readonly message = this.messageValue.asReadonly();

  /** Read the key only at submission and leave the password field with the form. */
  constructor(
    serverId: Signal<string>,
    profile: Signal<PersonalProfileMetadata | null>,
    controls: PersonalKeyControls,
  ) {
    this.serverId = serverId;
    this.profile = profile;
    this.controls = controls;
  }

  /** Recover only a valid unfinished change before checking how this server connects. */
  start(): void {
    const stored = sessionStorage.getItem(this.storageKey());
    if (stored) {
      try {
        const parsed = pendingPersonalKeySchema.parse(JSON.parse(stored));
        this.pendingValue.set(parsed);
      } catch {
        sessionStorage.removeItem(this.storageKey());
      }
    }
    void this.loadSettings();
  }

  /** Clear the previous tool’s key input and pending requests before loading another connection. */
  serverChanged(): void {
    this.controls.clearInput();
    this.request.abort();
    this.request = new AbortController();
    this.settingsValue.set(null);
    this.returnToValue.set('');
    this.pendingValue.set(null);
    void this.loadSettings();
  }

  /** Remove the key from the form before cancelling the remaining requests. */
  close(): void {
    this.controls.clearInput();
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

  /** Check the server identity before showing connection settings or an unfinished change. */
  private async loadSettings(): Promise<void> {
    try {
      const url = `${this.baseUrl()}/connection`;
      const settings = await this.get(url, personalConnectionSettingsSchema);
      if (this.request.signal.aborted) {
        return;
      }
      if (settings.serverId !== this.serverId()) {
        throw new Error('Wrong server');
      }
      this.settingsValue.set(settings);
      if (this.pending()) {
        this.messageValue.set('Outcome unknown. Check the original change.');
      } else if (!this.returnTo() && settings.authentication !== 'oauth') {
        this.messageValue.set('We’ll check which account this key belongs to before you choose it.');
        this.controls.focusInput();
      }
    } catch {
      if (this.request.signal.aborted) {
        return;
      }
      this.settingsValue.set(null);
      this.messageValue.set('We couldn’t check how to connect this app. Try again later.');
    }
  }

  /**
   * Keep only the change references needed after a reload, leaving the key out of browser
   * storage.
   */
  private remember(pending: PendingPersonalKey): void {
    const stored = JSON.stringify(pending);
    sessionStorage.setItem(this.storageKey(), stored);
    this.returnToValue.set('');
    this.pendingValue.set(pending);
  }

  /** Discard the reference once the original outcome is known. */
  private forget(): void {
    sessionStorage.removeItem(this.storageKey());
    this.pendingValue.set(null);
  }

  /** Check fresh connection details against the contract for the requested operation. */
  private async get<Reply, Input>(url: string, schema: z.ZodType<Reply, Input>): Promise<Reply>
  {
    const options: RequestInit = { cache: 'no-store', signal: this.request.signal };
    const response = await fetch(url, options);
    this.requireSuccess(response);
    return schema.parse(await response.json());
  }

  /** Clear private details and end the visit when access is refused. */
  private requireSuccess(response: Response): void {
    if (response.status === 401 || response.status === 403) {
      this.controls.clearInput();
      this.settingsValue.set(null);
      this.forget();
      this.request.abort();
      this.messageValue.set('Access changed. Connection details were cleared.');
    }
    if (!response.ok) {
      throw new Error('Connection unavailable');
    }
  }

  /** Keep an uncertain save available for a check and reload conflicts before another choice. */
  private async post<Reply, Input>(
    path: string,
    body: z.input<typeof personalKeyCommandSchema> | z.input<typeof connectionSelectionBodySchema>,
    schema: z.ZodType<Reply, Input>,
  ): Promise<Reply>
  {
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
      this.messageValue.set('Selection changed in another tab. Choose Use this key again.');
    }
    if (response.status === 422) {
      this.forget();
      this.messageValue.set('Identity not verified. Check your key and try again.');
    }
    this.requireSuccess(response);
    return schema.parse(await response.json());
  }

  /** Clear the input before checking the key and sending it once for this profile. */
  async save(): Promise<void> {
    const settings = this.settings();
    if (!settings || this.busy() || this.pending()) {
      return;
    }
    const material = this.controls.readInput();
    // Clear the key before validation or the request so it does not stay in the page after reading it.
    this.controls.clearInput();
    const validation = personalKeyCommandSchema.shape.material.safeParse(material);
    if (!validation.success) {
      this.messageValue.set('Enter a single API key without spaces or line breaks.');
      return;
    }
    const pending: PendingPersonalKey = {
      kind: 'key',
      profileId: crypto.randomUUID(),
      changeRef: crypto.randomUUID(),
    };
    this.remember(pending);
    this.busyValue.set(true);
    this.messageValue.set('Checking and saving your key…');
    try {
      const body: z.input<typeof personalKeyCommandSchema> = {
        action: 'create',
        connectionId: settings.connectionId,
        changeRef: pending.changeRef,
        expectedSequence: 0,
        expectedGeneration: 0,
        material,
      };
      const path = `profiles/${pending.profileId}/key`;
      const receipt = await this.post(path, body, savedPersonalKeySchema);
      if (this.request.signal.aborted) {
        return;
      }
      if (receipt.changeRef !== pending.changeRef) {
        throw new Error('Wrong change');
      }
      await this.saved(pending);
    } catch {
      if (!this.request.signal.aborted && this.pending()) {
        this.messageValue.set('Outcome unknown. Check the original change before saving another key.');
      }
    } finally {
      this.controls.clearInput();
      this.busyValue.set(false);
    }
  }

  /** Show a verified account only after matching both the server and the profile. */
  private async saved(pending: PendingPersonalKey): Promise<void> {
    const url = `${this.baseUrl()}/profiles/${pending.profileId}`;
    const profile = await this.get(url, personalProfileMetadataSchema);
    if (this.request.signal.aborted) {
      return;
    }
    if (profile.serverId !== this.serverId() || profile.profileId !== pending.profileId) {
      throw new Error('Wrong profile');
    }
    this.controls.profileSaved(profile);
    this.forget();
    if (profile.status === 'verified') {
      this.messageValue.set(`Verified as ${profile.accountLabel ?? 'your account'}. Choose Use this key.`);
    } else {
      this.messageValue.set('Identity not verified. This key cannot be used.');
    }
    this.controls.focusStatus();
  }

  /** Select the verified profile against the last known selection and profile revisions. */
  async use(): Promise<void> {
    const profile = this.profile();
    const settings = this.settings();
    if (!profile || profile.status !== 'verified' || profile.adminBlocked ||
        !settings || this.busy() || this.pending()) {
      return;
    }
    const pending: PendingPersonalKey = {
      kind: 'selection',
      profileId: profile.profileId,
      changeRef: crypto.randomUUID(),
    };
    this.remember(pending);
    this.busyValue.set(true);
    try {
      const body: z.input<typeof connectionSelectionBodySchema> = {
        action: 'select',
        connectionId: settings.connectionId,
        profileId: profile.profileId,
        profileRevision: profile.profileRevision,
        changeRef: pending.changeRef,
        expectedSequence: settings.selectionRevision,
      };
      const receipt = await this.post('selection', body, personalKeySelectionSchema);
      if (receipt.changeRef !== pending.changeRef) {
        throw new Error('Wrong change');
      }
      this.selected();
    } catch {
      if (!this.request.signal.aborted && this.pending()) {
        this.messageValue.set('Outcome unknown. Check status.');
      }
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Offer the way back to chat only after the server confirms the selected key. */
  private selected(): void {
    if (this.request.signal.aborted) {
      return;
    }
    this.forget();
    this.messageValue.set('This key is selected. Return to chat and send your request.');
    this.returnToValue.set(workspaceLink(toolsConversation(this.serverId())));
    this.controls.changed();
    void this.loadSettings();
  }

  /** Check the original key or selection reference without sending the change again. */
  async checkStatus(): Promise<void> {
    const pending = this.pending();
    if (!pending || this.busy()) {
      return;
    }
    this.busyValue.set(true);
    try {
      let path = `profiles/${pending.profileId}/changes/${pending.changeRef}`;
      if (pending.kind === 'selection') {
        path = `selection/changes/${pending.changeRef}`;
      }
      const receipt = await this.get(`${this.baseUrl()}/${path}`, personalKeyChangeSchema);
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
        this.messageValue.set('Still unknown. Check again later.');
      }
    } finally {
      this.busyValue.set(false);
    }
  }
}
