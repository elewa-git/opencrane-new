import { serverEvent } from '@opencrane/event-store/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { type Binding, authorityFence } from '@opencrane/authz';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { mcpInstanceStartSchema, mcpInstanceStopSchema } from '@opencrane/events/mcp-instance';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { applyMcpInstance, type McpInstanceState } from '@opencrane/projections';
import { history } from '@opencrane/event-store/event-history';
import { activeMember, readActiveMember } from '@opencrane/people';
import { currentMembership, ownershipSubject } from '@opencrane/people';

const id = recordIdSchema;
const referenceSchema = z.strictObject({ instanceId: z.string().regex(/^[a-f0-9]{64}$/u),
  profileId: id, serverId: id });
const commandSchema = z.strictObject({ action: z.enum(['wake', 'stop']), changeRef: id,
  expectedSequence: z.int().nonnegative(), runGeneration: z.int().positive().optional() });
const adminStopSchema = z.strictObject({ changeRef: id,
  expectedSequence: z.int().nonnegative() });

export class McpInstanceRefused extends Error {
  readonly reason: 'reference' | 'conflict' | 'profile_or_admission_unavailable';

  /** Keep the refusal category separate from details intended for the caller. */
  constructor(reason: McpInstanceRefused['reason'], message: string) {
    super(message);
    this.reason = reason;
  }
}

/** Match the saved instance to the requested profile and server. */
export async function readMcpInstance(store: EventStore, silo: string, raw: unknown) {
  const reference = referenceSchema.parse(raw);
  let rows: StoredEvent[];
  try {
    rows = await history(store, `mcp-instance-${reference.instanceId}`, silo,
      performance.now() + 10_000);
  } catch (error) {
    // Hide another silo's stream in the same way as a missing instance.
    if (error instanceof Error && error.message === 'Wrong silo') {
      throw new McpInstanceRefused('reference', 'Instance silo mismatch');
    }
    throw error;
  }
  let state: McpInstanceState | undefined;
  for (const row of rows) state = applyMcpInstance(state, row.event, row.sequence);
  if (!state || state.start.siloId !== silo ||
      state.start.profileId !== reference.profileId || state.start.serverId !== reference.serverId) {
    throw new McpInstanceRefused('reference', 'Instance owner or reference mismatch');
  }
  return { rows, state };
}

/** Reject references to a different member’s tool instance. */
async function ownInstance(store: EventStore, binding: Binding, memberId: string, raw: unknown) {
  const current = await readMcpInstance(store, binding.silo, raw);
  if (current.state.start.userId !== memberId) {
    throw new McpInstanceRefused('reference', 'Instance owner mismatch');
  }
  return current;
}

/** Check the active owner before returning the current run and its status. */
export async function mcpInstanceStatus(store: EventStore, binding: Binding,
  memberId: string, reference: unknown) {
  const { state } = await ownInstance(store, binding, memberId, reference);
  await readActiveMember(store, binding, memberId);
  let phase = state.phase;
  let reason: string | undefined = state.reason;
  if (phase === 'waking' && Date.parse(state.start.deadline) <= Date.now()) {
    phase = 'unavailable';
    reason = 'wake_deadline_exceeded';
  }
  return { state: phase, runGeneration: state.start.runGeneration, sequence: state.sequence,
    changeRef: state.start.changeRef, requestedAt: state.start.requestedAt,
    deadline: state.start.deadline, reason };
}

/** Recognise the original start or stop request after a lost reply. */
function matchesChange(row: StoredEvent, changeRef: string) {
  if (row.event.type === 'mcp.instance_start_requested') {
    return mcpInstanceStartSchema.parse(row.event.data).changeRef === changeRef;
  }
  if (row.event.type === 'mcp.instance_stop_requested') {
    return mcpInstanceStopSchema.parse(row.event.data).changeRef === changeRef;
  }
  return false;
}
/** Report the saved change and its exact stream position. */
function receipt(row: StoredEvent) {
  const schema = row.event.type === 'mcp.instance_start_requested'
    ? mcpInstanceStartSchema : mcpInstanceStopSchema;
  const data = schema.parse(row.event.data);
  return { status: 'applied' as const, operation: row.event.type, changeRef: data.changeRef,
    sequence: row.sequence, runGeneration: data.runGeneration };
}

