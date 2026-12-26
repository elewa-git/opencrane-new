/** @file Review who may use a tool and explain a particular member or assistant’s access. */

import { computed, signal, type Signal } from '@angular/core';
import type { z } from 'zod';
import {
  toolAudienceSchema,
  toolAudienceReferenceSchema,
  toolAudienceChangeSchema,
  toolAudienceStatusSchema,
} from '@opencrane/protocol-tools-access';
import type { ToolAudience, ToolAudienceReference } from '@opencrane/protocol-tools-access/types';
import {
  type modelAccessCommandSchema,
  modelAccessCandidatesResponseSchema,
} from '@opencrane/protocol-models-access';
import type { ModelAccessCandidatesResponse } from '@opencrane/protocol-models-access/types';
import { memberAccessSchema } from '@opencrane/protocol-people-inventory';
import { ToolSection } from '@opencrane/protocol-people-inventory/review';
import { bothProjectionsCurrent } from '../../projections';
import { integrationServerUrl } from '../register-address';
import { PresentationState } from '../../../src/app/core/presentation.types';
import {
  GranteeKind, GrantAction, GrantOperation, GrantRefusal, GrantState, type AccessReply,
} from '../../access/grant.types';
import { GrantResource } from '../../access/resource.types';
import { ProjectionState } from '../../projections.types';
import type {
  AudienceRecipient, Edit, ExplanationAssistant, ToolAudienceEvents,
} from './tool-audience.types';

const candidatesPerPage = 50;
const requestTimeoutMs = 10_000;
const applyingMessage = 'Applying';
const selectExplanation = 'Choose a person and assistant to explain access.';
const accessConflict = 'Access changed. Refresh before choosing again.';
const unchangedAudience = 'Nothing changed. Refresh the audience.';
const chooseAssistant = 'Choose an assistant to explain access.';
const noAssistants = 'No assistants are available for this person.';
const savedAudience = 'Saved audience';
const emptyAudience = 'No audience yet';

// A missing tool policy or usage limit does not invalidate a checked assistant relationship.
const unrelatedSections = new Set<string>(Object.values(ToolSection));

/** Keep grants and removals tied to the selected server and tool. */
export class ToolAudienceStore
{
  private readonly listValue = signal<ToolAudience | undefined>(undefined);
  private readonly candidatesValue = signal<ModelAccessCandidatesResponse | undefined>(undefined);
  private readonly editValue = signal<Edit | undefined>(undefined);
  private readonly pendingValue = signal<ToolAudienceReference | undefined>(undefined);
  private readonly kindValue = signal<AudienceRecipient>(GranteeKind.member);
  private readonly busyValue = signal(false);
  private readonly pickingValue = signal(false);
  private readonly stateValue = signal<PresentationState>(PresentationState.Checking);
  private readonly messageValue = signal('Loading access…');
  private readonly explanationPersonValue = signal('');
  private readonly explanationAssistantValue = signal('');
  private readonly explanationAssistantsValue = signal<ExplanationAssistant[]>([]);
  private readonly explanationMessageValue = signal(selectExplanation);

  /** Show the saved grants for the selected tool. */
  readonly list = this.listValue.asReadonly();
  /** Offer eligible members and assistants when editing access. */
  readonly candidates = this.candidatesValue.asReadonly();
  /** Keep the action and recipient together until the member confirms the change. */
  readonly edit = this.editValue.asReadonly();
  /** Check the original access change while its outcome is uncertain. */
  readonly pending = this.pendingValue.asReadonly();
  /** Choose whether this grant applies to a member or an assistant. */
  readonly kind = this.kindValue.asReadonly();
  /** Prevent a second save until this request returns. */
  readonly busy = this.busyValue.asReadonly();
  /** Show the recipient picker only during an edit. */
  readonly picking = this.pickingValue.asReadonly();
  /** Choose the correct display while reading or confirming access. */
  readonly state = this.stateValue.asReadonly();
  /** Explain the latest result or which check is still needed. */
  readonly message = this.messageValue.asReadonly();
  /** Identify the member whose effective permissions should be checked. */
  readonly explanationPerson = this.explanationPersonValue.asReadonly();
  /** Check the selected assistant in the context of that member. */
  readonly explanationAssistant = this.explanationAssistantValue.asReadonly();
  /** List the assistants available for this access explanation. */
  readonly explanationAssistants = this.explanationAssistantsValue.asReadonly();
  /** Explain why the selected member and assistant can or cannot use the tool. */
  readonly explanationMessage = this.explanationMessageValue.asReadonly();
  /** Keep the audience unchanged while its saved state is uncertain. */
  readonly locked = computed(this.isLocked.bind(this));
  private readonly request = new AbortController();
  private candidateRead = 0;
  private explanationRead = 0;
  private readonly serverId: Signal<string>;
  private readonly toolName: Signal<string>;
  private readonly disabled: Signal<boolean>;
  private readonly events: ToolAudienceEvents;

