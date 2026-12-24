/** @file Load model access and check grant changes against the list the admin reviewed. */

import { bothProjectionsCurrent } from '../../../projections';
import { effect, signal, untracked, type Signal } from '@angular/core';
import type { z } from 'zod';
import {
  modelAccessResponseSchema,
  modelAccessCandidatesResponseSchema,
  modelAccessWriteReplySchema,
  modelAccessChangeSchema,
  type modelAccessReceiptSchema,
} from '@opencrane/protocol-models-access';
import type {
  ModelAccessResponse,
  ModelAccessCandidatesResponse,
} from '@opencrane/protocol-models-access/types';
import { knownLabel } from '../../../presentation';
import { GrantProjection, type TaskRouting } from '../requests/provider.types';
import { isGranted, taskNames } from '../table/model-usage';
import {
  AccessPhase, type AccessOutcome,
  type AccessWriteReply, type Command, type Edit, type Grantee, type Kind, type Pending,
} from './model-access.types';
import {
  clearStoredCommands, readStoredCommand, removeStoredCommand, storeCommand,
} from './model-access-recovery';
import {
  GranteeKind, GrantAction, GrantOperation, GrantRefusal, type AccessReply,
} from '../../../access/grant.types';

const reasons: Record<string, string> = {
  model_unavailable: 'This model is no longer available for this change.',
  target_unavailable: 'This person, group or assistant is no longer available.',
  target_changed: 'This person or assistant changed during the access check.',
};

/** Explain a checked refusal without using details from a successful receipt. */
function conflictMessage(data: AccessWriteReply | undefined): string
{
  const reason = data && 'reason' in data ? data.reason : undefined;
  return knownLabel(reasons, reason, 'The grant list may have changed.');
}

/** Keep a single editor’s grants, pending decisions and paging requests together. */
export class ModelAccessStore
{
  private readonly inlineModel: Signal<string>;
  private readonly denied: Signal<boolean>;
  private readonly routing: Signal<TaskRouting>;
  private readonly lostAccess: () => void;
  private readonly outcome: (result: AccessOutcome) => void;
  private readonly referenceValue = signal('');
  private readonly chosen = signal<Grantee[]>([]);
  private readonly target = signal<Grantee | undefined>(undefined);
  private readonly openedValue = signal(false);
  private readonly modelValue = signal('');
  private readonly listValue = signal<ModelAccessResponse | undefined>(undefined);
  private readonly candidatesValue = signal<ModelAccessCandidatesResponse | undefined>(undefined);
  private readonly kindValue = signal<Kind>(GranteeKind.member);
  private readonly phaseValue = signal<AccessPhase>(AccessPhase.Ready);
  private readonly detailValue = signal('');
  private readonly busyValue = signal(false);
  private readonly pickingValue = signal(false);
  private readonly editValue = signal<Edit | undefined>(undefined);
  private readonly openerValue = signal<HTMLElement | undefined>(undefined);

  /** Show the reference for the most recent request. */
  readonly reference = this.referenceValue.asReadonly();
  /** Indicate whether the access editor is open. */
  readonly opened = this.openedValue.asReadonly();
  /** Identify the model whose permissions the admin is editing. */
  readonly model = this.modelValue.asReadonly();
  /** Show the last checked list of grants for this model. */
  readonly list = this.listValue.asReadonly();
  /** List the recipients returned by the current search. */
  readonly candidates = this.candidatesValue.asReadonly();
  /** Choose which type of recipient the next lookup should return. */
  readonly kind = this.kindValue.asReadonly();
  /** Indicate whether the current change can be sent or checked. */
  readonly phase = this.phaseValue.asReadonly();
  /** Explain why an access change needs another step. */
  readonly detail = this.detailValue.asReadonly();
  /** Keep the editor locked while a grant request is in progress. */
  readonly busy = this.busyValue.asReadonly();
  /** Prevent overlapping requests for more recipients. */
  readonly picking = this.pickingValue.asReadonly();
  /** Show the proposed change before the admin confirms it. */
  readonly edit = this.editValue.asReadonly();
  /** Remember the control to focus when the drawer closes. */
  readonly opener = this.openerValue.asReadonly();

  private readonly pending = new Map<string, Pending>();
  private request = new AbortController();
  private generation = 0;
  private candidateRead = 0;

