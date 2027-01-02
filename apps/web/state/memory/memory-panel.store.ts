/** @file Keep a single Memory visit current when a person changes scope or loses access. */
import { signal } from '@angular/core';
import type {
  MemoryFact as Fact,
  MemoryPage,
  MemoryPageFact as PageFact,
  MemoryScope as Scope,
  MemorySource as Source,
} from '@opencrane/protocol-memory-reads/types';
import { MemoryReadReason, MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import { canReadScope } from './memory-panel-data';
import { factIndex, withoutForgetTarget, withoutHiddenFactText } from './memory-panel-forget';
import {
  isCurrentDetailRead,
  isCurrentListRead,
  isCurrentScopeRead,
  readDetail,
  readPage,
  readScopes,
  scopeHasId,
  scopeUrl,
  selectedScopeAudience,
} from './requests/memory-panel-reads';
import { ReadOutcome, type DetailRead, type JsonRead } from './requests/memory-panel-reads.types';
import {
  DetailState,
  ListState,
  ScopeState,
  type ForgetReview,
  type MemoryContext,
} from './memory-panel.types';
import { MemorySaveStore } from './save/memory-save.store';

/** Clear the last readable text whenever Server withdraws that revision. */
const hiddenReasons = new Set<string>([
  MemoryReadReason.Forgotten,
  MemoryReadReason.Quarantined,
  MemoryReadReason.Destroyed,
]);

/** Keep private facts and their pending requests within one visit to Memory. */
export class MemoryPanelStore<Opener>
{
  private readonly scopeList = signal<Scope[]>([]);
  private readonly factList = signal<PageFact[]>([]);
  private readonly sourceList = signal<Source[]>([]);
  private readonly scopeId = signal('');
  private readonly fact = signal<Fact | undefined>(undefined);
  private readonly canCorrect = signal(false);
  private readonly canForget = signal(false);
  private readonly reviews = signal<ForgetReview<Opener>[]>([]);
  private readonly scopeStatus = signal<ScopeState>(ScopeState.Loading);
  private readonly listStatus = signal<ListState>(ListState.Loading);
  private readonly detailStatus = signal<DetailState>(DetailState.Idle);
  private readonly search = signal('');
  private readonly page = signal<string | null>(null);
  private readonly next = signal<string | null>(null);
  private readonly releaseFocus: () => void;

  private generation = 0;
  private scopeRequestId = 0;
  private listRequestId = 0;
  private scopeController?: AbortController;
  private listController?: AbortController;
  private detailController?: AbortController;

  /** List the collections this person can currently read. */
  readonly scopes = this.scopeList.asReadonly();
  /** Show one page of results for the selected collection and search. */
  readonly facts = this.factList.asReadonly();
  /** Offer only the source information returned with the current detail. */
  readonly sources = this.sourceList.asReadonly();
  /** Identify the collection used for subsequent reads and changes. */
  readonly selectedScope = this.scopeId.asReadonly();
  /** Expose the fact only while its detail is available to this person. */
  readonly selectedFact = this.fact.asReadonly();
  /** Allow a correction only when the current detail grants permission. */
  readonly detailCanCorrect = this.canCorrect.asReadonly();
  /** Allow removal only when the current detail grants permission. */
  readonly detailCanForget = this.canForget.asReadonly();
  /** Keep earlier removal reviews available while another fact is selected. */
  readonly forgetTargets = this.reviews.asReadonly();
  /** Show whether the panel can offer collections for this visit. */
  readonly state = this.scopeStatus.asReadonly();
  /** Distinguish an empty result from a failed or pending search. */
  readonly listState = this.listStatus.asReadonly();
  /** Keep unavailable details separate from confirmed removals. */
  readonly detailState = this.detailStatus.asReadonly();
  /** Hold the search text for this collection in page memory. */
  readonly query = this.search.asReadonly();
  /** Identify the current results page or use null for the first page. */
  readonly cursor = this.page.asReadonly();
  /** Offer the next page only when Server returned a cursor. */
  readonly nextCursor = this.next.asReadonly();
  /** Keep the save draft and its recovery command within the current visit. */
  readonly saveForm = new MemorySaveStore(this.revoke.bind(this));

  /** Release the old view's focus targets whenever its permissions or scope change. */
  constructor(releaseFocus: () => void)
  {
    this.releaseFocus = releaseFocus;
  }

  /** Never start a read while the containing session refuses access. */
  async visit(context: MemoryContext): Promise<void>
  {
    if (context.accessDenied)
    {
      this.revoke();
      return;
    }
    this.clearVisit();
    this.scopeStatus.set(ScopeState.Loading);
    this.listStatus.set(ListState.Loading);
    const controller = new AbortController();
    this.scopeController = controller;
    const requestId = this.scopeRequestId;
    const url = scopeUrl(context.groupId, context.assistantId);
    const waiting = this.scopeStatus.set.bind(this.scopeStatus, ScopeState.Applying);
    const result = await readScopes(url, controller.signal, waiting);
    if (!isCurrentScopeRead(controller, requestId, this.scopeRequestId))
      return;
    if (result.kind === ReadOutcome.AccessLost)
    {
      this.revoke();
      return;
    }
    if (result.kind !== ReadOutcome.Checked)
    {
      this.scopeStatus.set(ScopeState.Unavailable);
      return;
    }
    const scopes = result.body.scopes.filter(canReadScope);
    this.scopeList.set(scopes);
    this.scopeStatus.set(ScopeState.Ready);
    const firstScope = scopes[0];
    if (firstScope)
      await this.chooseScope(firstScope.scopeId);
    else
      this.listStatus.set(ListState.Empty);
  }

  /** Discard all protected data together before showing the access message. */
  revoke(): void
  {
    this.clearVisit();
    this.listStatus.set(ListState.Empty);
    this.scopeStatus.set(ScopeState.Access);
  }

  /** Invalidate replies even when a later visit requests exactly the same scopes. */
  private clearVisit(): void
  {
    this.scopeRequestId += 1;
    this.scopeController?.abort();
    this.scopeList.set([]);
    this.clearScope();
  }

  /** A draft, its source and the pending reviews must share one scope. */
  private clearScope(): void
  {
    this.generation += 1;
    this.listController?.abort();
    this.closeDetail();
    this.reviews.set([]);
    this.saveForm.clear();
    this.scopeId.set('');
    this.factList.set([]);
    this.search.set('');
    this.page.set(null);
    this.next.set(null);
    this.releaseFocus();
  }

  /** Show the audience before asking the person to save. */
  selectedScopeAudience(): string
  {
    return selectedScopeAudience(this.scopes(), this.selectedScope());
  }

  /** Limit preferences and removal to a person's own facts. */
  currentScopeKind(): Scope['scopeKind'] | undefined
  {
    const matches = scopeHasId.bind(null, this.selectedScope());
    const scopes = this.scopes();
    const scope = scopes.find(matches);
    return scope?.scopeKind;
  }

  /** Use only the source visible when the person opens the form. */
  openStore(): void
  {
    const scopeId = this.selectedScope();
    if (!scopeId)
      return;
    const context = { scopeId, scopeKind: this.currentScopeKind(), sources: this.sources() };
    this.saveForm.open(context);
  }

  /** Load the first page after switching scope. */
  async chooseScope(scopeId: string): Promise<void>
  {
    if (!scopeId || scopeId === this.selectedScope())
      return;
    this.clearScope();
    this.scopeId.set(scopeId);
    await this.loadFacts();
  }

  /** Start a new search without carrying a cursor across queries. */
  queryChanged(value: string): void
  {
    this.search.set(value);
    this.page.set(null);
    void this.loadFacts();
  }

  /** Continue the current search from its last returned cursor. */
  async nextPage(): Promise<void>
  {
    const next = this.nextCursor();
    if (!next)
      return;
    this.page.set(next);
    await this.loadFacts();
  }

  /** Discard replies for a previous scope or an older search. */
  private async loadFacts(): Promise<void>
  {
    const scopeId = this.selectedScope();
    if (!scopeId)
      return;
    this.listController?.abort();
    const controller = new AbortController();
    const generation = this.generation;
    this.listRequestId += 1;
    const requestId = this.listRequestId;
    this.listController = controller;
    this.listStatus.set(ListState.Loading);
    const waiting = this.listStatus.set.bind(this.listStatus, ListState.Applying);
    const result = await readPage(scopeId, this.query(), this.cursor(), controller.signal, waiting);
    if (!isCurrentListRead(controller, generation, this.generation, requestId, this.listRequestId))
      return;
    await this.applyPage(result);
  }

  /** A stale cursor may restart once. A conflict on the first page stops the search. */
  private async applyPage(result: JsonRead<MemoryPage>): Promise<void>
  {
    switch (result.kind)
    {
      case ReadOutcome.AccessLost:
        this.revoke();
        return;
      case ReadOutcome.Invalid:
        this.factList.set([]);
        this.listStatus.set(ListState.Invalid);
        this.page.set(null);
        this.next.set(null);
        return;
      case ReadOutcome.Conflict:
      {
        const hadCursor = this.cursor() !== null;
        this.page.set(null);
        this.next.set(null);
        if (hadCursor)
          await this.loadFacts();
        else
          this.listStatus.set(ListState.Conflict);
        return;
      }
      case ReadOutcome.Unavailable:
        this.listStatus.set(ListState.Unavailable);
        return;
      case ReadOutcome.Checked:
        this.showFacts(result.body.facts);
        this.next.set(result.body.nextCursor);
    }
  }

  /** Keep an empty result distinct from a failed read. */
  private showFacts(facts: PageFact[]): void
  {
    this.factList.set(facts);
    this.listStatus.set(facts.length ? ListState.Ready : ListState.Empty);
  }

  /** Open a new detail with no permissions inherited from the previous fact. */
  async openFact(fact: Fact): Promise<void>
  {
    this.closeDetail();
    const controller = new AbortController();
    const generation = this.generation;
    this.detailController = controller;
    this.fact.set(fact);
    const scopeId = this.selectedScope();
    const waiting = this.detailStatus.set.bind(this.detailStatus, DetailState.Applying);
    const result = await readDetail(scopeId, fact.memoryId, controller.signal, waiting);
    if (isCurrentDetailRead(controller, generation, this.generation))
      this.detailLoaded(result);
  }

  /** Stop pending reads and remove the private source when the dialog closes. */
  closeDetail(): void
  {
    this.detailController?.abort();
    this.fact.set(undefined);
    this.sourceList.set([]);
    this.canCorrect.set(false);
    this.canForget.set(false);
    this.detailStatus.set(DetailState.Idle);
  }

  /** Keep the list and the selected revision together when refreshing after an edit. */
  detailLoaded(result: DetailRead, changed = false): void
  {
    switch (result.kind)
    {
      case ReadOutcome.AccessLost:
        this.revoke();
        return;
      case ReadOutcome.Checked:
        if (changed)
          this.stopList();
        this.replaceRevision(result.detail.fact);
        this.sourceList.set(result.detail.sources);
        this.canCorrect.set(result.detail.canCorrect === true);
        this.canForget.set(result.detail.canForget &&
          this.currentScopeKind() === MemoryScopeKind.Person);
        this.detailStatus.set(DetailState.Ready);
        return;
      case ReadOutcome.Missing:
        this.markMissing(result.reason);
        return;
      case ReadOutcome.Unavailable:
        this.detailStatus.set(DetailState.Unavailable);
    }
  }

  /** A refreshed revision can belong to a row outside the current page. */
  private replaceRevision(fact: Fact): void
  {
    const index = factIndex(fact.memoryId, this.facts());
    const facts = [...this.facts()];
    if (index >= 0)
      facts[index] = fact;
    this.factList.set(facts);
    this.fact.set(fact);
  }

  /** Do not display old text when Server reports it has been hidden. */
  private markMissing(reason: string): void
  {
    const fact = this.selectedFact();
    if (fact && hiddenReasons.has(reason))
    {
      this.hideFactText(fact.memoryId, reason);
      this.fact.set({ ...fact, text: '' });
    }
    this.canCorrect.set(false);
    this.canForget.set(false);
    this.detailStatus.set(DetailState.Missing);
  }

  /** Review the precise revision on screen when the person chooses Forget. */
  openForget(opener: Opener): void
  {
    const fact = this.selectedFact();
    if (!fact || !this.detailCanForget())
      return;
    const target = {
      scopeId: this.selectedScope(),
      memoryId: fact.memoryId,
      revision: fact.revision,
      opener,
    };
    this.reviews.set([...this.forgetTargets(), target]);
  }

  /** Return the row position for focus only after accepting the correct receipt. */
  forgetAccepted(target: ForgetReview<Opener>): number | undefined
  {
    if (!this.isCurrentForget(target))
      return undefined;
    const index = factIndex(target.memoryId, this.facts());
    this.hideFactText(target.memoryId, MemoryReadReason.Forgotten);
    this.closeDetail();
    return index;
  }

  /** Prevent an earlier page from restoring a revision that has since changed. */
  private stopList(): void
  {
    this.listController?.abort();
    this.listRequestId += 1;
  }

  /** Erase the search as well as the row because either can contain the hidden text. */
  private hideFactText(memoryId: string, reason: string): void
  {
    this.stopList();
    this.detailController?.abort();
    this.search.set('');
    const remaining = withoutHiddenFactText(memoryId, this.facts(), reason);
    this.showFacts(remaining);
    this.sourceList.set([]);
    this.canCorrect.set(false);
    this.canForget.set(false);
  }

  /** Let the person review a changed fact before repeating a decision. */
  reviewLatest(target: ForgetReview<Opener>): void
  {
    if (!this.isCurrentForget(target))
      return;
    const fact = this.selectedFact();
    this.closeForget(target);
    if (fact)
      void this.openFact(fact);
  }

  /** Dismiss one review without affecting any others. */
  closeForget(target: ForgetReview<Opener>): void
  {
    if (this.isCurrentForget(target))
      this.reviews.set(withoutForgetTarget(target, this.forgetTargets()));
  }

  /** A previous visit cannot revoke a newer one. */
  forgetAccessLost(target: ForgetReview<Opener>): void
  {
    if (this.isCurrentForget(target))
      this.revoke();
  }

  /** Ignore late receipts for a review that has already closed. */
  private isCurrentForget(target: ForgetReview<Opener>): boolean
  {
    const targets = this.forgetTargets();
    return targets.includes(target) && this.selectedScope() === target.scopeId;
  }
}