  /** Check the same inputs that the policy page uses to enable or disable editing. */
  constructor(serverId: Signal<string>, toolName: Signal<string>, disabled: Signal<boolean>,
    events: ToolAudienceEvents)
  {
    this.serverId = serverId;
    this.toolName = toolName;
    this.disabled = disabled;
    this.events = events;
  }

  /** Restore an unresolved permission change before offering another edit. */
  start(): void
  {
    try {
      const raw = sessionStorage.getItem(this.storageKey());
      if (raw)
        this.pendingValue.set(toolAudienceReferenceSchema.parse(JSON.parse(raw)));
    } catch {
      // Keep unreadable recovery read-only until the page can be checked by an admin.
      this.stateValue.set(PresentationState.Unknown);
      this.messageValue.set('The saved reference could not be read. Access cannot be changed here.');
      return;
    }
    if (this.pending()) {
      void this.check();
    } else {
      void this.refresh();
    }
  }

  /** Cancel access checks when the audience editor closes. */
  close(): void
  {
    this.request.abort();
  }

  /** Keep a second permission change from interrupting a review or save. */
  private isLocked(): boolean
  {
    return this.busy() || this.disabled() || !!this.pending() || !!this.edit()
      || !this.list()?.canManage
      || this.state() !== PresentationState.Ready && this.state() !== PresentationState.Confirmed;
  }

  /** Read the saved audience only when no change is awaiting confirmation. */
  async refresh(): Promise<void>
  {
    if (this.busy() || this.pending())
      return;
    this.busyValue.set(true);
    await this.readAccess();
    this.busyValue.set(false);
  }

  /** Check the server’s grant list before presenting a new choice. */
  private async readAccess(sequence = 0): Promise<boolean>
  {
    const reply = await this.call('', toolAudienceSchema);
    if (!reply)
      return false;
    if (reply.code !== 200 || reply.data === undefined || reply.data.serverId !== this.serverId()) {
      this.show(PresentationState.Failed, 'Access could not be checked. This is not a denial.');
      return false;
    }
    const list = reply.data;
    this.clearExplanation();
    this.listValue.set(list);
    if (!list.complete || list.expectedSequence < sequence
      || !bothProjectionsCurrent(list.projection)) {
      this.show(PresentationState.Applying, 'Access is still updating or the list is incomplete.');
      return false;
    }
    this.show(PresentationState.Ready, list.grants.length ? savedAudience : emptyAudience);
    return true;
  }

  /** Find the next page of people or assistants available for a grant. */
  async add(kind: AudienceRecipient, after?: string): Promise<void>
  {
    if (this.locked())
      return;
    if (!after)
      this.candidatesValue.set(undefined);
    this.kindValue.set(kind);
    this.pickingValue.set(true);
    const read = ++this.candidateRead;
    let page = `/candidates?kind=${kind}&limit=${candidatesPerPage}`;
    if (after)
      page += `&after=${encodeURIComponent(after)}`;
    const reply = await this.call(page, modelAccessCandidatesResponseSchema);
    if (!reply || read !== this.candidateRead)
      return;
    this.pickingValue.set(false);
    if (reply.code !== 200 || reply.data === undefined
      || reply.data.projection.content !== ProjectionState.current) {
      this.candidatesValue.set(undefined);
      this.messageValue.set('Candidates could not be checked. Choose Person or Assistant to check again.');
      return;
    }
    const rows = new Map<string, ModelAccessCandidatesResponse['rows'][number]>();
    if (after) {
      for (const row of this.candidates()?.rows ?? []) {
        rows.set(row.id, row);
      }
    }
    for (const row of reply.data.rows) {
      rows.set(row.id, row);
    }
    this.candidatesValue.set({ ...reply.data, rows: [...rows.values()] });
  }

  /** Match both the kind and ID before treating a permission as a duplicate. */
  alreadyGranted(id: string): boolean
  {
    for (const row of this.list()?.grants ?? []) {
      if (row.granteeKind === this.kind() && row.granteeId === id && row.state === GrantState.granted) {
        return true;
      }
    }
    return false;
  }

