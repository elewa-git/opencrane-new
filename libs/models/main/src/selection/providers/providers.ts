import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256Hex } from '@opencrane/events/digest';
import { activeMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { parseEventByType } from '@opencrane/events/parse';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import type { ProviderChoiceRefusal } from '@opencrane/protocol-models-providers/refusals.types';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyProvider, type ProviderState } from '@opencrane/projections/providers';
import { history } from '@opencrane/event-store/event-history';
import { models } from '@opencrane/models-pricing';

const id = recordIdSchema;
const modelId = providerModelIdSchema;
const providerReceiptData = z.object({ providerId: id, revision: z.int().positive() });
const providerIdentity = z.object({ providerId: id });
/** Keep null characters out of provider configuration values. */
function noNul(value: string) {
  return !value.includes('\0');
}
const common = { commandId: id, providerId: id, expectedRevision: z.int().nonnegative() };
export const providerCommandSchema = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('create'),
    provider: z.enum(['openai', 'anthropic']),
    name: z.string().trim().min(1).max(200).refine(noNul) }).strict(),
  z.object({ ...common, action: z.literal('key'),
    secretRef: z.string().regex(/^secret:provider-[a-f0-9]{64}$/u) }).strict(),
  z.object({ ...common, action: z.literal('models'), models: z.array(modelId).max(11) }).strict(),
]);
export class ProviderRefused extends Error {}
export class ProviderChoiceRefused extends ProviderRefused {
  readonly reason: ProviderChoiceRefusal;
  /** Keep the specific reason a provider choice could not be accepted. */
  constructor(reason: ProviderChoiceRefusal) {
    super(reason);
    this.reason = reason;
  }
}
export class ProviderUnpriced extends ProviderRefused {}
export class ProviderConflict extends Error {}

