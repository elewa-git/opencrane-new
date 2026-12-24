/** @file Keep an invitation draft and recover the original link after a lost reply. */

import { signal, type Signal } from '@angular/core';
import {
  invitationChangeSchema, invitationCommandSchema, invitationEmailInputSchema,
  invitationEmailSchema, memberChangeConflictSchema,
} from '@opencrane/protocol';
import type { z } from 'zod';
import {
  InviteConflict, InviteStage, type Address, type Change, type InvitationCommand,
  type InviteReply, type Pending,
} from './invite.types';

const noReference = '';
const invitationMethods = {
  /** Retrieve the status of an existing invitation. */
  Read: 'GET',
  /** Check an address or issue a new invitation. */
  Submit: 'POST',
} as const;
type InvitationMethod = typeof invitationMethods[keyof typeof invitationMethods];

const changeStatus = invitationChangeSchema.shape.status.enum;
const role = invitationCommandSchema.shape.role.enum;
const assistant = invitationCommandSchema.shape.personalAssistant.enum;

/** Validate the address and follow one invitation while the drawer is open. */
export class InviteStore
{
  private readonly allowed: Signal<boolean>;
  private readonly accessLost: (status: number) => void;
  private readonly showInvitations: () => void;
  private readonly unavailableValue = signal(false);
  private readonly openerValue = signal<HTMLButtonElement | undefined>(undefined);
  private readonly openedValue = signal(false);
  private readonly stageValue = signal<InviteStage>(InviteStage.Form);
  private readonly emailValue = signal('');
  private readonly roleValue = signal<InvitationCommand['role']>(role.member);
  private readonly errorValue = signal('');
  private readonly refusalValue = signal('');
  private readonly linkValue = signal('');
  private readonly expiresAtValue = signal('');
  private readonly copyMessageValue = signal('');
  private readonly checkingValue = signal(false);
  private readonly sendingValue = signal(false);
  private readonly statusMessageValue = signal('');
  private readonly commandReferenceValue = signal('');

  /** Indicate when the invitation action cannot be used. */
  readonly unavailable = this.unavailableValue.asReadonly();
  /** Choose only roles that the invitation command accepts. */
  readonly roles = role;
  /** Return focus to the button that opened this instance of the drawer. */
  readonly opener = this.openerValue.asReadonly();
  /** Indicate when the drawer should be visible. */
  readonly opened = this.openedValue.asReadonly();
  /** Choose between the form, link, refusal and recovery actions. */
  readonly stage = this.stageValue.asReadonly();
  /** Show the address currently being edited. */
  readonly email = this.emailValue.asReadonly();
  /** Show which role the invitation would grant. */
  readonly role = this.roleValue.asReadonly();
  /** Explain which field needs correction before sending. */
  readonly error = this.errorValue.asReadonly();
  /** Explain a refusal the administrator can act on. */
  readonly refusal = this.refusalValue.asReadonly();
  /** Expose the confirmed link for copying. */
  readonly link = this.linkValue.asReadonly();
  /** Show when the saved invitation will expire. */
  readonly expiresAt = this.expiresAtValue.asReadonly();
  /** Explain the result of a copy request. */
  readonly copyMessage = this.copyMessageValue.asReadonly();
  /** Keep status requests from overlapping. */
  readonly checking = this.checkingValue.asReadonly();
  /** Disable repeated submissions while sending. */
  readonly sending = this.sendingValue.asReadonly();
  /** Explain what remains to be checked after submission. */
  readonly statusMessage = this.statusMessageValue.asReadonly();
  /** Show the original reference for an unconfirmed invitation. */
  readonly commandReference = this.commandReferenceValue.asReadonly();

  private pending: Pending | undefined;
  private generation = 0;

  /** Keep invite permission and navigation tied to the directory that opened this drawer. */
  constructor(allowed: Signal<boolean>, accessLost: (status: number) => void,
    showInvitations: () => void)
  {
    this.allowed = allowed;
    this.accessLost = accessLost;
    this.showInvitations = showInvitations;
  }

  /** Ignore replies after leaving the directory. */
  destroy(): void
  {
    this.openerValue.set(undefined);
    this.generation += 1;
  }

