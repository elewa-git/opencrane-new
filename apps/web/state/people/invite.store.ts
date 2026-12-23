import { signal, type Signal } from '@angular/core';
import {
  invitationChangeSchema, invitationCommandSchema, invitationEmailInputSchema,
  invitationEmailSchema,
} from '@opencrane/protocol';

type Pending = { commandId: string; memberId: string };
type Change = ReturnType<typeof invitationChangeSchema.parse>;
type Stage = 'form' | 'link' | 'unknown' | 'refused';

export class InviteStore {
  private readonly allowed: Signal<boolean>;
  private readonly accessLost: (status: number) => void;
  private readonly showInvitations: () => void;
  private readonly unavailableValue = signal(false);
  private readonly openedValue = signal(false);
  private readonly stageValue = signal<Stage>('form');
  private readonly emailValue = signal('');
  private readonly roleValue = signal<'member' | 'admin'>('member');
  private readonly errorValue = signal('');
  private readonly refusalValue = signal('');
  private readonly linkValue = signal('');
  private readonly expiresAtValue = signal('');
  private readonly copyMessageValue = signal('');
  private readonly checkingValue = signal(false);
  private readonly sendingValue = signal(false);
  private readonly statusMessageValue = signal('');
  private readonly commandReferenceValue = signal('');

  readonly unavailable = this.unavailableValue.asReadonly();
  readonly opened = this.openedValue.asReadonly();
  readonly stage = this.stageValue.asReadonly();
  readonly email = this.emailValue.asReadonly();
  readonly role = this.roleValue.asReadonly();
  readonly error = this.errorValue.asReadonly();
  readonly refusal = this.refusalValue.asReadonly();
  readonly link = this.linkValue.asReadonly();
  readonly expiresAt = this.expiresAtValue.asReadonly();
  readonly copyMessage = this.copyMessageValue.asReadonly();
  readonly checking = this.checkingValue.asReadonly();
  readonly sending = this.sendingValue.asReadonly();
  readonly statusMessage = this.statusMessageValue.asReadonly();
  readonly commandReference = this.commandReferenceValue.asReadonly();

  private pending: Pending | undefined;
  private generation = 0;

  /** Keep invite permission and navigation tied to the directory that opened this drawer. */
  constructor(allowed: Signal<boolean>, accessLost: (status: number) => void,
    showInvitations: () => void) {
    this.allowed = allowed;
    this.accessLost = accessLost;
    this.showInvitations = showInvitations;
  }

  /** Ignore replies after leaving the directory. */
  destroy(): void {
    this.generation += 1;
  }

  /** Hide the invitation and invalidate outstanding replies after losing access. */
  clearAccess(): void {
    this.generation += 1;
    this.pending = undefined;
    this.emailValue.set('');
    this.linkValue.set('');
    this.commandReferenceValue.set('');
    this.openedValue.set(false);
    this.sendingValue.set(false);
    this.checkingValue.set(false);
    this.unavailableValue.set(true);
  }

  /** Begin a new invitation only when permitted and no earlier result is pending. */
  open(): boolean {
    if (!this.allowed() || this.pending || this.unavailable()) return false;
    this.stageValue.set('form');
    this.emailValue.set('');
    this.errorValue.set('');
    this.refusalValue.set('');
    this.roleValue.set('member');
    this.openedValue.set(true);
    return true;
  }

  /** Discard the link and prevent later replies from reopening this invitation. */
  close(): void {
    this.generation += 1;
    this.openedValue.set(false);
    this.sendingValue.set(false);
    this.checkingValue.set(false);
    this.pending = undefined;
    this.linkValue.set('');
    this.copyMessageValue.set('');
  }

  /** Keep the command reference when the drawer closes on an uncertain result. */
  drawerClosed(): void {
    // Keep the command ids when an uncertain reply closes the drawer.
    if (this.stage() === 'unknown') return;
    this.close();
  }

  /** Clear any validation message for an address that has been edited. */
  emailChanged(value: string): void {
    this.emailValue.set(value);
    this.errorValue.set('');
  }

  /** Restrict new invitations to the two roles the form offers. */
  roleChanged(value: string): void {
    if (value === 'member' || value === 'admin') this.roleValue.set(value);
  }

  /** Verify that the server recognises the submitted address before inviting anyone. */
  async create(): Promise<void> {
    if (!this.opened() || !this.allowed() || this.sending() || this.pending) return;
    const normalisedEmail = this.email().trim().toLowerCase();
    const address = invitationEmailInputSchema.safeParse({ email: normalisedEmail });
    if (!address.success) {
      this.errorValue.set('Enter a valid email address.');
      return;
    }
    this.emailValue.set(normalisedEmail);
    this.sendingValue.set(true);
    const generation = this.generation;
    const identity = await this.request('/api/invitations/identity', 'POST', address.data);
    if (generation !== this.generation) return;
    if (this.handleAccess(identity)) return;
    if (identity.status === 400) {
      this.errorValue.set('Enter a valid email address.');
      this.sendingValue.set(false);
      return;
    }
    const identityResult = invitationEmailSchema.safeParse(identity.body);
    if (!identity.ok || !identityResult.success || identityResult.data.email !== normalisedEmail) {
      this.sendingValue.set(false);
      this.refuse('The address could not be checked. Nothing was created.');
      return;
    }
    await this.sendInvitation(normalisedEmail, generation);
  }