  /** Stage one grant or removal for review without changing permissions yet. */
  choose(granteeKind: AudienceRecipient, granteeId: string,
    displayName: string, action: Edit['action']): void
  {
    if (this.locked() || action === GrantAction.grant && this.alreadyGranted(granteeId))
      return;
    this.editValue.set({ granteeKind, granteeId, displayName, action });
    this.candidateRead += 1;
    this.candidatesValue.set(undefined);
    this.pickingValue.set(false);
    this.events.focus();
  }

  /** Discard the choice and return focus to the audience. */
  cancel(): void
  {
    this.editValue.set(undefined);
    this.events.focus();
  }

  /** Record the reviewed permission against the displayed audience revision. */
  async save(): Promise<void>
  {
    const edit = this.edit();
    const list = this.list();
    if (!edit || !list || this.busy() || this.pending() || this.disabled())
      return;
    const command = { commandId: crypto.randomUUID(), expectedSequence: list.expectedSequence,
      action: edit.action, granteeKind: edit.granteeKind, granteeId: edit.granteeId };
    this.pendingValue.set({ commandId: command.commandId, action: command.action });
    this.store();
    this.events.pendingChange(true);
    this.editValue.set(undefined);
    this.busyValue.set(true);
    this.show(PresentationState.Applying, applyingMessage);
    this.events.focus();
    const reply = await this.call('/changes', toolAudienceStatusSchema, command);
    if (!reply)
      return;
    this.busyValue.set(false);
    if (reply.code === 409 || reply.code === 200 && reply.data?.status === GrantRefusal.NoEffect) {
      this.pendingValue.set(undefined);
      this.store();
      const message = reply.code === 409 ? accessConflict : unchangedAudience;
      this.show(PresentationState.NeedsInput, message);
      return;
    }
    // Read the original receipt even when HTTP accepted the change or lost its reply.
    await this.check();
  }

  /** Follow the original permission change before clearing its reference. */
  async check(): Promise<void>
  {
    const pending = this.pending();
    if (!pending || this.busy())
      return;
    this.busyValue.set(true);
    const path = `/changes/${encodeURIComponent(pending.commandId)}`;
    const reply = await this.call(path, toolAudienceChangeSchema);
    if (!reply)
      return;
    const operation = pending.action === GrantAction.grant ? GrantOperation.Given : GrantOperation.Revoked;
    this.show(PresentationState.Unknown, 'Outcome unknown. Check the original reference.');
    if (reply.code === 200 && reply.data !== undefined && reply.data.serverId === this.serverId()
      && reply.data.commandId === pending.commandId && reply.data.operation === operation) {
      this.show(PresentationState.Applying, applyingMessage);
      if (bothProjectionsCurrent(reply.data.projection)
        && await this.readAccess(reply.data.sequence)) {
        this.pendingValue.set(undefined);
        this.store();
        this.show(PresentationState.Confirmed, 'Saved. Nobody can use these tools before publication.');
      }
    }
    this.busyValue.set(false);
    this.events.focus();
  }

  /** Offer people with a current grant for an access explanation. */
  explanationPeople(): ToolAudience['grants']
  {
    const people: ToolAudience['grants'] = [];
    for (const row of this.list()?.grants ?? []) {
      if (row.state === GrantState.granted && row.granteeKind === GranteeKind.member) {
        people.push(row);
      }
    }
    return people;
  }

  /** Check that the requested person is still in the list. */
  private offersExplanationPerson(personId: string): boolean
  {
    for (const person of this.explanationPeople()) {
      if (person.granteeId === personId) {
        return true;
      }
    }
    return false;
  }

  /** Check the selected person’s assistants before offering an explanation. */
  async selectExplanationPerson(personId: string): Promise<void>
  {
    if (this.locked()) {
      return;
    }
    this.clearExplanation();
    if (!this.offersExplanationPerson(personId)) {
      return;
    }
    this.explanationPersonValue.set(personId);
    this.explanationMessageValue.set('Checking this person’s assistants…');
    const read = ++this.explanationRead;
    this.busyValue.set(true);
    const path = `/api/members/${encodeURIComponent(personId)}/access`;
    const reply = await this.fetchReply(path, memberAccessSchema);
    this.busyValue.set(false);
    if (!reply || read !== this.explanationRead) {
      return;
    }
    this.explanationMessageValue.set('This person’s assistants could not be checked. Choose again.');
    if (reply.code !== 200 || reply.data === undefined) {
      return;
    }
    // Accept dated assistant context only when its membership and grant reads succeeded.
    for (const section of reply.data.unavailableSections) {
      if (!unrelatedSections.has(section)) {
        return;
      }
    }
    const assistants: ExplanationAssistant[] = [];
    for (const row of reply.data.rows) {
      if (row.resourceType !== GrantResource.ToolServer || row.resourceId !== this.serverId()) {
        continue;
      }
      for (const assistant of row.eligibility.assistants) {
        const displayName = this.assistantName(assistant.assistantId);
        assistants.push({ id: assistant.assistantId, displayName });
      }
    }
    this.explanationAssistantsValue.set(assistants);
    const explanation = assistants.length ? chooseAssistant : noAssistants;
    this.explanationMessageValue.set(explanation);
  }

