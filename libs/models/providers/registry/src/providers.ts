/** @file Authorise provider changes and recover the original receipt after a lost reply. */

import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { authorityFence } from '@opencrane/authz-checks/authority';
import type { Binding } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sha256Hex } from '@opencrane/events-digest';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { hasNoNul } from '@opencrane/events-fields';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { providerModelsSchema } from '@opencrane/events-models-providers';
import {
  ProviderCheckOutcome, ProviderEventType, ProviderService, providerServiceSchema,
} from '@opencrane/events-models-providers/choices';
import { models } from '@opencrane/models-pricing';
import { activeMember, MemberAccessRefused } from '@opencrane/people-access/member-authority';
import {
  RequiredMemberPermission, unavailableMemberCheck,
} from '@opencrane/people-access/member-permissions';
import { applyProvider } from '@opencrane/projections-models-providers/state';
import type { ProviderState } from '@opencrane/projections-models-providers/models/provider-state';
import type { ProviderChoiceRefusal } from '@opencrane/protocol-models-providers/refusals.types';
import {
  ProviderAction, ProviderStatus, providerTestStatus,
} from '@opencrane/protocol-models-providers/settings';
import { providerReference, providerReferenceSchema } from '@opencrane/secrets-files/reference';

const savedChangeTimeoutMs = 10_000;
const manageProvider = 'manage';
const integer = z.int();
const revision = integer.positive();
const expectedRevision = integer.nonnegative();
const providerReceiptData = z.object({ providerId: recordIdSchema, revision });
const providerIdentity = z.object({ providerId: recordIdSchema });
const maximumNameLength = 200;
const text = z.string();
const trimmed = text.trim();
const requiredName = trimmed.min(1);
const boundedName = requiredName.max(maximumNameLength);
const providerName = boundedName.refine(hasNoNul);
const common = { commandId: recordIdSchema, providerId: recordIdSchema, expectedRevision };
const createProvider = z.strictObject({
  ...common, action: z.literal(ProviderAction.Create), provider: providerServiceSchema,
  name: providerName,
});
const saveKey = z.strictObject({
  ...common, action: z.literal(ProviderAction.Key), secretRef: providerReferenceSchema,
});
const selectModels = z.strictObject({
  ...common, action: z.literal(ProviderAction.Models), models: providerModelsSchema.shape.models,
});

/** Check the requested revision before an administrator changes a provider connection. */
export const providerCommandSchema = z.discriminatedUnion('action', [
  createProvider, saveKey, selectModels,
]);

const providerEvents = {
  [ProviderAction.Create]: ProviderEventType.Created,
  [ProviderAction.Key]: ProviderEventType.KeySaved,
  [ProviderAction.Models]: ProviderEventType.ModelsSelected,
};

/** Deny a change when the member or connection is no longer eligible. */
export class ProviderRefused extends Error
{}
/** Give the caller a reason it can show for a refused model selection. */
export class ProviderChoiceRefused extends ProviderRefused
{
  /** Explain which condition prevents the selection. */
  readonly reason: ProviderChoiceRefusal;
  /** Keep the specific reason a provider choice could not be accepted. */
  constructor(reason: ProviderChoiceRefusal)
  {
    super(reason);
    this.reason = reason;
  }
}
/** Refuse a paid check when its price is unavailable. */
export class ProviderUnpriced extends ProviderRefused
{}
/** Require a new review when a revision or earlier command no longer matches. */
export class ProviderConflict extends Error
{}

