import { ChangeDetectionStrategy, Component, input, signal, viewChild,
  type OnDestroy, type OnInit, type SimpleChanges } from '@angular/core';
import { MemoryEdit } from './memory-edit.component';
import { Overlay } from '../../ui/overlay';
import { canReadScope, isObject, isPage, isScopes,
  type Fact,
  type PageFact, type Scope, type Source } from '../../../../state/memory/memory-panel-data';
import { detailResult, detailUrl, firstTrustedSource, isCurrentDetailRead, isCurrentListRead,
  isCurrentScopeRead, readJson, savedDate, scopeAudience, scopeHasId, scopeKeydown, scopeName,
  scopeUrl, selectedScopeAudience, sourceLink, waitForRetry, type DetailRead }
  from '../../../../state/memory/memory-panel-reads';
import { readStoreReply } from '../../../../state/memory/memory-panel-store-reply';
import { storeBytes, storeKindFromEvent, storePayload, storeSourceLabel, storeValidation } from
  '../../../../state/memory/memory-panel-store-input';
import { MemoryForget, type ForgetTarget } from './memory-forget.component';
import { factIndex, focusAfterForget, withoutForgetTarget, withoutHiddenFactText } from
  './memory-panel-forget';
type ScreenState = 'applying' | 'loading' | 'ready' | 'unavailable' | 'access';
type StoreState = 'editing' | 'saving' | 'saved' | 'failed' | 'busy' | 'unknown';
type StoreCommand = { generation: number; scopeId: string; commandId: string;
  payload: Record<string, unknown> };

