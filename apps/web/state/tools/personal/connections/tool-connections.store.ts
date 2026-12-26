/** @file Track saved accounts and confirm a revocation against the profile the member saw. */

import { signal, type Signal } from '@angular/core';
import {
  pendingPersonalRevokeSchema,
  personalProfileDetailSchema,
  personalProfileListSchema,
  personalRevokeChangeSchema,
  personalRevokeReceiptSchema,
  type PersonalProfileMetadata,
} from '@opencrane/protocol/personal-connections';
import type {
  PersonalProfileDetail,
  PersonalProfileRow,
} from '@opencrane/protocol/personal-connections/types';
import { ToolListState } from '../my-tools.types';

/** Keep the selected profile and one revocation reference together during this visit. */
export class ToolConnectionsStore
{
  /** Read the tool whose connection panel is open. */
  private readonly serverId: Signal<string>;
  /** Honour a link that opens the sign-in or key form directly. */
  private readonly startConnecting: Signal<boolean>;
  /** Refresh the parent list after a confirmed change. */
  private readonly changed: () => void;
  /** Ask the form to close its dialog when the selected account is no longer available. */
  private readonly closeReview: () => void;
  /** Cancel every pending read or write together on loss of access. */
  private request = new AbortController();
  /** Invalidate late replies after the panel closes or access ends. */
  private generation = 0;
  /** Stop an earlier profile read replacing a more recent choice. */
  private detailSelection = 0;
  /** Keep the original profile with the reference used to check a lost reply. */
  private pendingProfileId: string | null = null;
  /** Increment this after a list refresh so assistant choices can be checked again. */
  private readonly choicesVersionValue = signal(0);
  /** Remember a sign-in started before navigation. */
  private readonly showKeyFormValue = signal(false);
  /** Append only profiles from the current visit. */
  private readonly rowsValue = signal<PersonalProfileRow[]>([]);
  /** Keep the cursor returned with the last page. */
  private readonly nextValue = signal<string | null>(null);
  /** Distinguish a failed refresh from a refusal that clears private details. */
  private readonly loadStateValue = signal<ToolListState>(ToolListState.Loading);
  /** Keep the profile search local to this panel. */
  private readonly searchValue = signal('');
  /** Accept only the latest requested profile for this server. */
  private readonly detailValue = signal<PersonalProfileDetail | null>(null);
  /** Follow the latest profile selection while the detail read is pending. */
  private readonly detailLoadingValue = signal(false);
  /** Restore the command reference if the reply was lost. */
  private readonly pendingReferenceValue = signal<string | null>(null);
  /** Keep the latest detail or revocation result until another reply arrives. */
  private readonly outcomeValue = signal('');
  /** Prevent overlapping revocations and status reads. */
  private readonly submittingValue = signal(false);
  /** Record the latest outcome of a list refresh. */
  private readonly announcementValue = signal('');

  /** Tell each assistant panel when its parent has refreshed. */
  readonly choicesVersion = this.choicesVersionValue.asReadonly();
  /** Choose whether the form or the saved connections appear first. */
  readonly showKeyForm = this.showKeyFormValue.asReadonly();
  /** Give the page the last successful list during a failed refresh. */
  readonly rows = this.rowsValue.asReadonly();
  /** Offer more profiles only when there is a next page. */
  readonly next = this.nextValue.asReadonly();
  /** Choose the correct loading, error or access message. */
  readonly loadState = this.loadStateValue.asReadonly();
  /** Display the current filter while another page loads. */
  readonly search = this.searchValue.asReadonly();
  /** Let the member check the account before revoking it. */
  readonly detail = this.detailValue.asReadonly();
  /** Explain why the revocation button is still hidden. */
  readonly detailLoading = this.detailLoadingValue.asReadonly();
  /** Offer a status check in place of a second revocation. */
  readonly pendingReference = this.pendingReferenceValue.asReadonly();
  /** Explain whether a local revocation took effect. */
  readonly outcome = this.outcomeValue.asReadonly();
  /** Disable the action buttons while the change is pending. */
  readonly submitting = this.submittingValue.asReadonly();
  /** Announce changes to the list without moving keyboard focus. */
  readonly announcement = this.announcementValue.asReadonly();

  /** Keep the dialog and its focus with the page while the store checks the account. */
  constructor(
    serverId: Signal<string>,
    startConnecting: Signal<boolean>,
    changed: () => void,
    closeReview: () => void,
  )
  {
    this.serverId = serverId;
    this.startConnecting = startConnecting;
    this.changed = changed;
    this.closeReview = closeReview;
  }

  /** Restore an unfinished change before a fresh list can offer another action. */
  start(): void
  {
    const pendingOAuth = sessionStorage.getItem(`personal-oauth:${this.serverId()}`);
    this.showKeyFormValue.set(this.startConnecting() || pendingOAuth !== null);
    this.restorePendingChange();
    void this.load(false);
  }

  /** Invalidate pending replies before closing an open review. */
  close(): void
  {
    this.generation += 1;
    this.request.abort();
    this.closeReview();
  }