/** Establish the current member checks needed for a provider write. */
export async function providerAuthority(store: EventStore, binding: Binding, memberId: string)
{
  const fresh = await authorityFence(store, performance.now(), [`member-${memberId}`]);
  const authority = { requiredRole: RequiredMemberPermission.Admin, fresh };
  try {
    await activeMember(store, binding, memberId, authority);
  } catch (error) {
    if (error instanceof MemberAccessRefused) {
      throw new ProviderRefused(error.message);
    }
    throw error;
  }
  await fresh();
  return fresh;
}
/** Return the saved provider change with its original position. */
export function providerReceipt(row: StoredEvent)
{
  const data = providerReceiptData.parse(row.event.data);
  return { status: AppendStatus.Appended, ...data, operation: row.event.type,
    sequence: row.sequence, changeId: row.event.id };
}
/** Derive a reference that keeps the provider key out of events. */
export function providerSecretRef(silo: string, providerId: string, commandId: string)
{
  const identity = JSON.stringify([silo, providerId, commandId]);
  const digest = sha256Hex(identity);
  return providerReference(digest);
}
/** Load one connection's saved events and its resulting state. */
export async function providerHistory(store: EventStore, silo: string,
  providerId: string, deadline = Infinity)
{
  const rows = await history(store, `provider-${providerId}`, silo, deadline);
  let state: ProviderState | undefined;
  for (const row of rows) {
    state = applyProvider(state, row.event, row.sequence);
  }
  return { rows, state };
}
/** Check access to the provider before acting on the connection. */
export async function providerPermission(binding: Binding, memberId: string,
  rows: StoredEvent[])
{
  const created = rows[0];
  if (!created) {
    throw new ProviderRefused();
  }
  const data = providerIdentity.parse(created.event.data);
  const auth = memberAuthorisation(binding);
  if (!await auth.applied(created.event.id)) {
    throw new ProviderRefused('Provider is applying');
  }
  const permission = await auth.provider(memberId, data.providerId, manageProvider);
  if (permission.status === unavailableMemberCheck) {
    throw new Error('IAM unavailable');
  }
  if (!permission.allowed) {
    throw new ProviderRefused();
  }
}
/** Include only the fields required by the requested provider change. */
function commandPayload(input: z.infer<typeof providerCommandSchema>, memberId: string)
{
  const base = { providerId: input.providerId, revision: input.expectedRevision + 1,
    changedBy: memberId };
  if (input.action === ProviderAction.Create) {
    return { providerId: input.providerId, provider: input.provider, name: input.name,
      revision: base.revision, changedBy: memberId };
  }
  if (input.action === ProviderAction.Key) {
    return { ...base, secretRef: input.secretRef };
  }
  return { ...base, models: input.models };
}
/** Check the selected model and key against the saved connection. */
function checkConfiguration(input: z.infer<typeof providerCommandSchema>,
  state: ProviderState | undefined, silo: string)
{
  if ((state?.revision ?? 0) !== input.expectedRevision) {
    throw new ProviderConflict();
  }
  if (input.action === ProviderAction.Create) {
    if (state) {
      throw new ProviderConflict();
    }
    return;
  }
  if (!state) {
    throw new ProviderConflict();
  }
  if (state.retired) {
    throw new ProviderRefused();
  }
  if (input.action === ProviderAction.Key) {
    const expected = providerSecretRef(silo, input.providerId, input.commandId);
    if (input.secretRef !== expected) {
      throw new ProviderRefused();
    }
    return;
  }
  if (!state.secretRef || state.provider !== ProviderService.OpenAI) {
    throw new ProviderRefused();
  }
  const unique = new Set(input.models);
  if (unique.size !== input.models.length) {
    throw new ProviderRefused();
  }
  for (const modelId of input.models) {
    /** Match an available model that has not been retired. */
    function matches(model: (typeof models)[number])
    {
      return model.id === modelId && !model.retired;
    }
    if (!models.some(matches)) {
      throw new ProviderRefused();
    }
  }
}
/** Save a provider change and verify the result before returning its receipt. */
export async function appendProvider(store: EventStore, silo: string, providerId: string,
  memberId: string, commandId: string, type: string, payload: EventPayload,
  expectedSequence: number, fresh: () => Promise<void>)
{
  const subject = `provider-${providerId}`;
  const event: EventEnvelope = serverEvent({ commandId, subject, silo, type, data: payload,
    principal: { kind: PrincipalKind.Human, id: memberId } });
  await fresh();
  const result = await store.append({ expectedSequence, event });
  if (result.status === AppendStatus.Appended) {
    // Check the saved event because another operation can use the same command id.
    const deadline = performance.now() + savedChangeTimeoutMs;
    const saved = await readEventAt(store, subject, result.sequence, deadline);
    if (!saved) {
      throw new Error('Saved provider change unavailable');
    }
    reconcileProvider(saved, event);
    return providerReceipt(saved);
  }
  if (result.status === AppendStatus.Conflict) {
    throw new ProviderConflict();
  }
  throw new Error('Provider append unavailable');
}
/** Match the stored fields when a free verification omitted optional reservation details. */
function savedFields(payload: EventPayload)
{
  const fields = { ...payload };
  for (const name of Object.keys(fields))
  {
    if (fields[name] === undefined)
      delete fields[name];
  }
  return fields;
}