  /** Keep both identifiers so a lost reply can be checked without a second invitation. */
  private async sendInvitation(normalisedEmail: string, generation: number): Promise<void> {
    const command = invitationCommandSchema.parse({
      commandId: crypto.randomUUID(), memberId: crypto.randomUUID(), email: normalisedEmail,
      expectedSequence: 0, role: this.role(), personalAssistant: 'provision',
    });
    this.pending = { commandId: command.commandId, memberId: command.memberId };
    const created = await this.request('/api/invitations', 'POST', command);
    if (generation !== this.generation) return;
    this.sendingValue.set(false);
    if (this.handleAccess(created)) return;
    if (created.status === 409) {
      this.pending = undefined;
      this.refuse(refusalText(created.body));
      return;
    }
    if (!created.ok) {
      this.showUnknown('The request may have been recorded. Check its status.');
      return;
    }
    await this.checkStatus();
  }

  /** Read the result for the same member and command before showing a link. */
  async checkStatus(): Promise<void> {
    const pending = this.pending;
    if (!pending || this.checking()) return;
    this.checkingValue.set(true);
    const generation = this.generation;
    const url = `/api/invitations/${pending.memberId}/command-changes/${pending.commandId}`;
    const checked = await this.request(url, 'GET');
    if (generation !== this.generation) return;
    this.checkingValue.set(false);
    if (this.handleAccess(checked)) return;
    if (checked.status === 404) {
      this.showUnknown('No record yet. The invitation may still arrive.');
      return;
    }
    const parsed = invitationChangeSchema.safeParse(checked.body);
    if (!checked.ok || !parsed.success) {
      this.showUnknown('Could not check the request. Check status again.');
      return;
    }
    this.showChange(parsed.data);
  }

  /** Offer keyboard copying when the browser cannot write to the clipboard. */
  async copy(write: (value: string) => Promise<void>, select: () => void): Promise<void> {
    const value = this.link();
    if (!value) return;
    const generation = this.generation;
    try {
      await write(value);
      if (generation !== this.generation) return;
      this.copyMessageValue.set('Link copied');
    } catch {
      if (generation !== this.generation) return;
      select();
      this.copyMessageValue.set('Copy failed. The link is selected; copy it with your keyboard.');
    }
  }

  /** Show a recorded link only when the server also supplies its expiry. */
  private showChange(change: Change): void {
    if (change.status === 'recorded' && !change.result) {
      this.loseAccess(403);
      return;
    }
    if (change.status === 'recorded' && change.result) {
      if (!change.result.expiresAt) {
        this.showUnknown('The expiry could not be confirmed. Check status again.');
        return;
      }
      this.linkValue.set(change.result.link);
      this.emailValue.set(change.result.email);
      this.expiresAtValue.set(change.result.expiresAt);
      this.pending = undefined;
      this.unavailableValue.set(false);
      this.commandReferenceValue.set('');
      this.stageValue.set('link');
      this.openedValue.set(true);
      return;
    }
    if (change.status === 'refused') {
      this.pending = undefined;
      this.refuse(refusalText({ reason: change.reason }));
      return;
    }
    this.showUnknown('No record yet. The invitation may still arrive.');
  }

  /** Move an unresolved request to the Invitations tab for a later status check. */
  private showUnknown(message: string): void {
    this.unavailableValue.set(true);
    this.showInvitations();
    this.commandReferenceValue.set(this.pending?.commandId ?? '');
    this.statusMessageValue.set(message);
    this.stageValue.set('unknown');
    this.openedValue.set(false);
  }

  /** Reopen the drawer with the reason an invitation could not be issued. */
  private refuse(message: string): void {
    this.unavailableValue.set(false);
    this.refusalValue.set(message);
    this.stageValue.set('refused');
    this.openedValue.set(true);
  }

  /** Treat an expired session or a permission denial as loss of access. */
  private handleAccess(result: { status: number }): boolean {
    if (result.status !== 401 && result.status !== 403) return false;
    this.loseAccess(result.status);
    return true;
  }

  /** Clear the invitation before asking the directory to hide its details. */
  private loseAccess(status: number): void {
    this.clearAccess();
    this.accessLost(status);
  }

  /** Return access refusals immediately even if the response body stalls. */
  private async request(url: string, method: 'GET' | 'POST', body?: unknown): Promise<{
    ok: boolean; status: number; body: unknown;
  }> {
    try {
      const options: RequestInit = { method, headers: { accept: 'application/json' } };
      if (body !== undefined) {
        options.headers = { accept: 'application/json', 'content-type': 'application/json' };
        options.body = JSON.stringify(body);
      }
      const response = await fetch(url, options);
      if (response.status === 401 || response.status === 403) {
        // Return the refusal before a stalled body can leave private details visible.
        return { ok: false, status: response.status, body: undefined };
      }
      let result: unknown;
      try {
        result = await response.json();
      } catch {
        result = undefined;
      }
      return { ok: response.ok, status: response.status, body: result };
    } catch {
      return { ok: false, status: 503, body: undefined };
    }
  }
}

/** Explain known invitation conflicts without displaying a raw server reply. */
function refusalText(body: unknown): string {
  const reason = typeof body === 'object' && body !== null && 'reason' in body
    ? body.reason : undefined;
  if (reason === 'identity_mismatch') {
    return "This email already has an invitation. Renewing it isn't available yet. Nothing was created.";
  }
  if (reason === 'already_member') return 'This person is already a member. Nothing was created.';
  if (reason === 'access_removed') return 'This person was removed. Nothing was created.';
  if (reason === 'concurrent_change') return 'The invitation changed. Nothing was created.';
  return 'The invitation was refused. Nothing was created.';
}