  /** Keep the server order when filtering the profiles already loaded. */
  visibleRows(): PersonalProfileRow[]
  {
    const query = this.search().trim().toLocaleLowerCase('en-GB');
    if (!query)
    {
      return this.rows();
    }
    const matching: PersonalProfileRow[] = [];
    for (const row of this.rows()) {
      if (row.profileId.toLocaleLowerCase('en-GB').includes(query))
      {
        matching.push(row);
      }
    }
    return matching;
  }

  /** Filter the profiles already loaded without making another request. */
  searchChanged(value: string): void
  {
    this.searchValue.set(value);
  }

  /** Toggle the account form without changing the selection. */
  toggleKeyForm(): void
  {
    this.showKeyFormValue.set(!this.showKeyForm());
  }

  /** Wait for the previous page to settle before replacing the list. */
  refresh(): void
  {
    if (this.loadState() === ToolListState.Loading)
    {
      return;
    }
    void this.load(false);
  }

  /** Ask for another page only when the server supplied a cursor. */
  more(): void
  {
    if (this.next())
    {
      void this.load(true);
    }
  }

  /** Limit each page to twenty profiles from the selected tool. */
  private listUrl(cursor: string | null): string
  {
    const base = `/api/my/tools/${encodeURIComponent(this.serverId())}/profiles?limit=20`;
    if (!cursor)
    {
      return base;
    }
    return `${base}&cursor=${encodeURIComponent(cursor)}`;
  }

  /** Replace or extend the list only while the same visit still has access. */
  private async load(more: boolean): Promise<void>
  {
    const cursor = more ? this.next() : null;
    this.loadStateValue.set(ToolListState.Loading);
    const current = this.generation;
    try {
      const reply = await fetch(this.listUrl(cursor), {
        cache: 'no-store', signal: this.request.signal,
      });
      if (this.accessRefused(reply))
      {
        return;
      }
      if (!reply.ok)
      {
        throw new Error('List unavailable');
      }
      const page = personalProfileListSchema.parse(await reply.json());
      if (current !== this.generation)
      {
        return;
      }
      if (more)
      {
        this.rowsValue.set([...this.rows(), ...page.rows]);
      }
      else
      {
        this.rowsValue.set(page.rows);
      }
      this.choicesVersionValue.set(this.choicesVersion() + 1);
      this.nextValue.set(page.next);
      this.loadStateValue.set(ToolListState.Ready);
      this.announcementValue.set('Your saved connections loaded.');
    } catch {
      if (current !== this.generation)
      {
        return;
      }
      this.loadStateValue.set(ToolListState.Failed);
      this.announcementValue.set("We couldn't refresh your connections.");
    }
  }

  /** Clear private details before another in-flight reply can display them. */
  private accessRefused(reply: Response): boolean
  {
    if (reply.status !== 401 && reply.status !== 403)
    {
      return false;
    }
    // Clear every checked value before another in-flight reply can use it.
    this.generation += 1;
    this.request.abort();
    this.rowsValue.set([]);
    this.nextValue.set(null);
    this.detailValue.set(null);
    this.pendingReferenceValue.set(null);
    this.pendingProfileId = null;
    sessionStorage.removeItem(this.pendingChangeKey());
    this.closeReview();
    this.loadStateValue.set(ToolListState.Access);
    this.announcementValue.set('Access changed. Connection details were cleared.');
    return true;
  }

  /** Check the latest profile selection and server before allowing a revocation. */
  async openDetail(row: PersonalProfileRow): Promise<void>
  {
    this.detailSelection += 1;
    const selection = this.detailSelection;
    this.detailValue.set(null);
    this.detailLoadingValue.set(true);
    const current = this.generation;
    try {
      const reply = await fetch(this.profileUrl(row.profileId), {
        cache: 'no-store', signal: this.request.signal,
      });
      if (this.accessRefused(reply))
      {
        return;
      }
      if (!reply.ok)
      {
        throw new Error('Detail unavailable');
      }
      const profile = personalProfileDetailSchema.parse(await reply.json());
      if (current !== this.generation || selection !== this.detailSelection)
      {
        return;
      }
      if (profile.serverId !== this.serverId() || profile.profileId !== row.profileId)
      {
        throw new Error('Wrong profile');
      }
      this.detailValue.set(profile);
    } catch {
      if (current === this.generation && selection === this.detailSelection)
      {
        this.outcomeValue.set("We couldn't load this profile.");
      }
    } finally {
      if (current === this.generation && selection === this.detailSelection)
      {
        this.detailLoadingValue.set(false);
      }
    }
  }

  /** Keep an unfinished revocation separate for each server in this tab. */
  private pendingChangeKey(): string
  {
    return `my-tools-revoke:${this.serverId()}`;
  }

  /** Offer a status check after returning to an uncertain revocation. */
  private restorePendingChange(): void
  {
    const saved = sessionStorage.getItem(this.pendingChangeKey());
    if (!saved)
    {
      return;
    }
    try {
      const change = pendingPersonalRevokeSchema.parse(JSON.parse(saved));
      this.pendingProfileId = change.profileId;
      this.pendingReferenceValue.set(change.changeRef);
      this.outcomeValue.set('Check the original change before any new action.');
    } catch {
      sessionStorage.removeItem(this.pendingChangeKey());
    }
  }

