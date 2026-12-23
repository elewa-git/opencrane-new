import { AppLogo } from '../features/tools/elements/app-logo.component';
import { appMatches, featuredApps } from '../../../state/tools/featured-apps';
import { ToolPermissionsComponent } from '../features/tools/personal/tool-permissions.component';
import { AddonRequestsComponent } from '../features/tools/elements/addon-requests.component';
import { KeyAssistantsComponent } from '../features/tools/personal/key-assistants.component';
import { PersonalKeyComponent } from '../features/tools/personal/personal-key.component';
import { myToolsSchema, personalProfileMetadataSchema, recordIdSchema, type MyTool,
  type PersonalProfileMetadata } from '@opencrane/protocol';
import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector,
  input, output, signal, ViewChild, viewChild,
  type OnDestroy, type OnInit,
} from '@angular/core';
import { z } from 'zod';

const profileSchema = personalProfileMetadataSchema.strip();
const identifier = recordIdSchema;
const rowSchema = profileSchema.extend({
  ownerKind: z.literal('personal'),
  selected: z.boolean(),
});
const listSchema = z.object({
  rows: z.array(rowSchema),
  next: z.string().nullable(),
  complete: z.boolean(),
});
const changeSchema = z.object({
  status: z.literal('confirmed'),
  changeRef: identifier,
  action: z.literal('revoke'),
  eventType: z.literal('connection.revoked'),
});
const revokeSchema = z.object({
  status: z.literal('revoked'),
  changeRef: identifier,
  sequence: z.number().int().positive(),
});
const pendingChangeSchema = z.object({
  profileId: identifier,
  changeRef: identifier,
});
type Row = z.infer<typeof rowSchema>;
type Detail = z.infer<typeof profileSchema>;
type LoadState = 'loading' | 'ready' | 'failed' | 'access';