  /** Hide the invitation and invalidate outstanding replies after losing access. */
  clearAccess(): void
  {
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
  open(opener?: HTMLButtonElement): boolean
  {
    if (!this.allowed() || this.pending || this.unavailable())
      return false;
    this.openerValue.set(opener);
    this.stageValue.set(InviteStage.Form);
    this.emailValue.set('');
    this.errorValue.set('');
    this.refusalValue.set('');
    this.roleValue.set(role.member);
    this.openedValue.set(true);
    return true;
  }

  /** Discard the link and prevent later replies from reopening this invitation. */
  close(): void
  {
    this.generation += 1;
    this.openedValue.set(false);
    this.sendingValue.set(false);
    this.checkingValue.set(false);
    this.pending = undefined;
    this.linkValue.set('');
    this.copyMessageValue.set('');
  }

  /** Keep the command reference when the drawer closes on an uncertain result. */
  drawerClosed(): void
  {
    // Keep the command ids when an uncertain reply closes the drawer.
    if (this.stage() === InviteStage.Uncertain)
      return;
    this.close();
  }

  /** Clear any validation message for an address that has been edited. */
  emailChanged(value: string): void
  {
    this.emailValue.set(value);
    this.errorValue.set('');
  }

  /** Restrict new invitations to the two roles the form offers. */
  roleChanged(value: string): void
  {
    if (value === role.member || value === role.admin)
      this.roleValue.set(value);
  }

  /** Verify that the server recognises the submitted address before inviting anyone. */
  async create(): Promise<void>
  {
    if (!this.opened() || !this.allowed() || this.sending() || this.pending)
      return;
    const rawEmail = this.email();
    const trimmedEmail = rawEmail.trim();
    const normalisedEmail = trimmedEmail.toLowerCase();
    const address = invitationEmailInputSchema.safeParse({ email: normalisedEmail });
    if (!address.success)
    {
      this.errorValue.set('Enter a valid email address.');
      return;
    }
    this.emailValue.set(normalisedEmail);
    this.sendingValue.set(true);
    const generation = this.generation;
    const identity = await this.request(
      '/api/invitations/identity', invitationMethods.Submit, invitationEmailSchema, address.data,
    );
    if (generation !== this.generation)
      return;
    if (this.handleAccess(identity.status))
      return;
    if (identity.status === 400)
    {
      this.errorValue.set('Enter a valid email address.');
      this.sendingValue.set(false);
      return;
    }
    if (!identity.ok || identity.body?.email !== normalisedEmail)
    {
      this.sendingValue.set(false);
      this.refuse('The address could not be checked. Nothing was created.');
      return;
    }
    await this.sendInvitation(normalisedEmail, generation);
  }

  /** Keep both identifiers so a lost reply can be checked without a second invitation. */
  private async sendInvitation(normalisedEmail: string, generation: number): Promise<void>
  {
    const command = invitationCommandSchema.parse({
      commandId: crypto.randomUUID(), memberId: crypto.randomUUID(), email: normalisedEmail,
      expectedSequence: 0, role: this.role(), personalAssistant: assistant.provision,
    });
    this.pending = { commandId: command.commandId, memberId: command.memberId };
    // Only a refusal can be explained here. Read a successful command back before showing a link.
    const created = await this.request(
      '/api/invitations', invitationMethods.Submit, memberChangeConflictSchema, command,
    );
    if (generation !== this.generation)
      return;
    this.sendingValue.set(false);
    if (this.handleAccess(created.status))
      return;
    if (created.status === 409)
    {
      this.pending = undefined;
      this.refuse(refusalText(created.body?.reason));
      return;
    }
    if (!created.ok)
    {
      this.showUnknown('The request may have been recorded. Check its status.');
      return;
    }
    await this.checkStatus();
  }

  /** Read the result for the same member and command before showing a link. */
  async checkStatus(): Promise<void>
  {
    const pending = this.pending;
    if (!pending || this.checking())
      return;
    this.checkingValue.set(true);
    const generation = this.generation;
    const url = `/api/invitations/${pending.memberId}/command-changes/${pending.commandId}`;
    const checked = await this.request(url, invitationMethods.Read, invitationChangeSchema);
    if (generation !== this.generation)
      return;
    this.checkingValue.set(false);
    if (this.handleAccess(checked.status))
      return;
    if (checked.status === 404)
    {
      this.showUnknown('No record yet. The invitation may still arrive.');
      return;
    }
    if (!checked.ok || !checked.body)
    {
      this.showUnknown('Could not check the request. Check status again.');
      return;
    }
    this.showChange(checked.body);
  }

  /** Offer keyboard copying when the browser cannot write to the clipboard. */
  async copy(write: (value: string) => Promise<void>, select: () => void): Promise<void>
  {
    const value = this.link();
    if (!value)
      return;
    const generation = this.generation;
    try
    {
      await write(value);
      if (generation !== this.generation)
        return;
      this.copyMessageValue.set('Link copied');
    }
    catch
    {
      if (generation !== this.generation)
        return;
      select();
      this.copyMessageValue.set('Copy failed. The link is selected; copy it with your keyboard.');
    }
  }

  /** Show a recorded link only when the server also supplies its expiry. */
  private showChange(change: Change): void
  {
    if (change.status === changeStatus.recorded && !change.result)
    {
      this.loseAccess(403);
      return;
    }
    if (change.status === changeStatus.recorded && change.result)
    {
      if (!change.result.expiresAt)
      {
        this.showUnknown('The expiry could not be confirmed. Check status again.');
        return;
      }
      this.linkValue.set(change.result.link);
      this.emailValue.set(change.result.email);
      this.expiresAtValue.set(change.result.expiresAt);
      this.pending = undefined;
      this.unavailableValue.set(false);
      this.commandReferenceValue.set('');
      this.stageValue.set(InviteStage.Link);
      this.openedValue.set(true);
      return;
    }
    if (change.status === changeStatus.refused)
    {
      this.pending = undefined;
      this.refuse(refusalText(change.reason));
      return;
    }
    this.showUnknown('No record yet. The invitation may still arrive.');
  }

  /** Move an unresolved request to the Invitations tab for a later status check. */
  private showUnknown(message: string): void
  {
    this.unavailableValue.set(true);
    this.showInvitations();
    this.commandReferenceValue.set(this.pending?.commandId ?? noReference);
    this.statusMessageValue.set(message);
    this.stageValue.set(InviteStage.Uncertain);
    this.openedValue.set(false);
  }

  /** Reopen the drawer with the reason an invitation could not be issued. */
  private refuse(message: string): void
  {
    this.unavailableValue.set(false);
    this.refusalValue.set(message);
    this.stageValue.set(InviteStage.Refused);
    this.openedValue.set(true);
  }

  /** Treat an expired session or a permission denial as loss of access. */
  private handleAccess(status: number): boolean
  {
    if (status !== 401 && status !== 403)
      return false;
    this.loseAccess(status);
    return true;
  }

  /** Clear the invitation before asking the directory to hide its details. */
  private loseAccess(status: number): void
  {
    this.clearAccess();
    this.accessLost(status);
  }

  /** Return access refusals immediately even if the response body stalls. */
  private async request<T>(
    url: string, method: InvitationMethod,
    schema: z.ZodType<T>, body?: Address | InvitationCommand,
  ): Promise<InviteReply<T>>
  {
    try
    {
      const options: RequestInit = { method, headers: { accept: 'application/json' } };
      if (body !== undefined)
      {
        options.headers = { accept: 'application/json', 'content-type': 'application/json' };
        options.body = JSON.stringify(body);
      }
      const response = await fetch(url, options);
      if (response.status === 401 || response.status === 403)
      {
        // Return the refusal before a stalled body can leave private details visible.
        return { ok: false, status: response.status, body: undefined };
      }
      let result: T | undefined;
      try
      {
        const parsed = schema.safeParse(await response.json());
        result = parsed.data;
      }
      catch
      {
        result = undefined;
      }
      return { ok: response.ok, status: response.status, body: result };
    }
    catch
    {
      return { ok: false, status: 503, body: undefined };
    }
  }
}

/** Explain known invitation conflicts without displaying a raw server reply. */
function refusalText(reason: string | undefined): string
{
  if (reason === InviteConflict.PendingInvitation)
  {
    return "This email already has an invitation. Renewing it isn't available yet. Nothing was created.";
  }
  if (reason === InviteConflict.AlreadyJoined)
    return 'This person is already a member. Nothing was created.';
  if (reason === InviteConflict.Removed)
    return 'This person was removed. Nothing was created.';
  if (reason === InviteConflict.ConcurrentChange)
    return 'The invitation changed. Nothing was created.';
  return 'The invitation was refused. Nothing was created.';
}