/** Establish the current member checks needed for a provider write. */
export async function providerAuthority(store: EventStore, binding: Binding, memberId: string) {
  const fresh = await authorityFence(store, performance.now(), [`member-${memberId}`]);
  const authority = { requiredRole: 'admin' as const, fresh };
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
export function providerReceipt(row: StoredEvent) {
  const data = providerReceiptData.parse(row.event.data);
  return { status: 'appended' as const, ...data, operation: row.event.type,
    sequence: row.sequence, changeId: row.event.id };
}
/** Derive a reference that keeps the provider key out of events. */
export function providerSecretRef(silo: string, providerId: string, commandId: string) {
  const identity = JSON.stringify([silo, providerId, commandId]);
  const digest = sha256Hex(identity);
  return `secret:provider-${digest}`;
}
/** Load one connection's saved events and its resulting state. */
export async function providerHistory(store: EventStore, silo: string,
  providerId: string, deadline = Infinity) {
  const rows = await history(store, `provider-${providerId}`, silo, deadline);
  let state: ProviderState | undefined;
  for (const row of rows) {
    state = applyProvider(state, row.event, row.sequence);
  }
  return { rows, state };
}
/** Check access to the provider before acting on the connection. */
export async function providerPermission(binding: Binding, memberId: string,
  rows: StoredEvent[]) {
  const created = rows[0];
  if (!created) {
    throw new ProviderRefused();
  }
  const data = providerIdentity.parse(created.event.data);
  const auth = memberAuthorisation(binding);
  if (!await auth.applied(created.event.id)) {
    throw new ProviderRefused('Provider is applying');
  }
  const permission = await auth.provider(memberId, data.providerId, 'manage');
  if (permission.status === 'unavailable') {
    throw new Error('IAM unavailable');
  }
  if (!permission.allowed) {
    throw new ProviderRefused();
  }
}
/** Include only the fields required by the requested provider change. */
function commandPayload(input: z.infer<typeof providerCommandSchema>, memberId: string) {
  const base = { providerId: input.providerId, revision: input.expectedRevision + 1,
    changedBy: memberId };
  if (input.action === 'create') {
    return { providerId: input.providerId, provider: input.provider, name: input.name,
      revision: base.revision, changedBy: memberId };
  }
  if (input.action === 'key') {
    return { ...base, secretRef: input.secretRef };
  }
  return { ...base, models: input.models };
}
/** Check the selected model and key against the saved connection. */
function checkConfiguration(input: z.infer<typeof providerCommandSchema>,
  state: ProviderState | undefined, silo: string) {
  if ((state?.revision ?? 0) !== input.expectedRevision) {
    throw new ProviderConflict();
  }
  if (input.action === 'create') {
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
  if (input.action === 'key') {
    const expected = providerSecretRef(silo, input.providerId, input.commandId);
    if (input.secretRef !== expected) {
      throw new ProviderRefused();
    }
    return;
  }
  if (!state.secretRef || state.provider !== 'openai') {
    throw new ProviderRefused();
  }
  const unique = new Set(input.models);
  if (unique.size !== input.models.length) {
    throw new ProviderRefused();
  }
  for (const modelId of input.models) {
    /** Match an available model that has not been retired. */
    function matches(model: (typeof models)[number]) {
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
  expectedSequence: number, fresh: () => Promise<void>) {
  const subject = `provider-${providerId}`;
  const event: EventEnvelope = serverEvent({ commandId, subject, silo, type, data: payload,
    principal: { kind: 'human' as const, id: memberId } });
  await fresh();
  const result = await store.append({ expectedSequence, event });
  if (result.status === 'appended') {
    // Check the saved event because another operation can use the same command id.
    const deadline = performance.now() + 10_000;
    const saved = await readEventAt(store, subject, result.sequence, deadline);
    if (!saved) {
      throw new Error('Saved provider change unavailable');
    }
    reconcileProvider(saved, event);
    return providerReceipt(saved);
  }
  if (result.status === 'conflict') {
    throw new ProviderConflict();
  }
  throw new Error('Provider append unavailable');
}
/** Refuse a command ID already used for a different change. */
export function reconcileProvider(saved: StoredEvent, attempted: EventEnvelope) {
  // Compare both payloads in schema order, as the event store does when saving them.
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
    JSON.stringify(event.data) !== JSON.stringify(expected.data)) {
    throw new ProviderConflict();
  }
}
/** Commands append once. Secret custody and live verification belong to their adapters. */
export async function providerCommand(store: EventStore, binding: Binding,
  memberId: string, raw: unknown, authority?: Awaited<ReturnType<typeof authorityFence>>) {
  const input = providerCommandSchema.parse(raw);
  const fresh = authority ?? await providerAuthority(store, binding, memberId);
  fresh.include(`provider-${input.providerId}`);
  const { rows, state } = await providerHistory(store, binding.silo,
    input.providerId, fresh.deadline);
  /** Find a saved request before deciding whether another append is needed. */
  function matchesCommand(row: StoredEvent) {
    return row.event.commandId === input.commandId;
  }
  const previous = rows.find(matchesCommand);
  if (input.action !== 'create') {
    await providerPermission(binding, memberId, rows);
  }
  const payload = commandPayload(input, memberId);
  const types = { create: 'provider.created', key: 'provider.key_saved',
    models: 'provider.models_selected' };
  const type = types[input.action];
  if (previous) {
    if (previous.event.type !== type ||
      JSON.stringify(previous.event.data) !== JSON.stringify(payload)) {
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
export function providerStatus(state: ProviderState): string {
  if (state.retired) {
    return 'retired';
  }
  if (state.reachable?.outcome === 'pass') {
    const outcome = state.modelAnswer?.outcome;
    if (outcome === 'pass') {
      return 'ready';
    }
    if (outcome && outcome !== 'skipped') {
      return `model_test_${outcome}`;
    }
    return 'connected_not_tested';
  }
  if (state.saved) {
    return 'saved_unverified';
  }
  return 'needs_key';
}
