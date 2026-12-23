import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, effect, input, output, signal, untracked, type OnDestroy }
  from '@angular/core';
import { z } from 'zod';
import { modelAccessResponseSchema, modelAccessCandidatesResponseSchema,
  modelAccessCommandSchema, modelAccessReceiptSchema, modelAccessChangeSchema,
  type ModelAccessResponse, type ModelAccessCandidatesResponse } from '@opencrane/protocol';
import { HingeDrawer } from '../../../ui/hinge-drawer';
import type { TaskRouting } from './provider-api';

type Command = z.infer<typeof modelAccessCommandSchema>;
type Kind = Command['granteeKind'];
type Edit = Pick<Command, 'action' | 'granteeKind' | 'granteeId'>;
type Grantee = Edit & { displayName: string; memberCount?: number | undefined };
export type AccessOutcome = { modelId: string; commandId: string; operation: Edit['action'];
  grantee: Grantee; phase: Phase };
type Phase = 'ready' | 'loading' | 'applying' | 'saved' | 'conflict' | 'unavailable'
  | 'unknown' | 'access' | 'failed' | 'no_effect';
const recoverySchema = z.object({
  modelId: modelAccessResponseSchema.shape.modelId,
  commandId: modelAccessCommandSchema.shape.commandId,
  operation: z.enum(['grant', 'revoke']),
}).strict();
type Recovery = z.infer<typeof recoverySchema>;
type Pending = Recovery & { body?: Command; phase: 'applying' | 'unknown' | 'unavailable' };
const storagePrefix = 'model-access:';
const failureSchema = z.object({ status: z.string(), reason: z.string().optional() });
const reasons: Record<string, string> = {
  model_unavailable: 'This model is no longer available for this change.',
  target_unavailable: 'This person, group or assistant is no longer available.',
  target_changed: 'This person or assistant changed during the access check.',
};