  /** Release the pending reference once the result is confirmed. */
  private clearPendingChange(): void
  {
    sessionStorage.removeItem(this.pendingChangeKey());
    this.pendingReferenceValue.set(null);
    this.pendingProfileId = null;
  }

  /** Escape the server and profile identifiers separately. */
  private profileUrl(profileId: string): string
  {
    const server = encodeURIComponent(this.serverId());
    const profile = encodeURIComponent(profileId);
    return `/api/my/tools/${server}/profiles/${profile}`;
  }

  /** Save the profile and reference before sending one conditional revocation. */
  async revoke(): Promise<void>
  {
    const profile = this.detail();
    if (!profile || this.submitting() || this.pendingReference())
    {
      return;
    }
    const changeRef = crypto.randomUUID();
    this.pendingReferenceValue.set(changeRef);
    this.pendingProfileId = profile.profileId;
    // Save the reference before sending so a lost reply survives navigation.
    sessionStorage.setItem(this.pendingChangeKey(), JSON.stringify({
      profileId: profile.profileId,
      changeRef,
    }));
    this.submittingValue.set(true);
    this.closeReview();
    const current = this.generation;
    try {
      const reply = await fetch(`${this.profileUrl(profile.profileId)}/revoke`, {
        method: 'POST', cache: 'no-store', signal: this.request.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ changeRef, expectedSequence: profile.profileRevision }),
      });
      if (this.accessRefused(reply))
      {
        return;
      }
      if (!reply.ok)
      {
        throw new Error('Revoke outcome unknown');
      }
      const receipt = personalRevokeReceiptSchema.parse(await reply.json());
      if (current !== this.generation)
      {
        return;
      }
      if (receipt.changeRef !== changeRef)
      {
        throw new Error('Wrong change');
      }
      this.outcomeValue.set('Connection revoked here. Revoke the token at the provider too.');
      this.clearPendingChange();
      this.changed();
      await this.openDetailById(profile.profileId);
      void this.load(false);
    } catch {
      if (current !== this.generation)
      {
        return;
      }
      this.outcomeValue.set('Outcome unknown. Check the original change before any new action.');
    } finally {
      if (current === this.generation)
      {
        this.submittingValue.set(false);
      }
    }
  }

  /** Refresh the named profile only when it is still listed. */
  private async openDetailById(profileId: string): Promise<void>
  {
    for (const row of this.rows()) {
      if (row.profileId === profileId)
      {
        await this.openDetail(row);
        return;
      }
    }
  }

  /** Check the original revocation without issuing it again. */
  async checkStatus(): Promise<void>
  {
    const profileId = this.pendingProfileId;
    const changeRef = this.pendingReference();
    if (!profileId || !changeRef || this.submitting())
    {
      return;
    }
    this.submittingValue.set(true);
    const current = this.generation;
    try {
      const url = `${this.profileUrl(profileId)}/changes/${encodeURIComponent(changeRef)}`;
      const reply = await fetch(url, { cache: 'no-store', signal: this.request.signal });
      if (this.accessRefused(reply))
      {
        return;
      }
      if (reply.status === 404)
      {
        this.outcomeValue.set('Still unknown. The original change has not been confirmed.');
        return;
      }
      if (!reply.ok)
      {
        throw new Error('Status unavailable');
      }
      const change = personalRevokeChangeSchema.parse(await reply.json());
      if (current !== this.generation)
      {
        return;
      }
      if (change.changeRef !== changeRef)
      {
        throw new Error('Wrong change');
      }
      this.clearPendingChange();
      this.outcomeValue.set('Connection revoked here. Revoke the token at the provider too.');
      this.changed();
      await this.openDetailById(profileId);
      void this.load(false);
    } catch {
      if (current === this.generation)
      {
        this.outcomeValue.set('Still unknown. Check again later.');
      }
    } finally {
      if (current === this.generation)
      {
        this.submittingValue.set(false);
      }
    }
  }

  /** Refresh both lists after a key or sign-in change. */
  connectionChanged(): void
  {
    this.refresh();
    this.changed();
  }

  /** Show the checked account beside the refreshed list. */
  connectionSaved(profile: PersonalProfileMetadata): void
  {
    this.detailValue.set(profile);
    this.refresh();
  }

  /** Explain the account status without promising permission to use the tool. */
  status(row: PersonalProfileRow | PersonalProfileDetail): string
  {
    if (row.adminBlocked && row.status === 'unavailable')
    {
      return 'Revoked or unavailable; disabled by an administrator';
    }
    if (row.adminBlocked)
    {
      return 'Disabled by an administrator';
    }
    if (row.status === 'unavailable')
    {
      return 'Revoked or unavailable';
    }
    if (!row.serverAvailable)
    {
      return 'Server unavailable';
    }
    if (row.status === 'verified')
    {
      return `Verified as ${row.accountLabel ?? 'your account'}`;
    }
    return 'Saved, identity unverified';
  }
}