  /** Follow access loss and report the active change to the surrounding setup page. */
  constructor(
    inlineModel: Signal<string>,
    denied: Signal<boolean>,
    routing: Signal<TaskRouting>,
    lostAccess: () => void,
    outcome: (result: AccessOutcome) => void,
  )
  {
    this.inlineModel = inlineModel;
    this.denied = denied;
    this.routing = routing;
    this.lostAccess = lostAccess;
    this.outcome = outcome;
    effect(this.clearDenied.bind(this));
    effect(this.openInline.bind(this));
    effect(this.reportOutcome.bind(this));
  }
  /** Open the requested model in setup only while the parent still allows it. */
  private openInline(): void
  {
    const model = this.inlineModel();
    if (model && !this.denied())
      void untracked(this.open.bind(this, model));
  }
  /** Report the chosen recipient, request reference and current result together. */
  private reportOutcome(): void
  {
    const grantee = this.target();
    if (!grantee)
      return;
    const outcome = { modelId: this.model(), commandId: this.reference(),
      operation: grantee.action, grantee, phase: this.phase() };
    this.outcome(outcome);
  }
  /** Combine existing grants with local choices once per recipient and kind. */
  chips(): Grantee[]
  {
    const rows = new Map<string, Grantee>();
    for (const grant of this.list()?.grants ?? [])
    {
      if (!isGranted(grant))
        continue;
      const row: Grantee = { ...grant, action: GrantAction.revoke };
      rows.set(grant.granteeKind + grant.granteeId, row);
    }
    for (const candidate of this.chosen())
    {
      rows.set(candidate.granteeKind + candidate.granteeId, candidate);
    }
    return [...rows.values()];
  }
  /** Clear access details once when the parent reports a refusal. */
  private clearDenied(): void
  {
    if (!this.denied() || this.phase() === AccessPhase.AccessLost)
      return;
    this.clearAccess();
  }
  /** Discard pending changes and saved references while leaving a visible refusal. */
  private clearAccess(): void
  {
    const opened = this.opened();
    this.close();
    this.pending.clear();
    clearStoredCommands();
    this.phaseValue.set(AccessPhase.AccessLost);
    this.openedValue.set(opened);
  }
  /** Refresh one model before checking a change recovered from the previous visit. */
  async open(model: string, opener?: HTMLElement): Promise<void>
  {
    this.close();
    this.request = new AbortController();
    this.modelValue.set(model);
    this.openerValue.set(opener);
    this.openedValue.set(true);
    const recovered = this.inlineModel() || this.pending.has(model)
      ? undefined : readStoredCommand(model);
    if (recovered)
    {
      this.pending.set(model, { ...recovered, phase: AccessPhase.Uncertain });
    }
    this.phaseValue.set(this.pending.get(model)?.phase ?? AccessPhase.Loading);
    const generation = this.generation;
    const fresh = await this.refresh();
    if (recovered && fresh && generation === this.generation)
      await this.check();
  }
  /** Stop outstanding reads and clear the visible form without losing a pending change. */
  close(): void
  {
    this.request.abort();
    this.generation += 1;
    this.openedValue.set(false);
    this.listValue.set(undefined);
    this.candidatesValue.set(undefined);
    this.editValue.set(undefined);
    this.target.set(undefined);
    this.chosen.set([]);
    this.referenceValue.set('');
    this.detailValue.set('');
    this.busyValue.set(false);
    this.pickingValue.set(false);
  }
  /** List the tasks that use this model by default. */
  taskRoute(): string
  {
    return taskNames(this.model(), this.routing()) || 'No default task route';
  }
  /** Show that a grant is still being applied before reporting its saved state. */
  rowState(row: ModelAccessResponse['grants'][number]): string
  {
    if (row.projection === GrantProjection.applying)
      return '◌ Applying';
    if (isGranted(row))
      return '✓ Granted';
    return '○ No access';
  }
  /** Report an empty audience only after checking the full grant list. */
  noAudience(): boolean
  {
    const list = this.list();
    return !!list && list.grants.length === list.grantTotal && !list.grants.some(isGranted);
  }
  /** Prevent competing edits while permissions or a pending change need to be checked. */
  locked(allowEdit = false): boolean
  {
    return this.busy() || (!allowEdit && !!this.edit()) || this.pending.has(this.model())
      || !this.list()?.canManage || this.phase() === AccessPhase.Conflict;
  }
  /** Keep the selected action and recipient together even after the picker closes. */
  choose(action: Edit['action'], granteeKind: Kind, granteeId: string,
    allowEdit = false): void
  {
    if (this.locked(allowEdit))
      return;
    this.editValue.set({ action, granteeKind, granteeId });
    const rows = this.chips();
    let grantee = rows.find(matchesGrantee(granteeKind, granteeId));
    if (!grantee)
    {
      const candidate = this.candidates()?.rows.find(matchesCandidate(granteeId));
      if (candidate)
      {
        grantee = { action, granteeKind, granteeId, displayName: candidate.displayName,
          memberCount: candidate.memberCount };
        this.chosen.set([...this.chosen(), grantee]);
      }
    }
    const target = grantee ? { ...grantee, action } : undefined;
    this.target.set(target);
    if (this.inlineModel())
      this.candidatesValue.set(undefined);
    this.referenceValue.set('');
    this.phaseValue.set(AccessPhase.Ready);
  }
  /** Accept an access list only for the model currently being edited. */
  async refresh(): Promise<boolean>
  {
    if (this.busy() || this.phase() === AccessPhase.AccessLost)
      return false;
    this.busyValue.set(true);
    this.editValue.set(undefined);
    const reply = await this.call('', modelAccessResponseSchema);
    if (!reply)
      return false;
    this.busyValue.set(false);
    const list = reply.data;
    if (reply.code !== 200 || !list || list.modelId !== this.model())
    {
      if (!this.pending.has(this.model()) && this.phase() !== AccessPhase.Conflict)
      {
        this.phaseValue.set(AccessPhase.Failed);
      }
      return false;
    }
    this.listValue.set(list);
    this.detailValue.set('');
    if (!this.pending.has(this.model()))
      this.phaseValue.set(AccessPhase.Ready);
    return true;
  }
  /** Start a new recipient search without repeating the same outstanding lookup. */
  async add(kind: Kind): Promise<void>
  {
    if (this.locked() || (this.picking() && this.kind() === kind))
      return;
    this.kindValue.set(kind);
    this.candidatesValue.set(undefined);
    await this.readCandidates();
  }
  /** Request the next page only when the current choices allow another edit. */
  async loadMore(): Promise<void>
  {
    const next = this.candidates()?.next;
    if (!next || this.picking() || this.locked())
      return;
    await this.readCandidates(next);
  }
  /** Merge a fresh page by recipient ID and ignore replies from a replaced search. */
  private async readCandidates(after?: string): Promise<void>
  {
    this.pickingValue.set(true);
    this.detailValue.set('');
    const read = ++this.candidateRead;
    const cursor = after ? `&after=${encodeURIComponent(after)}` : '';
    const path = `/candidates?kind=${this.kind()}${cursor}&limit=50`;
    const reply = await this.call(path, modelAccessCandidatesResponseSchema);
    if (!reply || read !== this.candidateRead)
      return;
    this.pickingValue.set(false);
    const candidates = reply.data;
    if (reply.code !== 200 || !candidates)
    {
      this.detailValue.set('Candidates could not be loaded. Try the same action again.');
      return;
    }
    const rows = new Map<string, ModelAccessCandidatesResponse['rows'][number]>();
    if (after)
    {
      for (const row of this.candidates()?.rows ?? [])
        rows.set(row.id, row);
    }
    for (const row of candidates.rows)
      rows.set(row.id, row);
    this.candidatesValue.set({ ...candidates, rows: [...rows.values()] });
  }
  /** Assign one command reference to the edit and remember the saved sequence it uses. */
  async save(): Promise<void>
  {
    const edit = this.edit();
    const list = this.list();
    if (!edit || !list || this.busy() || this.pending.has(this.model()))
      return;
    const body = { commandId: crypto.randomUUID(), expectedSequence: list.expectedSequence, ...edit };
    this.pending.set(this.model(), { body, phase: AccessPhase.Uncertain, modelId: this.model(),
      commandId: body.commandId, operation: body.action });
    this.referenceValue.set(body.commandId);
    this.editValue.set(undefined);
    await this.send();
  }
  /** Keep the original command for status checks until a matching receipt arrives. */
  async send(): Promise<void>
  {
    const pending = this.pending.get(this.model());
    if (!pending?.body || this.busy())
      return;
    if (!this.inlineModel())
      storeCommand(pending);
    this.busyValue.set(true);
    this.phaseValue.set(AccessPhase.Applying);
    // Treat a closed drawer or lost reply as uncertain until a status read proves the result.
    pending.phase = AccessPhase.Uncertain;
    const reply = await this.call('', modelAccessWriteReplySchema, pending.body);
    if (!reply)
      return;
    this.busyValue.set(false);
    const receipt = reply.data;
    if (reply.code === 200 && receipt && 'operation' in receipt
      && this.matchesCommand(receipt, pending))
    {
      pending.phase = AccessPhase.Applying;
      await this.check();
      return;
    }
    this.showFailure(pending, reply);
  }
  /** Separate a confirmed conflict or refusal from a change with an uncertain result. */
  private showFailure(pending: Pending, reply: AccessReply<AccessWriteReply>): void
  {
    const status = reply.data?.status;
    if (reply.code === 409 || (reply.code === 200 && status === GrantRefusal.NoEffect))
    {
      this.pending.delete(this.model());
      if (!this.inlineModel())
        removeStoredCommand(this.model());
      this.phaseValue.set(reply.code === 409 ? AccessPhase.Conflict : AccessPhase.NoEffect);
      this.detailValue.set(conflictMessage(reply.data));
      if (status === GrantRefusal.NoEffect)
        this.detailValue.set('');
      return;
    }
    pending.phase = reply.code === 503 && status === GrantRefusal.Unavailable
      ? AccessPhase.Unavailable : AccessPhase.Uncertain;
    if (pending.phase === AccessPhase.Unavailable && !this.inlineModel())
    {
      removeStoredCommand(this.model());
    }
    this.phaseValue.set(pending.phase);
  }
  /** Confirm both permission updates before refreshing the visible list of grants. */
  async check(): Promise<void>
  {
    const pending = this.pending.get(this.model());
    if (!pending || this.busy())
      return;
    const generation = this.generation;
    this.busyValue.set(true);
    for (let attempt = 0; attempt < 3; attempt += 1)
    {
      const reply = await this.call(`/changes/${pending.commandId}`, modelAccessChangeSchema);
      if (!reply)
        return;
      const change = reply.data;
      if (reply.code !== 200 || !change
        || !this.matchesCommand(change, pending))
      {
        pending.phase = AccessPhase.Uncertain;
        break;
      }
      pending.phase = AccessPhase.Applying;
      this.phaseValue.set(AccessPhase.Applying);
      if (bothProjectionsCurrent(change.projection))
      {
        this.busyValue.set(false);
        const fresh = await this.refresh();
        if (generation !== this.generation)
          return;
        if (fresh && this.confirmSaved(change.sequence))
          return;
        if (!fresh)
          pending.phase = AccessPhase.Uncertain;
        break;
      }
    }
    this.busyValue.set(false);
    this.phaseValue.set(pending.phase);
  }
  /** Require the command, model and operation to agree before trusting a receipt. */
  private matchesCommand(receipt: z.infer<typeof modelAccessReceiptSchema>, pending: Pending): boolean
  {
    const operation = pending.operation === GrantAction.grant
      ? GrantOperation.Given : GrantOperation.Revoked;
    return receipt.commandId === pending.commandId && receipt.modelId === pending.modelId
      && receipt.operation === operation;
  }
  /** Remove a pending change only once the refreshed list has reached its sequence. */
  private confirmSaved(sequence: number): boolean
  {
    const list = this.list();
    if (!list || list.expectedSequence < sequence
      || list.projection.content !== GrantProjection.current)
    {
      return false;
    }
    const target = this.target();
    if (target?.action === GrantAction.revoke)
    {
      const remaining: Grantee[] = [];
      for (const row of this.chosen())
      {
        if (row.granteeId !== target.granteeId || row.granteeKind !== target.granteeKind)
        {
          remaining.push(row);
        }
      }
      this.chosen.set(remaining);
    }
    this.pending.delete(this.model());
    if (!this.inlineModel())
      removeStoredCommand(this.model());
    this.phaseValue.set(AccessPhase.Saved);
    return true;
  }
  /** Cancel stale requests and clear protected details immediately on a refusal. */
  private async call<T>(
    suffix: string, schema: z.ZodType<T>, body?: Command,
  ): Promise<AccessReply<T> | undefined>
  {
    const generation = this.generation;
    const signal = AbortSignal.any([this.request.signal, AbortSignal.timeout(10_000)]);
    const options: RequestInit = { signal, cache: 'no-store' };
    if (body)
    {
      options.method = 'POST';
      options.headers = { 'content-type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    try
    {
      const response = await fetch(`/api/org/models/${this.model()}/access${suffix}`, options);
      if (generation !== this.generation)
        return undefined;
      if (response.status === 401 || response.status === 403)
      {
        this.clearAccess();
        this.lostAccess();
        return undefined;
      }
      const parsed = schema.safeParse(await response.json());
      if (generation === this.generation)
        return { code: response.status, data: parsed.data };
    }
    catch
    {
      if (generation === this.generation)
        return { code: 0, data: undefined };
    }
    return undefined;
  }
}

/** Find the existing selection for one recipient and kind. */
function matchesGrantee(kind: Kind, id: string): (row: Grantee) => boolean
{
  /** Check the kind as different recipient lists can share an ID. */
  function matches(row: Grantee): boolean
  {
    return row.granteeKind === kind && row.granteeId === id;
  }
  return matches;
}

/** Find one eligible recipient in the current search results. */
function matchesCandidate(id: string): (row: { id: string }) => boolean
{
  /** Compare the selected ID within this recipient list. */
  function matches(row: { id: string }): boolean
  {
    return row.id === id;
  }
  return matches;
}