@Component({
  selector: 'oc-tool-connections',
  imports: [PersonalKeyComponent, KeyAssistantsComponent],
  templateUrl: './my-tools.html',
  styleUrl: './my-tools.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToolConnections implements OnInit, OnDestroy {
  readonly serverId = input.required<string>();
  readonly name = input.required<string>();
  readonly startConnecting = input(false);
  readonly canConnect = input(true);
  readonly changed = output();
  @ViewChild('review') private review?: ElementRef<HTMLDialogElement>;
  @ViewChild('reviewHeading') private reviewHeading?: ElementRef<HTMLHeadingElement>;
  protected readonly choicesVersion = signal(0);
  protected readonly showKeyForm = signal(false);
  protected readonly rows = signal<Row[]>([]);
  protected readonly next = signal<string | null>(null);
  protected readonly loadState = signal<LoadState>('loading');
  protected readonly search = signal('');
  protected readonly detail = signal<Detail | null>(null);
  protected readonly detailLoading = signal(false);
  protected readonly pendingReference = signal<string | null>(null);
  protected readonly outcome = signal('');
  protected readonly submitting = signal(false);
  protected readonly announcement = signal('');
  private request = new AbortController();
  private generation = 0;
  private detailSelection = 0;
  private reviewOpener?: HTMLElement;
  private pendingProfileId: string | null = null;

  ngOnInit(): void {
    const pendingOAuth = sessionStorage.getItem(`personal-oauth:${this.serverId()}`);
    this.showKeyForm.set(this.startConnecting() || pendingOAuth !== null);
    this.restorePendingChange();
    void this.load(false);
  }

  ngOnDestroy(): void {
    this.generation += 1;
    this.request.abort();
    this.closeReview();
  }

  protected visibleRows(): Row[] {
    const query = this.search().trim().toLocaleLowerCase('en-GB');
    if (!query) return this.rows();
    const matching: Row[] = [];
    for (const row of this.rows()) {
      if (row.profileId.toLocaleLowerCase('en-GB').includes(query)) matching.push(row);
    }
    return matching;
  }

  protected searchChanged(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) this.search.set(target.value);
  }

  protected refresh(): void {
    if (this.loadState() === 'loading') {
      return;
    }
    void this.load(false);
  }

  protected more(): void {
    if (this.next()) void this.load(true);
  }

  private listUrl(cursor: string | null): string {
    const base = `/api/my/tools/${encodeURIComponent(this.serverId())}/profiles?limit=20`;
    if (!cursor) return base;
    return `${base}&cursor=${encodeURIComponent(cursor)}`;
  }

  private async load(more: boolean): Promise<void> {
    const cursor = more ? this.next() : null;
    this.loadState.set('loading');
    const current = this.generation;
    try {
      const reply = await fetch(this.listUrl(cursor), {
        cache: 'no-store', signal: this.request.signal,
      });
      if (this.accessRefused(reply)) return;
      if (!reply.ok) throw new Error('List unavailable');
      const body: unknown = await reply.json();
      if (current !== this.generation) return;
      const page = listSchema.parse(body);
      if (more) this.rows.set([...this.rows(), ...page.rows]);
      else this.rows.set(page.rows);
      this.choicesVersion.set(this.choicesVersion() + 1);
      this.next.set(page.next);
      this.loadState.set('ready');
      this.announcement.set('Your saved connections loaded.');
    } catch {
      if (current !== this.generation) return;
      this.loadState.set('failed');
      this.announcement.set("We couldn't refresh your connections.");
    }
  }

  private accessRefused(reply: Response): boolean {
    if (reply.status !== 401 && reply.status !== 403) return false;
    // Clear every checked value before another in-flight reply can use it.
    this.generation += 1;
    this.request.abort();
    this.rows.set([]);
    this.next.set(null);
    this.detail.set(null);
    this.pendingReference.set(null);
    this.pendingProfileId = null;
    sessionStorage.removeItem(this.pendingChangeKey());
    this.closeReview();
    this.loadState.set('access');
    this.announcement.set('Access changed. Connection details were cleared.');
    return true;
  }

  protected async openDetail(row: Row): Promise<void> {
    this.detailSelection += 1;
    const selection = this.detailSelection;
    this.detail.set(null);
    this.detailLoading.set(true);
    const current = this.generation;
    try {
      const reply = await fetch(this.profileUrl(row.profileId), {
        cache: 'no-store', signal: this.request.signal,
      });
      if (this.accessRefused(reply)) return;
      if (!reply.ok) throw new Error('Detail unavailable');
      const body: unknown = await reply.json();
      if (current !== this.generation || selection !== this.detailSelection) return;
      const profile = profileSchema.parse(body);
      if (profile.serverId !== this.serverId() || profile.profileId !== row.profileId) {
        throw new Error('Wrong profile');
      }
      this.detail.set(profile);
    } catch {
      if (current === this.generation && selection === this.detailSelection) {
        this.outcome.set("We couldn't load this profile.");
      }
    } finally {
      if (current === this.generation && selection === this.detailSelection) {
        this.detailLoading.set(false);
      }
    }
  }

  private pendingChangeKey(): string {
    return `my-tools-revoke:${this.serverId()}`;
  }

  private restorePendingChange(): void {
    const saved = sessionStorage.getItem(this.pendingChangeKey());
    if (!saved) return;
    try {
      const change = pendingChangeSchema.parse(JSON.parse(saved));
      this.pendingProfileId = change.profileId;
      this.pendingReference.set(change.changeRef);
      this.outcome.set('Check the original change before any new action.');
    } catch {
      sessionStorage.removeItem(this.pendingChangeKey());
    }
  }

  private clearPendingChange(): void {
    sessionStorage.removeItem(this.pendingChangeKey());
    this.pendingReference.set(null);
    this.pendingProfileId = null;
  }

  private profileUrl(profileId: string): string {
    const server = encodeURIComponent(this.serverId());
    const profile = encodeURIComponent(profileId);
    return `/api/my/tools/${server}/profiles/${profile}`;
  }

  protected reviewRevoke(event: Event): void {
    if (!this.detail() || this.pendingReference()) return;
    const opener = event.currentTarget;
    if (opener instanceof HTMLElement) this.reviewOpener = opener;
    this.review?.nativeElement.showModal();
    this.reviewHeading?.nativeElement.focus();
  }

  protected cancelReview(): void {
    this.closeReview();
    this.reviewOpener?.focus();
  }

  private closeReview(): void {
    const dialog = this.review?.nativeElement;
    if (dialog?.open) {
      dialog.close();
    }
  }

  protected async revoke(): Promise<void> {
    const profile = this.detail();
    if (!profile || this.submitting() || this.pendingReference()) return;
    const changeRef = crypto.randomUUID();
    this.pendingReference.set(changeRef);
    this.pendingProfileId = profile.profileId;
    // Save the reference before sending so a lost reply survives navigation.
    sessionStorage.setItem(this.pendingChangeKey(), JSON.stringify({
      profileId: profile.profileId,
      changeRef,
    }));
    this.submitting.set(true);
    this.closeReview();
    const current = this.generation;
    try {
      const reply = await fetch(`${this.profileUrl(profile.profileId)}/revoke`, {
        method: 'POST', cache: 'no-store', signal: this.request.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ changeRef, expectedSequence: profile.profileRevision }),
      });
      if (this.accessRefused(reply)) return;
      if (!reply.ok) throw new Error('Revoke outcome unknown');
      const body: unknown = await reply.json();
      if (current !== this.generation) return;
      const receipt = revokeSchema.parse(body);
      if (receipt.changeRef !== changeRef) throw new Error('Wrong change');
      this.outcome.set('Connection revoked here. Revoke the token at the provider too.');
      this.clearPendingChange();
      this.changed.emit();
      await this.openDetailById(profile.profileId);
      void this.load(false);
    } catch {
      if (current !== this.generation) return;
      this.outcome.set('Outcome unknown. Check the original change before any new action.');
    } finally {
      if (current === this.generation) this.submitting.set(false);
    }
  }

  private async openDetailById(profileId: string): Promise<void> {
    for (const row of this.rows()) {
      if (row.profileId === profileId) {
        await this.openDetail(row);
        return;
      }
    }
  }

  protected async checkStatus(): Promise<void> {
    const profileId = this.pendingProfileId;
    const changeRef = this.pendingReference();
    if (!profileId || !changeRef || this.submitting()) return;
    this.submitting.set(true);
    const current = this.generation;
    try {
      const url = `${this.profileUrl(profileId)}/changes/${encodeURIComponent(changeRef)}`;
      const reply = await fetch(url, { cache: 'no-store', signal: this.request.signal });
      if (this.accessRefused(reply)) return;
      if (reply.status === 404) {
        this.outcome.set('Still unknown. The original change has not been confirmed.');
        return;
      }
      if (!reply.ok) throw new Error('Status unavailable');
      const body: unknown = await reply.json();
      if (current !== this.generation) return;
      const change = changeSchema.parse(body);
      if (change.changeRef !== changeRef) throw new Error('Wrong change');
      this.clearPendingChange();
      this.outcome.set('Connection revoked here. Revoke the token at the provider too.');
      this.changed.emit();
      await this.openDetailById(profileId);
      void this.load(false);
    } catch {
      if (current === this.generation) this.outcome.set('Still unknown. Check again later.');
    } finally {
      if (current === this.generation) this.submitting.set(false);
    }
  }

  protected connectionChanged(): void {
    this.refresh();
    this.changed.emit();
  }

  protected connectionSaved(profile: PersonalProfileMetadata): void {
    this.detail.set(profile);
    this.refresh();
  }

  protected status(row: Row | Detail): string {
    if (row.adminBlocked && row.status === 'unavailable') {
      return 'Revoked or unavailable; disabled by an administrator';
    }
    if (row.adminBlocked) return 'Disabled by an administrator';
    if (row.status === 'unavailable') return 'Revoked or unavailable';
    if (!row.serverAvailable) return 'Server unavailable';
    if (row.status === 'verified') return `Verified as ${row.accountLabel ?? 'your account'}`;
    return 'Saved, identity unverified';
  }
}