@Component({
  selector: 'oc-model-access-editor', imports: [HingeDrawer, NgTemplateOutlet],
  templateUrl: './model-access-editor.component.html', styleUrl: './model-access-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelAccessEditor implements OnDestroy {
  readonly inlineModel = input('');
  readonly outcome = output<AccessOutcome>();
  protected readonly reference = signal('');
  private readonly chosen = signal<Grantee[]>([]);
  private readonly target = signal<Grantee | undefined>(undefined);
  readonly denied = input(false);
  readonly routing = input<TaskRouting>({});
  readonly lostAccess = output<void>();
  readonly opened = signal(false);
  protected readonly model = signal('');
  protected readonly list = signal<ModelAccessResponse | undefined>(undefined);
  protected readonly candidates = signal<ModelAccessCandidatesResponse | undefined>(undefined);
  protected readonly kind = signal<Kind>('member');
  protected readonly phase = signal<Phase>('ready');
  protected readonly detail = signal('');
  protected readonly busy = signal(false);
  protected readonly picking = signal(false);
  protected readonly edit = signal<Edit | undefined>(undefined);
  protected opener: HTMLElement | undefined;
  protected readonly kinds: Kind[] = ['member', 'team', 'assistant'];
  protected readonly glyphs = { member: '♙', team: '♧', assistant: '▲' };
  protected readonly labels = { member: 'Person', team: 'Group', assistant: 'Assistant' };
  protected readonly messages: Record<Phase, string> = {
    ready: '', loading: 'Loading access…', applying: 'Applying', saved: 'Saved',
    conflict: 'Access changed. Review before saving.', unavailable: 'Nothing changed',
    unknown: 'Outcome unknown', access: 'Access lost. Details cleared.',
    failed: 'Access could not be loaded.', no_effect: 'Nothing to remove',
  };
  private readonly pending = new Map<string, Pending>();
  private request = new AbortController();
  private generation = 0;
  private candidateRead = 0;

  /** Follow access loss and report the active change to the surrounding setup page. */
  constructor() {
    effect(this.clearDenied.bind(this));
    effect(this.openInline.bind(this));
    effect(this.reportOutcome.bind(this));
  }
  /** Open the requested model in setup only while the parent still allows it. */
  private openInline(): void {
    const model = this.inlineModel();
    if (model && !this.denied()) void untracked(this.open.bind(this, model));
  }
  /** Report the chosen recipient, request reference and current result together. */
  private reportOutcome(): void {
    const grantee = this.target();
    if (!grantee) return;
    const outcome = { modelId: this.model(), commandId: this.reference(),
      operation: grantee.action, grantee, phase: this.phase() };
    this.outcome.emit(outcome);
  }
  /** Combine existing grants with local choices once per recipient and kind. */
  protected chips(): Grantee[] {
    const rows = new Map<string, Grantee>();
    for (const grant of this.list()?.grants ?? []) {
      if (grant.state !== 'granted') continue;
      const row: Grantee = { ...grant, action: 'revoke' };
      rows.set(grant.granteeKind + grant.granteeId, row);
    }
    for (const candidate of this.chosen()) {
      rows.set(candidate.granteeKind + candidate.granteeId, candidate);
    }
    return [...rows.values()];
  }
  /** Clear access details once when the parent reports a refusal. */
  private clearDenied(): void {
    if (!this.denied() || this.phase() === 'access') return;
    this.clearAccess();
  }
  /** Discard pending changes and saved references while leaving a visible refusal. */
  private clearAccess(): void {
    const opened = this.opened();
    this.close();
    this.pending.clear();
    clearStoredCommands();
    this.phase.set('access');
    this.opened.set(opened);
  }
  /** Refresh one model before checking a change recovered from the previous visit. */
  async open(model: string, opener?: HTMLElement): Promise<void> {
    this.close();
    this.request = new AbortController();
    this.model.set(model);
    this.opener = opener;
    this.opened.set(true);
    const recovered = this.inlineModel() || this.pending.has(model)
      ? undefined : readStoredCommand(model);
    if (recovered) {
      this.pending.set(model, { ...recovered, phase: 'unknown' });
    }
    this.phase.set(this.pending.get(model)?.phase ?? 'loading');
    const generation = this.generation;
    const fresh = await this.refresh();
    if (recovered && fresh && generation === this.generation) await this.check();
  }
  /** Stop outstanding reads and clear the visible form without losing a pending change. */
  close(): void {
    this.request.abort();
    this.generation += 1;
    this.opened.set(false);
    this.list.set(undefined);
    this.candidates.set(undefined);
    this.edit.set(undefined);
    this.target.set(undefined);
    this.chosen.set([]);
    this.reference.set('');
    this.detail.set('');
    this.busy.set(false);
    this.picking.set(false);
  }
  /** Cancel outstanding work when the editor leaves the page. */
  ngOnDestroy(): void {
    this.close();
  }
  /** List the tasks that use this model by default. */
  protected taskRoute(): string {
    const tasks: string[] = [];
    for (const [task, route] of Object.entries(this.routing())) {
      if (route.model === this.model()) tasks.push(task.replaceAll('_', ' '));
    }
    return tasks.join(', ') || 'No default task route';
  }
  /** Show that a grant is still being applied before reporting its saved state. */
  protected rowState(row: ModelAccessResponse['grants'][number]): string {
    if (row.projection === 'applying') return '◌ Applying';
    if (row.state === 'granted') return '✓ Granted';
    return '○ No access';
  }
  /** Report an empty audience only after checking the full grant list. */
  protected noAudience(): boolean {
    const list = this.list();
    return !!list && list.grants.length === list.grantTotal && !list.grants.some(isGranted);
  }
  /** Prevent competing edits while permissions or a pending change need to be checked. */
  protected locked(allowEdit = false): boolean {
    return this.busy() || (!allowEdit && !!this.edit()) || this.pending.has(this.model())
      || !this.list()?.canManage || this.phase() === 'conflict';
  }
  /** Keep the selected action and recipient together even after the picker closes. */
  protected choose(action: Edit['action'], granteeKind: Kind, granteeId: string,
    allowEdit = false): void {
    if (this.locked(allowEdit)) return;
    this.edit.set({ action, granteeKind, granteeId });
    const rows = this.chips();
    let grantee = rows.find(matchesGrantee(granteeKind, granteeId));
    if (!grantee) {
      const candidate = this.candidates()?.rows.find(matchesCandidate(granteeId));
      if (candidate) {
        grantee = { action, granteeKind, granteeId, displayName: candidate.displayName,
          memberCount: candidate.memberCount };
        this.chosen.set([...this.chosen(), grantee]);
      }
    }
    const target = grantee ? { ...grantee, action } : undefined;
    this.target.set(target);
    if (this.inlineModel()) this.candidates.set(undefined);
    this.reference.set('');
    this.phase.set('ready');
  }
  /** Accept an access list only for the model currently being edited. */
  protected async refresh(): Promise<boolean> {
    if (this.busy() || this.phase() === 'access') return false;
    this.busy.set(true);
    this.edit.set(undefined);
    const reply = await this.call('');
    if (!reply) return false;
    this.busy.set(false);
    const parsed = modelAccessResponseSchema.safeParse(reply.data);
    if (reply.code !== 200 || !parsed.success || parsed.data.modelId !== this.model()) {
      if (!this.pending.has(this.model()) && this.phase() !== 'conflict') {
        this.phase.set('failed');
      }
      return false;
    }
    this.list.set(parsed.data);
    this.detail.set('');
    if (!this.pending.has(this.model())) this.phase.set('ready');
    return true;
  }
  /** Start a new recipient search without repeating the same outstanding lookup. */
  protected async add(kind: Kind): Promise<void> {
    if (this.locked() || (this.picking() && this.kind() === kind)) return;
    this.kind.set(kind);
    this.candidates.set(undefined);
    await this.readCandidates();
  }
  /** Request the next page only when the current choices allow another edit. */
  protected async loadMore(): Promise<void> {
    const next = this.candidates()?.next;
    if (!next || this.picking() || this.locked()) return;
    await this.readCandidates(next);
  }
  /** Merge a fresh page by recipient ID and ignore replies from a replaced search. */
  private async readCandidates(after?: string): Promise<void> {
    this.picking.set(true);
    this.detail.set('');
    const read = ++this.candidateRead;
    const cursor = after ? `&after=${encodeURIComponent(after)}` : '';
    const reply = await this.call(`/candidates?kind=${this.kind()}${cursor}&limit=50`);
    if (!reply || read !== this.candidateRead) return;
    this.picking.set(false);
    const parsed = modelAccessCandidatesResponseSchema.safeParse(reply.data);
    if (reply.code !== 200 || !parsed.success) {
      this.detail.set('Candidates could not be loaded. Try the same action again.');
      return;
    }
    const rows = new Map<string, ModelAccessCandidatesResponse['rows'][number]>();
    if (after) {
      for (const row of this.candidates()?.rows ?? []) rows.set(row.id, row);
    }
    for (const row of parsed.data.rows) rows.set(row.id, row);
    this.candidates.set({ ...parsed.data, rows: [...rows.values()] });
  }
  /** Assign one command reference to the edit and remember the saved sequence it uses. */
  protected async save(): Promise<void> {
    const edit = this.edit();
    const list = this.list();
    if (!edit || !list || this.busy() || this.pending.has(this.model())) return;
    const body = { commandId: crypto.randomUUID(), expectedSequence: list.expectedSequence, ...edit };
    this.pending.set(this.model(), { body, phase: 'unknown', modelId: this.model(),
      commandId: body.commandId, operation: body.action });
    this.reference.set(body.commandId);
    this.edit.set(undefined);
    await this.send();
  }
  /** Keep the original command for status checks until a matching receipt arrives. */
  protected async send(): Promise<void> {
    const pending = this.pending.get(this.model());
    if (!pending?.body || this.busy()) return;
    if (!this.inlineModel()) storeCommand(pending);
    this.busy.set(true);
    this.phase.set('applying');
    // Treat a closed drawer or lost reply as uncertain until a status read proves the result.
    pending.phase = 'unknown';
    const reply = await this.call('', pending.body);
    if (!reply) return;
    this.busy.set(false);
    const receipt = modelAccessReceiptSchema.safeParse(reply.data);
    if (reply.code === 200 && receipt.success
      && this.matchesCommand(receipt.data, pending)) {
      pending.phase = 'applying';
      await this.check();
      return;
    }
    this.showFailure(pending, reply);
  }
  /** Separate a confirmed conflict or refusal from a change with an uncertain result. */
  private showFailure(pending: Pending, reply: { code: number; data: unknown }): void {
    const failure = failureSchema.safeParse(reply.data);
    const status = failure.data?.status;
    if (reply.code === 409 || (reply.code === 200 && status === 'no_effect')) {
      this.pending.delete(this.model());
      if (!this.inlineModel()) removeStoredCommand(this.model());
      this.phase.set(reply.code === 409 ? 'conflict' : 'no_effect');
      this.detail.set(reasons[failure.data?.reason ?? ''] ?? 'The grant list may have changed.');
      if (status === 'no_effect') this.detail.set('');
      return;
    }
    pending.phase = reply.code === 503 && status === 'unavailable' ? 'unavailable' : 'unknown';
    if (pending.phase === 'unavailable' && !this.inlineModel()) {
      removeStoredCommand(this.model());
    }
    this.phase.set(pending.phase);
  }
  /** Confirm both permission updates before refreshing the visible list of grants. */
  protected async check(): Promise<void> {
    const pending = this.pending.get(this.model());
    if (!pending || this.busy()) return;
    const generation = this.generation;
    this.busy.set(true);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const reply = await this.call(`/changes/${pending.commandId}`);
      if (!reply) return;
      const parsed = modelAccessChangeSchema.safeParse(reply.data);
      if (reply.code !== 200 || !parsed.success
        || !this.matchesCommand(parsed.data, pending)) {
        pending.phase = 'unknown';
        break;
      }
      pending.phase = 'applying';
      this.phase.set('applying');
      if (parsed.data.projection.content === 'current' && parsed.data.projection.iam === 'current') {
        this.busy.set(false);
        const fresh = await this.refresh();
        if (generation !== this.generation) return;
        if (fresh && this.confirmSaved(parsed.data.sequence)) return;
        if (!fresh) pending.phase = 'unknown';
        break;
      }
    }
    this.busy.set(false);
    this.phase.set(pending.phase);
  }
  /** Require the command, model and operation to agree before trusting a receipt. */
  private matchesCommand(receipt: z.infer<typeof modelAccessReceiptSchema>, pending: Pending): boolean {
    const operation = pending.operation === 'grant' ? 'grant.given' : 'grant.revoked';
    return receipt.commandId === pending.commandId && receipt.modelId === pending.modelId
      && receipt.operation === operation;
  }
  /** Remove a pending change only once the refreshed list has reached its sequence. */
  private confirmSaved(sequence: number): boolean {
    const list = this.list();
    if (!list || list.expectedSequence < sequence || list.projection.content !== 'current') {
      return false;
    }
    const target = this.target();
    if (target?.action === 'revoke') {
      const remaining: Grantee[] = [];
      for (const row of this.chosen()) {
        if (row.granteeId !== target.granteeId || row.granteeKind !== target.granteeKind) {
          remaining.push(row);
        }
      }
      this.chosen.set(remaining);
    }
    this.pending.delete(this.model());
    if (!this.inlineModel()) removeStoredCommand(this.model());
    this.phase.set('saved');
    return true;
  }
  /** Cancel stale requests and clear protected details immediately on a refusal. */
  private async call(suffix: string, body?: Command) {
    const generation = this.generation;
    const signal = AbortSignal.any([this.request.signal, AbortSignal.timeout(10_000)]);
    const options: RequestInit = { signal, cache: 'no-store' };
    if (body) {
      options.method = 'POST';
      options.headers = { 'content-type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    try {
      const response = await fetch(`/api/org/models/${this.model()}/access${suffix}`, options);
      if (generation !== this.generation) return undefined;
      if (response.status === 401 || response.status === 403) {
        this.clearAccess();
        this.lostAccess.emit();
        return undefined;
      }
      const data: unknown = await response.json();
      if (generation === this.generation) return { code: response.status, data };
    } catch {
      if (generation === this.generation) return { code: 0, data: undefined };
    }
    return undefined;
  }
}
/** Count only recipients with an active grant. */
function isGranted(grant: ModelAccessResponse['grants'][number]): boolean {
  return grant.state === 'granted';
}

/** Recover a checked reference for this model and discard unreadable entries. */
function readStoredCommand(modelId: string): Recovery | undefined {
  try {
    const value = sessionStorage.getItem(storagePrefix + modelId);
    if (value === null) return undefined;
    const parsed = recoverySchema.safeParse(JSON.parse(value));
    if (parsed.success && parsed.data.modelId === modelId) return parsed.data;
  } catch {
    // Discard unreadable entries without exposing their contents.
  }
  removeStoredCommand(modelId);
  return undefined;
}
/** Save just the references needed to follow an uncertain change after reload. */
function storeCommand(pending: Pending): void {
  const reference: Recovery = { modelId: pending.modelId, commandId: pending.commandId,
    operation: pending.operation };
  try {
    sessionStorage.setItem(storagePrefix + pending.modelId, JSON.stringify(reference));
  } catch {
    // Keep the in-memory command when the browser blocks storage.
    return;
  }
}
/** Forget the saved change for this model without disturbing other checks. */
function removeStoredCommand(modelId: string): void {
  try {
    sessionStorage.removeItem(storagePrefix + modelId);
  } catch {
    // Allow status checks to finish when storage is unavailable.
    return;
  }
}
/** Remove all saved model changes on access loss and leave other session data alone. */
function clearStoredCommands(): void {
  try {
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key?.startsWith(storagePrefix)) sessionStorage.removeItem(key);
    }
  } catch {
    // Clear visible details even when the browser blocks storage.
    return;
  }
}

/** Find the existing selection for one recipient and kind. */
function matchesGrantee(kind: Kind, id: string): (row: Grantee) => boolean {
  /** Check the kind as different recipient lists can share an ID. */
  function matches(row: Grantee): boolean {
    return row.granteeKind === kind && row.granteeId === id;
  }
  return matches;
}
/** Find one eligible recipient in the current search results. */
function matchesCandidate(id: string): (row: { id: string }) => boolean {
  /** Compare the selected ID within this recipient list. */
  function matches(row: { id: string }): boolean {
    return row.id === id;
  }
  return matches;
}