/** Accept an earlier stop only when the saved event matches this request. */
function reconcileStop(saved: StoredEvent, attempted: EventEnvelope) {
  const event = saved.event;
  if (event.silo !== attempted.silo || event.subject !== attempted.subject ||
      event.commandId !== attempted.commandId || event.type !== attempted.type ||
      event.principal?.kind !== attempted.principal?.kind ||
      event.principal?.id !== attempted.principal?.id) {
    throw new McpInstanceRefused('conflict', 'Instance change payload mismatch');
  }
  const savedPayload = mcpInstanceStopSchema.parse(event.data);
  const attemptedPayload = mcpInstanceStopSchema.parse(attempted.data);
  if (JSON.stringify(savedPayload) !== JSON.stringify(attemptedPayload)) {
    throw new McpInstanceRefused('conflict', 'Instance change payload mismatch');
  }
}

/** Recover one change for the active owner without sending a new command. */
export async function mcpInstanceChange(store: EventStore, binding: Binding,
  memberId: string, reference: unknown, changeRef: string) {
  id.parse(changeRef);
  const current = await ownInstance(store, binding, memberId, reference);
  await readActiveMember(store, binding, memberId);
  /** Locate the requested change in the owner’s history. */
  function originalChange(row: StoredEvent) {
    return matchesChange(row, changeRef);
  }
  const original = current.rows.find(originalChange);
  if (!original) return { status: 'unknown' as const };
  return receipt(original);
}

/** Verify the active owner and run before accepting a stop request. */
export async function mcpInstanceCommand(store: EventStore, binding: Binding,
  memberId: string, reference: unknown, raw: unknown) {
  const input = commandSchema.parse(raw);
  const current = await ownInstance(store, binding, memberId, reference);
  const fresh = await authorityFence(store, performance.now(), [`member-${memberId}`]);
  const authority = { requiredRole: 'member' as const, fresh };
  await activeMember(store, binding, memberId, authority);
  // Keep all installation on the shared hosted path until its admission and profiles are usable.
  if (input.action === 'wake') {
    throw new McpInstanceRefused('profile_or_admission_unavailable',
      'profile_or_admission_unavailable');
  }
  const runGeneration = input.runGeneration ?? current.state.start.runGeneration;
  const data = { instanceId: current.state.start.instanceId, runGeneration,
    startChangeRef: current.state.start.changeRef, changeRef: input.changeRef,
    expectedSequence: input.expectedSequence, requestedBy: memberId, reason: 'owner_stop' as const };
  /** Check for a saved result before attempting another write. */
  function originalChange(row: StoredEvent) {
    return matchesChange(row, input.changeRef);
  }
  const original = current.rows.find(originalChange);
  if (original) {
    if (original.event.type !== 'mcp.instance_stop_requested') {
      throw new McpInstanceRefused('conflict', 'Instance change payload mismatch');
    }
    const saved = mcpInstanceStopSchema.parse(original.event.data);
    data.startChangeRef = saved.startChangeRef;
    // Derive browser retries from their saved run, even after a later run has started.
    if (input.runGeneration === undefined) {
      data.runGeneration = saved.runGeneration;
    }
    if (JSON.stringify(saved) !== JSON.stringify(mcpInstanceStopSchema.parse(data))) {
      throw new McpInstanceRefused('conflict', 'Instance change payload mismatch');
    }
    await fresh();
    return receipt(original);
  }
  if (input.expectedSequence !== current.state.sequence ||
      runGeneration !== current.state.start.runGeneration ||
      current.state.phase === 'sleeping' || current.state.phase === 'stopping') {
    throw new McpInstanceRefused('conflict', 'Instance revision or run mismatch');
  }
  const subject = `mcp-instance-${current.state.start.instanceId}`;
  const event = serverEvent({ commandId: input.changeRef,
    silo: binding.silo, subject, type: 'mcp.instance_stop_requested', data,
    principal: { kind: 'human' as const, id: memberId } });
  const command = { event, expectedSequence: current.state.sequence,
    historyChecked: true as const, deadline: fresh.deadline };
  await fresh();
  const result = await store.append(command);
  if (result.status !== 'appended') throw new Error('Instance append unconfirmed');
  // Check the saved stop because concurrent recovery can return another request's position.
  const saved = await readEventAt(store, subject, result.sequence, performance.now() + 10_000);
  if (!saved) throw new Error('Saved instance change unavailable');
  reconcileStop(saved, event);
  return receipt(saved);
}