@Component({
  selector: 'oc-my-tools',
  imports: [AppLogo, ToolConnections, AddonRequestsComponent, ToolPermissionsComponent],
  templateUrl: './my-tools-list.html',
  styleUrl: './my-tools-list.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyTools implements OnInit, OnDestroy {
  readonly serverId = input('');
  protected readonly tools = signal<MyTool[]>([]);
  protected readonly signInUnconfirmed =
    new URLSearchParams(globalThis.location.search).get('signIn') === 'unconfirmed';
  protected readonly search = signal('');
  protected readonly requests = viewChild(AddonRequestsComponent);
  private readonly injector = inject(Injector);
  private readonly firstMatch = viewChild<ElementRef<HTMLHeadingElement>>('match');
  protected readonly shortcuts = computed(this.appShortcuts.bind(this));
  protected readonly matches = computed(this.findTools.bind(this));
  protected readonly permissions = signal(new Set<string>());
  protected readonly loadState = signal<LoadState>('loading');
  protected readonly activeServerId = signal('');
  protected readonly statusLabels: Record<MyTool['status'], string> = {
    ready: 'Ready for you',
    needs_account: 'Needs your account',
    unavailable: 'Not available to you',
  };
  private request?: AbortController;

  ngOnInit(): void {
    this.activeServerId.set(this.serverId());
    this.refresh();
  }

  ngOnDestroy(): void {
    this.request?.abort();
  }

  protected refresh(): void {
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    void this.load(request.signal);
  }

  /** Warn when a link from chat names a tool missing from the member’s current list. */
  protected missingApp(): boolean {
    const requested = this.serverId();
    if (!requested) return false;
    for (const tool of this.tools()) {
      if (tool.serverId === requested) return false;
    }
    return true;
  }

  /** Update shortcut availability as the member’s visible tools change. */
  private appShortcuts() {
    return featuredApps(this.tools());
  }

  /** Take the member to an available match or prefill a request for a missing app. */
  protected chooseApp(name: string, found: boolean): void {
    if (found) {
      this.search.set(name);
      afterNextRender(this.focusFirstMatch.bind(this), { injector: this.injector });
    } else {
      this.requests()?.prepareRequest(name);
    }
  }

  /** Move focus to the first rendered match so keyboard users can continue from the results. */
  private focusFirstMatch(): void {
    const heading = this.firstMatch()?.nativeElement;
    heading?.focus();
    heading?.scrollIntoView?.({ block: 'center' });
  }

  /** Keep a tool requested from chat first when it matches the current search. */
  private findTools(): MyTool[] {
    const query = this.search();
    const requested = this.serverId();
    const matches: MyTool[] = [];
    for (const tool of this.tools()) {
      if (!appMatches(tool.name, query)) continue;
      if (tool.serverId === requested) matches.unshift(tool);
      else matches.push(tool);
    }
    return matches;
  }

  /** Remember which permission panels have been opened so each can load on first use. */
  protected showPermissions(serverId: string, open: boolean): void {
    if (!open || this.permissions().has(serverId)) return;
    this.permissions.set(new Set(this.permissions()).add(serverId));
  }

  protected toggleConnection(serverId: string): void {
    if (this.activeServerId() === serverId) {
      this.activeServerId.set('');
    } else {
      this.activeServerId.set(serverId);
    }
  }

  private async load(signal: AbortSignal): Promise<void> {
    try {
      const reply = await fetch('/api/my/tools', { cache: 'no-store', signal });
      if (signal.aborted) {
        return;
      }
      if (reply.status === 401 || reply.status === 403) {
        this.tools.set([]);
        this.activeServerId.set('');
        this.loadState.set('access');
        return;
      }
      if (!reply.ok) throw new Error('Tool list unavailable');
      const body: unknown = await reply.json();
      if (signal.aborted) return;
      const { rows } = myToolsSchema.parse(body);
      this.tools.set(rows);
      this.loadState.set('ready');
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      const cause = error instanceof Error ? error.name : 'Unknown';
      console.warn('My tools could not load', { cause });
      this.loadState.set('failed');
    }
  }
}