/** Compare the submitted values independently of the order in which storage returned the fields. */
export function sameProviderPayload(saved: EventPayload, submitted: EventPayload)
{
  const original = savedFields(saved);
  const requested = savedFields(submitted);
  return isDeepStrictEqual(original, requested);
}

/** Refuse a command ID already used for a different change. */
export function reconcileProvider(saved: StoredEvent, attempted: EventEnvelope)
{
  // Apply the same event schema that the store checked when it accepted the change.
  const parsed = parseEventByType(attempted);
  if (!parsed.success) {
    throw new ProviderConflict();
  }
  const expected = parsed.event;
  const event = saved.event;
  if (event.silo !== expected.silo || event.subject !== expected.subject ||
    event.commandId !== expected.commandId || event.type !== expected.type ||
    event.principal?.kind !== expected.principal?.kind ||
    event.principal?.id !== expected.principal?.id ||
    !sameProviderPayload(event.data, expected.data)) {
    throw new ProviderConflict();
  }
}
/** Commands append once. Secret custody and live verification belong to their adapters. */
export async function providerCommand(store: EventStore, binding: Binding,
  memberId: string, raw: z.core.util.JSONType, authority?: Awaited<ReturnType<typeof authorityFence>>)
{
  const input = providerCommandSchema.parse(raw);
  const fresh = authority ?? await providerAuthority(store, binding, memberId);
  fresh.include(`provider-${input.providerId}`);
  const { rows, state } = await providerHistory(store, binding.silo,
    input.providerId, fresh.deadline);
  /** Find a saved request before deciding whether another append is needed. */
  function matchesCommand(row: StoredEvent)
  {
    return row.event.commandId === input.commandId;
  }
  const previous = rows.find(matchesCommand);
  if (input.action !== ProviderAction.Create) {
    await providerPermission(binding, memberId, rows);
  }
  const payload = commandPayload(input, memberId);
  const type = providerEvents[input.action];
  if (previous) {
    if (previous.event.type !== type ||
      !sameProviderPayload(previous.event.data, payload)) {
      throw new ProviderConflict();
    }
    await fresh();
    return providerReceipt(previous);
  }
  checkConfiguration(input, state, binding.silo);
  return appendProvider(store, binding.silo, input.providerId, memberId, input.commandId,
    type, payload, rows.at(-1)?.sequence ?? 0, fresh);
}

/** Report readiness from the saved connection checks. */
export function providerStatus(state: ProviderState): string
{
  if (state.retired) {
    return ProviderStatus.Retired;
  }
  if (state.reachable?.outcome === ProviderCheckOutcome.Pass) {
    const outcome = state.modelAnswer?.outcome;
    if (outcome === ProviderCheckOutcome.Pass) {
      return ProviderStatus.Ready;
    }
    if (outcome && outcome !== ProviderCheckOutcome.Skipped) {
      return providerTestStatus(outcome);
    }
    return ProviderStatus.Connected;
  }
  if (state.saved) {
    return ProviderStatus.Saved;
  }
  return ProviderStatus.NeedsKey;
}