/** Report the saved administrative stop without exposing the member’s account. */
function adminReceipt(row: StoredEvent) {
  const stop = mcpInstanceStopSchema.parse(row.event.data);
  return { status: 'applied' as const, changeRef: stop.changeRef,
    sequence: row.sequence, runGeneration: stop.runGeneration, reason: stop.reason };
}

/** Match the saved stop to the administrator and their request. */
function adminChange(rows: StoredEvent[], changeRef: string, adminId: string) {
  const original = findChange(rows, changeRef);
  if (!original) return undefined;
  if (original.event.type !== 'mcp.instance_stop_requested') return undefined;
  const stop = mcpInstanceStopSchema.parse(original.event.data);
  if (stop.reason !== 'admin_stop' || stop.requestedBy !== adminId) return undefined;
  return original;
}

/** Find an earlier administrative command by its reference. */
function findChange(rows: StoredEvent[], changeRef: string) {
  /** Check for the supplied change reference in the event data. */
  function hasChange(row: StoredEvent) {
    return matchesChange(row, changeRef);
  }
  return rows.find(hasChange);
}

/** Check administrator access before recovering a previous stop. */
export async function mcpAdminInstanceChange(store: EventStore, binding: Binding,
  adminId: string, reference: unknown, changeRef: string) {
  id.parse(changeRef);
  // Check the role before loading another member's instance history.
  await readActiveMember(store, binding, adminId, 'admin');
  const current = await readMcpInstance(store, binding.silo, reference);
  const original = adminChange(current.rows, changeRef, adminId);
  if (!original) return { status: 'unknown' as const };
  return adminReceipt(original);
}

/** Check current administrative authority before stopping the selected run. */
export async function mcpAdminInstanceStop(store: EventStore, binding: Binding,
  adminId: string, reference: unknown, raw: unknown) {
  const input = adminStopSchema.parse(raw);
  // Check the role before loading another member's instance history.
  await readActiveMember(store, binding, adminId, 'admin');
  const current = await readMcpInstance(store, binding.silo, reference);
  const membership = await currentMembership(store, binding.silo, adminId,
    undefined, performance.now() + 10_000);
  // Keep ownership current for Owners. An Admin's role changes on their own member stream.
  if (membership.role !== 'owner') {
    membership.positions.delete(ownershipSubject(binding.silo));
  }
  const fresh = await authorityFence(store, performance.now(), [`member-${adminId}`]);
  await activeMember(store, binding, adminId, { requiredRole: 'admin', fresh, membership });
  const original = findChange(current.rows, input.changeRef);
  if (original) {
    if (original.event.type !== 'mcp.instance_stop_requested') {
      throw new McpInstanceRefused('conflict', 'Instance change payload mismatch');
    }
    const saved = mcpInstanceStopSchema.parse(original.event.data);
    if (saved.reason !== 'admin_stop' || saved.requestedBy !== adminId ||
        saved.expectedSequence !== input.expectedSequence) {
      throw new McpInstanceRefused('conflict', 'Instance change payload mismatch');
    }
    await fresh();
    return adminReceipt(original);
  }
  if (input.expectedSequence !== current.state.sequence ||
      current.state.phase === 'sleeping' || current.state.phase === 'stopping') {
    throw new McpInstanceRefused('conflict', 'Instance revision or run mismatch');
  }
  const data = { instanceId: current.state.start.instanceId,
    runGeneration: current.state.start.runGeneration,
    startChangeRef: current.state.start.changeRef, changeRef: input.changeRef,
    expectedSequence: input.expectedSequence, requestedBy: adminId,
    reason: 'admin_stop' as const };
  const subject = `mcp-instance-${current.state.start.instanceId}`;
  const event = serverEvent({ commandId: input.changeRef,
    silo: binding.silo, subject, type: 'mcp.instance_stop_requested', data,
    principal: { kind: 'human' as const, id: adminId } });
  await fresh();
  const result = await store.append({ event, expectedSequence: current.state.sequence,
    historyChecked: true, deadline: fresh.deadline });
  if (result.status !== 'appended') throw new Error('Instance append unconfirmed');
  const saved = await readEventAt(store, subject, result.sequence, performance.now() + 10_000);
  if (!saved) throw new Error('Saved instance change unavailable');
  reconcileStop(saved, event);
  return adminReceipt(saved);
}