  /** Keep only an assistant returned for the chosen person. */
  selectExplanationAssistant(assistantId: string): void
  {
    if (this.locked()) {
      return;
    }
    this.explanationAssistantValue.set('');
    for (const assistant of this.explanationAssistants()) {
      if (assistant.id === assistantId) {
        this.explanationAssistantValue.set(assistantId);
        return;
      }
    }
  }

  /** Use the current grant list to name the selected assistant. */
  private assistantName(assistantId: string): string
  {
    for (const row of this.list()?.grants ?? []) {
      if (row.granteeKind === GranteeKind.assistant && row.granteeId === assistantId) {
        return row.displayName;
      }
    }
    return assistantId;
  }

  /** Discard both selections and invalidate older relationship checks. */
  private clearExplanation(): void
  {
    this.explanationRead += 1;
    this.explanationPersonValue.set('');
    this.explanationAssistantValue.set('');
    this.explanationAssistantsValue.set([]);
    this.explanationMessageValue.set(selectExplanation);
  }

  /** Link to the requested tool only after checking both selections. */
  explanation(): string | undefined
  {
    const person = this.explanationPerson();
    const assistant = this.explanationAssistant();
    if (this.locked() || !person || !assistant || !this.toolName()) {
      return undefined;
    }
    const query = new URLSearchParams({ requester: person, assistant, tool: this.toolName() });
    return `/org/integrations/${encodeURIComponent(this.serverId())}/access/explanation?${query}`;
  }

  /** Keep the status message and its presentation in step. */
  private show(state: PresentationState, message: string): void
  {
    this.stateValue.set(state);
    this.messageValue.set(message);
  }

  /** Keep unresolved permission changes separate for each server. */
  private storageKey(): string
  {
    return `tool-audience:${this.serverId()}`;
  }

  /** Retain the pending change in this tab until the result is known. */
  private store(): void
  {
    try {
      const pending = this.pending();
      if (pending) {
        sessionStorage.setItem(this.storageKey(), JSON.stringify(pending));
      } else {
        sessionStorage.removeItem(this.storageKey());
      }
    } catch {
      // Keep the original reference in memory if browser storage is blocked.
    }
  }

  /** Send the access request to the selected integration. */
  private async call<Reply, Input>(
    suffix: string,
    schema: z.ZodType<Reply, Input>,
    command?: z.input<typeof modelAccessCommandSchema>,
  ): Promise<AccessReply<Reply> | undefined>
  {
    const path = `${integrationServerUrl(this.serverId())}/access${suffix}`;
    return this.fetchReply(path, schema, command);
  }

  /** Apply one deadline to the read and clear private details on refusal. */
  private async fetchReply<Reply, Input>(
    path: string,
    schema: z.ZodType<Reply, Input>,
    command?: z.input<typeof modelAccessCommandSchema>,
  ): Promise<AccessReply<Reply> | undefined>
  {
    const deadline = AbortSignal.timeout(requestTimeoutMs);
    const signal = AbortSignal.any([this.request.signal, deadline]);
    const options: RequestInit = { signal, cache: 'no-store' };
    if (command) {
      options.method = 'POST';
      options.headers = { 'content-type': 'application/json' };
      options.body = JSON.stringify(command);
    }
    try {
      const response = await fetch(path, options);
      if (response.status === 401 || response.status === 403) {
        this.request.abort();
        this.clearExplanation();
        this.listValue.set(undefined);
        this.candidatesValue.set(undefined);
        this.editValue.set(undefined);
        this.pendingValue.set(undefined);
        this.store();
        this.show(PresentationState.AccessChanged, 'Access changed. Details cleared.');
        this.events.accessEnded(response);
      }
      if (this.request.signal.aborted)
        return undefined;
      const result = schema.safeParse(await response.json());
      if (!this.request.signal.aborted)
        return { code: response.status, data: result.data };
    } catch {
      if (!this.request.signal.aborted)
        return { code: 0, data: undefined };
    }
    return undefined;
  }
}