@Component({
  selector: 'oc-memory-panel',
  imports: [Overlay, MemoryForget, MemoryEdit],
  templateUrl: './memory-panel.component.html',
  styleUrl: './memory-panel.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MemoryPanel implements OnInit, OnDestroy {
  protected readonly editor = viewChild(MemoryEdit);
  readonly groupId = input<string | undefined>();
  readonly assistantId = input<string | undefined>();
  readonly requesterId = input<string | undefined>();
  readonly accessDenied = input(false);
  protected readonly scopes = signal<Scope[]>([]);
  protected readonly facts = signal<PageFact[]>([]);
  protected readonly sources = signal<Source[]>([]);
  protected readonly selectedScope = signal('');
  protected readonly selectedFact = signal<Fact | undefined>(undefined);
  protected readonly detailCanCorrect = signal(false);
  protected readonly detailCanForget = signal(false);
  protected readonly forgetTargets = signal<ForgetTarget[]>([]);
  protected readonly state = signal<ScreenState>('loading');
  protected readonly listState = signal<
    'loading' | 'applying' | 'ready' | 'empty' | 'unavailable' | 'invalid' | 'conflict'>('loading');
  protected readonly query = signal('');
  protected readonly cursor = signal<string | null>(null);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly detailState = signal<'applying' | 'ready' | 'unavailable' | 'missing' | ''>('');
  protected readonly storeOpen = signal(false);
  protected readonly storeText = signal('');
  protected readonly storeKind = signal<'fact' | 'preference'>('fact');
  protected readonly storeState = signal<StoreState>('editing');
  protected readonly storeError = signal('');
  protected readonly storeCommandId = signal('');
  protected readonly storeRetryAfter = signal(1);
  protected readonly storeSource = signal<Source['reference'] | undefined>(undefined);
  protected storeOpener: HTMLElement | undefined;
  private generation = 0;
  private listRequestId = 0;
  protected detailOpener: HTMLElement | undefined;
  private scopeController: AbortController | undefined;
  private scopeRequestId = 0;
  private storeCommand: StoreCommand | undefined;

  /** Discover scopes for the person opening the panel. */
  ngOnInit(): void { void this.loadScopes(); }

  /** Cancel requests and discard protected content on leaving the panel. */
  ngOnDestroy(): void { this.revoke(); }

  /** Keep the current list in step with the selected revision. */
  protected detailLoaded(result: DetailRead, changed = false): void {
    if (result.kind === 'access') { this.revoke(); return; }
    if (result.kind === 'ok') {
      if (changed) {
        this.listController?.abort();
        this.listRequestId += 1;
      }
      const fact = result.detail.fact;
      const index = factIndex(fact.memoryId, this.facts());
      const facts = [...this.facts()];
      if (index >= 0) facts[index] = fact;
      this.facts.set(facts);
      this.selectedFact.set(fact);
      this.sources.set(result.detail.sources);
      this.detailCanCorrect.set(result.detail.canCorrect === true);
      this.detailCanForget.set(result.detail.canForget && this.currentScopeKind() === 'person');
      this.detailState.set('ready');
    } else if (result.kind === 'missing') {
      const fact = this.selectedFact();
      if (fact && ['forgotten', 'quarantined', 'destroyed'].includes(result.reason)) {
        this.hideFactText(fact.memoryId, result.reason);
        this.selectedFact.set({ ...fact, text: '' });
      }
      this.detailCanCorrect.set(false);
      this.detailState.set('missing');
    } else this.detailState.set('unavailable');
  }

  /** Discard private state before changing the requester or session. */
  ngOnChanges(changes: SimpleChanges): void {
    const groupChanged = changes['groupId']?.firstChange === false;
    const assistantChanged = changes['assistantId']?.firstChange === false;
    const requesterChanged = changes['requesterId']?.firstChange === false;
    const accessChange = changes['accessDenied'];
    const accessWasRevoked = accessChange?.currentValue === true;
    const accessWasRestored = accessChange?.firstChange === false &&
      accessChange.currentValue === false;
    if (accessWasRevoked) this.revoke();
    else if (accessWasRestored || groupChanged || assistantChanged || requesterChanged) {
      void this.loadScopes();
    }
  }
  private listController?: AbortController;
  private detailController?: AbortController;

  protected readonly scopeName = scopeName;
  protected readonly scopeAudience = scopeAudience;
  protected readonly savedDate = savedDate;
  protected readonly sourceLink = sourceLink;
  protected readonly scopeKeydown = scopeKeydown;

  /** Tell the person who can read facts in this scope. */
  protected selectedScopeAudience(): string {
    return selectedScopeAudience(this.scopes(), this.selectedScope());
  }

  /** Discard results and drafts that belong to the previous scope. */
  protected async chooseScope(scopeId: string): Promise<void> {
    if (!scopeId || scopeId === this.selectedScope()) return;
    this.generation += 1;
    this.forgetTargets.set([]);
    this.clearStoreState();
    this.listController?.abort();
    this.detailController?.abort();
    this.selectedFact.set(undefined);
    this.sources.set([]);
    this.detailState.set('');
    this.facts.set([]);
    this.nextCursor.set(null);
    this.selectedScope.set(scopeId);
    this.query.set('');
    this.cursor.set(null);
    await this.loadFacts();
  }

  /** Restart the list and ignore results for the previous search. */
  protected queryChanged(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    this.query.set(input.value);
    this.cursor.set(null);
    void this.loadFacts();
  }

  /** Continue the current search from the last returned cursor. */
  protected async nextPage(): Promise<void> {
    const next = this.nextCursor();
    if (!next) return;
    this.cursor.set(next);
    await this.loadFacts();
  }

  /** Load the selected revision and remember where to return focus. */
  protected async openFact(fact: Fact, event: Event): Promise<void> {
    const opener = event.currentTarget;
    if (opener instanceof HTMLElement) this.detailOpener = opener;
    this.detailController?.abort();
    const controller = new AbortController();
    const generation = this.generation;
    this.detailController = controller;
    this.selectedFact.set(fact);
    this.detailCanCorrect.set(false);
    this.detailCanForget.set(false);
    this.sources.set([]);
    this.detailState.set('');
    const url = detailUrl(this.selectedScope(), fact.memoryId);
    const waiting = this.detailState.set.bind(this.detailState, 'applying');
    const reply = await readJson(url, controller.signal, waiting);
    if (!isCurrentDetailRead(controller, generation, this.generation)) return;
    const result = detailResult(reply);
    this.detailLoaded(result);
  }

  /** Stop pending detail reads when the person closes the dialog. */
  protected closeDetail(): void {
    this.detailController?.abort();
    this.selectedFact.set(undefined);
    this.detailState.set('');
  }

  /** Keep the reviewed fact separate from other pending removals. */
  protected openForget(event: Event): void {
    if (this.editor()?.changePending()) return;
    const fact = this.selectedFact();
    const opener = event.currentTarget;
    if (!fact || !this.detailCanForget() || !(opener instanceof HTMLElement)) return;
    const target = { scopeId: this.selectedScope(), memoryId: fact.memoryId,
      revision: fact.revision, opener };
    this.forgetTargets.set([...this.forgetTargets(), target]);
  }

  /** Hide protected content as soon as removal is acknowledged. */
  protected forgetAccepted(target: ForgetTarget): void {
    if (!this.isCurrentForget(target)) return;
    const index = factIndex(target.memoryId, this.facts());
    const generation = this.generation;
    this.hideFactText(target.memoryId);
    this.closeDetail();
    this.detailOpener = undefined;
    window.setTimeout(this.focusAfterForget.bind(this, index, generation), 0);
  }

  /** Prevent an older request from restoring text that has been removed. */
  private hideFactText(memoryId: string, reason = 'forgotten'): void {
    // Stop older reads before they can restore text that the server has hidden.
    this.listController?.abort();
    this.listRequestId += 1;
    this.detailController?.abort();
    this.query.set('');
    const remainingFacts = withoutHiddenFactText(memoryId, this.facts(), reason);
    this.facts.set(remainingFacts);
    this.listState.set(remainingFacts.length ? 'ready' : 'empty');
    this.sources.set([]);
    this.detailCanCorrect.set(false);
    this.detailCanForget.set(false);
  }

  /** Wait for the new list before restoring keyboard focus. */
  private focusAfterForget(index: number, generation: number): void {
    if (generation !== this.generation) return;
    focusAfterForget(index);
  }

  /** Let the person review a changed fact before repeating a decision. */
  protected reviewLatest(target: ForgetTarget): void {
    if (!this.isCurrentForget(target)) return;
    const fact = this.selectedFact();
    this.closeForget(target);
    if (fact) void this.openFact(fact, new Event('review'));
  }

  /** Dismiss only the chosen review and restore focus. */
  protected closeForget(target: ForgetTarget): void {
    if (this.isCurrentForget(target)) {
      this.forgetTargets.set(withoutForgetTarget(target, this.forgetTargets()));
    }
  }

  /** Discard content when the current review loses access. */
  protected forgetAccessLost(target: ForgetTarget): void {
    if (this.isCurrentForget(target)) this.revoke();
  }

  /** Keep a late receipt from changing another review. */
  private isCurrentForget(target: ForgetTarget): boolean {
    return this.forgetTargets().includes(target) && this.selectedScope() === target.scopeId;
  }

  /** Start a new draft for the selected scope. */
  protected openStore(event?: Event): void {
    this.clearStoreState();
    if (event?.currentTarget instanceof HTMLElement) {
      this.storeOpener = event.currentTarget;
    }
    this.storeOpen.set(true);
    this.storeState.set('editing');
    this.storeError.set('');
    this.storeText.set('');
    this.storeKind.set('fact');
    this.storeSource.set(firstTrustedSource(this.sources()));
  }

  /** Close the form without starting a new save. */
  protected cancelStore(): void {
    if (this.storeState() === 'saving' || this.storeState() === 'unknown') return;
    this.storeOpen.set(false);
    this.storeText.set('');
    this.storeSource.set(undefined);
    this.storeCommandId.set('');
    this.storeCommand = undefined;
  }

  /** Restore keyboard focus after the save dialog closes. */
  protected storeOverlayClosed(): void {
    this.cancelStore();
    this.storeOpener = undefined;
  }

  /** Keep a rejected draft available for correction. */
  protected retryFailedFact(): void {
    this.storeState.set('editing');
    this.storeError.set('');
  }

  /** Refresh the draft only from the text input. */
  protected storeTextChanged(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLTextAreaElement)) return;
    this.storeText.set(target.value);
    this.storeError.set('');
  }

  /** Check the selected fact kind before updating the draft. */
  protected storeKindChanged(event: Event): void {
    const kind = storeKindFromEvent(event);
    if (kind) this.storeKind.set(kind);
  }

  /** Show the actual size of the draft sent to Server. */
  protected storeBytes(): number {
    return storeBytes(this.storeText());
  }

  /** Explain what must change before a draft can be saved. */
  protected storeInputError(): string {
    if (!this.storeText()) return '';
    return this.storeValidation();
  }

  /** Check the draft against the rules for the selected scope. */
  protected storeValidation(): string {
    return storeValidation(this.storeText(), this.storeKind(), this.currentScopeKind());
  }

  /** Limit preferences to the person's own scope. */
  protected currentScopeKind(): Scope['scopeKind'] | undefined {
    const selected = this.selectedScope();
    const scope = this.scopes().find(scopeHasId.bind(null, selected));
    return scope?.scopeKind;
  }

  /** Remember the original command until the save outcome is known. */
  protected async saveFact(): Promise<void> {
    const validation = this.storeValidation();
    if (validation) {
      this.storeError.set(validation);
      return;
    }
    const commandId = `mem_${crypto.randomUUID()}`;
    this.storeCommandId.set(commandId);
    this.storeState.set('saving');
    this.storeError.set('');
    const payload = storePayload(commandId, this.storeText(), this.storeKind(), this.storeSource());
    const command: StoreCommand = { generation: this.generation,
      scopeId: this.selectedScope(), commandId, payload };
    this.storeCommand = command;
    try {
      const response = await fetch(`/api/memory/${encodeURIComponent(command.scopeId)}/facts`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        credentials: 'same-origin', cache: 'no-store', body: JSON.stringify(payload),
      });
      await this.applyStoreReply(response, command);
    } catch {
      if (this.isCurrentStoreCommand(command)) this.storeState.set('unknown');
    }
  }

  /** Apply a save result only while its command is current. */
  private async applyStoreReply(response: Response, command: StoreCommand): Promise<void> {
    if (!this.isCurrentStoreCommand(command)) return;
    const reply = await readStoreReply(response);
    if (!this.isCurrentStoreCommand(command)) return;
    if (reply.kind === 'access') {
      this.revoke();
      return;
    }
    if (reply.kind === 'saved') {
      this.storeState.set('saved');
      return;
    }
    if (reply.kind === 'failed') {
      this.storeState.set('failed');
      this.storeError.set('Nothing was saved. Check the fact and try again.');
      this.storeCommand = undefined;
      return;
    }
    if (reply.kind === 'busy') {
      this.storeRetryAfter.set(reply.retryAfter);
      this.storeState.set('busy');
      return;
    }
    this.storeState.set('unknown');
  }

  /** Reuse the original command after a temporary refusal. */
  protected async retryBusy(): Promise<void> {
    const command = this.storeCommand;
    if (this.storeState() !== 'busy' || !command || !this.isCurrentStoreCommand(command)) return;
    this.storeState.set('saving');
    await new Promise<void>(waitForRetry.bind(null, this.storeRetryAfter()));
    if (!this.isCurrentStoreCommand(command)) return;
    await this.sendSameCommand(command);
  }

  /** Keep the original id and body together across a retry. */
  private async sendSameCommand(command: StoreCommand): Promise<void> {
    this.storeState.set('saving');
    try {
      const response = await fetch(`/api/memory/${encodeURIComponent(command.scopeId)}/facts`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        credentials: 'same-origin', cache: 'no-store',
        body: JSON.stringify(command.payload),
      });
      await this.applyStoreReply(response, command);
    } catch {
      if (this.isCurrentStoreCommand(command)) this.storeState.set('unknown');
    }
  }

  /** Resolve a missing reply without writing another fact. */
  protected async checkStoreStatus(): Promise<void> {
    const command = this.storeCommand;
    if (this.storeState() !== 'unknown' || !command || !this.isCurrentStoreCommand(command)) return;
    try {
      const response = await fetch(`/api/memory/${encodeURIComponent(command.scopeId)}` +
        `/changes/${encodeURIComponent(command.commandId)}`, {
        credentials: 'same-origin', cache: 'no-store',
      });
      if (!this.isCurrentStoreCommand(command)) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        this.revoke();
        return;
      }
      if (!response.ok) return;
      const body: unknown = await response.json();
      if (!this.isCurrentStoreCommand(command)) return;
      if (isObject(body) && body['outcome'] === 'saved') this.storeState.set('saved');
      else if (isObject(body) && body['outcome'] === 'failed') {
        this.storeState.set('failed');
        this.storeCommand = undefined;
      }
    } catch {
      // Keep an unknown outcome unknown when the status read itself has no reply.
    }
  }

  /** Tell the person which source will be saved with the fact. */
  protected storeSourceLabel(): string {
    return storeSourceLabel(this.storeSource(), this.sources());
  }

  /** Restore keyboard focus after the detail dialog closes. */
  protected detailOverlayClosed(): void {
    if (this.selectedFact()) {
      this.detailController?.abort();
      this.selectedFact.set(undefined);
      this.detailState.set('');
    }
    this.detailOpener = undefined;
  }

  /** Show only scopes that the current requester can read. */
  private async loadScopes(): Promise<void> {
    this.scopeController?.abort();
    this.generation += 1;
    this.forgetTargets.set([]);
    this.clearStoreState();
    this.listController?.abort();
    this.detailController?.abort();
    this.selectedScope.set('');
    this.scopes.set([]);
    this.facts.set([]);
    this.selectedFact.set(undefined);
    this.sources.set([]);
    this.detailOpener = undefined;
    this.query.set('');
    this.cursor.set(null);
    this.nextCursor.set(null);
    this.detailState.set('');
    this.state.set('loading');
    this.listState.set('loading');
    const controller = new AbortController();
    this.scopeController = controller;
    this.scopeRequestId += 1;
    const requestId = this.scopeRequestId;
    const url = scopeUrl(this.groupId(), this.assistantId());
    const waiting = this.state.set.bind(this.state, 'applying');
    const result = await readJson(url, controller.signal, waiting);
    if (!isCurrentScopeRead(controller, requestId, this.scopeRequestId)) return;
    if (result.kind === 'access') { this.revoke(); return; }
    if (result.kind !== 'ok' || !isScopes(result.body)) {
      this.state.set('unavailable');
      return;
    }
    this.scopes.set(result.body.scopes.filter(canReadScope));
    this.state.set('ready');
    const firstScope = this.scopes()[0];
    if (firstScope) await this.chooseScope(firstScope.scopeId);
    else this.listState.set('empty');
  }

  /** Load a page for the current search and discard stale results. */
  private async loadFacts(): Promise<void> {
    const scopeId = this.selectedScope();
    if (!scopeId) return;
    this.listController?.abort();
    const controller = new AbortController();
    const generation = this.generation;
    this.listRequestId += 1;
    const requestId = this.listRequestId;
    this.listController = controller;
    this.listState.set('loading');
    const params = new URLSearchParams();
    params.set('q', this.query());
    const cursor = this.cursor();
    if (cursor) params.set('cursor', cursor);
    const url = `/api/memory/${encodeURIComponent(scopeId)}/facts?${params}`;
    const waiting = this.listState.set.bind(this.listState, 'applying');
    const result = await readJson(url, controller.signal, waiting);
    if (!isCurrentListRead(controller, generation, this.generation, requestId,
      this.listRequestId)) return;
    if (result.kind === 'access') { this.revoke(); return; }
    if (result.kind === 'invalid') {
      this.facts.set([]);
      this.listState.set('invalid');
      this.cursor.set(null);
      this.nextCursor.set(null);
      return;
    }
    if (result.kind === 'conflict') {
      const hadCursor = this.cursor() !== null;
      this.cursor.set(null);
      this.nextCursor.set(null);
      if (hadCursor) await this.loadFacts();
      else this.listState.set('conflict');
      return;
    }
    if (result.kind !== 'ok' || !isPage(result.body)) {
      this.listState.set('unavailable');
      return;
    }
    this.facts.set(result.body.facts);
    this.nextCursor.set(result.body.nextCursor);
    this.listState.set(result.body.facts.length ? 'ready' : 'empty');
  }

  /** Clear protected text, drafts and pending reads together on access loss. */
  protected revoke(): void {
    this.generation += 1;
    this.forgetTargets.set([]);
    this.scopeRequestId += 1;
    this.scopeController?.abort();
    this.listController?.abort();
    this.detailController?.abort();
    this.scopes.set([]);
    this.facts.set([]);
    this.sources.set([]);
    this.selectedFact.set(undefined);
    this.detailOpener = undefined;
    this.selectedScope.set('');
    this.query.set('');
    this.cursor.set(null);
    this.nextCursor.set(null);
    this.detailState.set('');
    this.clearStoreState();
    this.listState.set('empty');
    this.state.set('access');
  }

  /** Keep a draft or command from surviving a change of scope. */
  private clearStoreState(): void {
    this.storeOpen.set(false);
    this.storeText.set('');
    this.storeKind.set('fact');
    this.storeState.set('editing');
    this.storeError.set('');
    this.storeCommandId.set('');
    this.storeRetryAfter.set(1);
    this.storeSource.set(undefined);
    this.storeCommand = undefined;
    this.storeOpener = undefined;
  }

  /** Ignore a late save reply after the person changes context. */
  private isCurrentStoreCommand(command: StoreCommand): boolean {
    return this.storeCommand === command && command.generation === this.generation &&
      command.scopeId === this.selectedScope();
  }
}
