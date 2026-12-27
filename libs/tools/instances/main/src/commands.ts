/** @file Check owners and administrators before reading status or changing a tool run. */
import { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz-checks/authority';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  McpInstanceEventType, McpStopReason, mcpInstanceStartSchema, mcpInstanceStopSchema,
} from '@opencrane/events-tools-instances';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import { MemberRole } from '@opencrane/events-people-membership';
import { activeMember, readActiveMember } from '@opencrane/people-access/member-authority';
import { currentMembership, ownershipSubject } from '@opencrane/people-ownership/state';
import { McpInstancePhase } from '@opencrane/projections-tools-instances';

import { McpInstanceOutcome } from '@opencrane/tools-instances-results/outcome';
import { readMcpInstance } from './mcp-instance.ts';
import { McpInstanceRefusal, McpInstanceRefused } from '@opencrane/tools-instances-results/refusal';

/** Identify a member’s request for the tool server bound to their own profile. */
export const McpInstanceAction = {
  /** Request a new run, subject to the separate installation and profile checks. */
  Wake: 'wake',
  /** End only the selected run. */
  Stop: 'stop',
} as const;

const requestActions = Object.values(McpInstanceAction);
const stopFields = mcpInstanceStopSchema.keyof();
const savedStop = mcpInstanceStopSchema.shape;
const commandSchema = z.strictObject({
  action: z.enum(requestActions),
  changeRef: id,
  expectedSequence: savedStop.expectedSequence,
  runGeneration: savedStop.runGeneration.optional(),
});
const adminStopSchema = mcpInstanceStopSchema.pick({ changeRef: true, expectedSequence: true });

const instanceReadTimeoutMs = 10_000;
const expiredWake = 'wake_deadline_exceeded';
const differentPayload = 'Instance change payload mismatch';
const outdatedRun = 'Instance revision or run mismatch';
const appendUnconfirmed = 'Instance append unconfirmed';
const resultUnavailable = 'Saved instance change unavailable';

/** Use the reader’s three identifiers at each incoming operation. */
type InstanceReference = Parameters<typeof readMcpInstance>[2];

/** Reject references to a different member’s tool instance. */
async function ownInstance(store: EventStore, binding: Binding,
  memberId: string, raw: InstanceReference)
{
  const current = await readMcpInstance(store, binding.silo, raw);
  if (current.state.start.userId !== memberId) {
    throw new McpInstanceRefused(McpInstanceRefusal.Reference, 'Instance owner mismatch');
  }
  return current;
}

/** Check the active owner before returning the current run and its status. */
export async function mcpInstanceStatus(store: EventStore, binding: Binding,
  memberId: string, reference: InstanceReference)
{
  const { state } = await ownInstance(store, binding, memberId, reference);
  await readActiveMember(store, binding, memberId);
  let phase = state.phase;
  let reason: string | undefined = state.reason;
  if (phase === McpInstancePhase.Waking && Date.parse(state.start.deadline) <= Date.now()) {
    phase = McpInstancePhase.Unavailable;
    reason = expiredWake;
  }
  return { state: phase, runGeneration: state.start.runGeneration, sequence: state.sequence,
    changeRef: state.start.changeRef, requestedAt: state.start.requestedAt,
    deadline: state.start.deadline, reason };
}

/** Recognise the original start or stop request after a lost reply. */
function matchesChange(row: StoredEvent, changeRef: string)
{
  if (row.event.type === McpInstanceEventType.StartRequested) {
    return mcpInstanceStartSchema.parse(row.event.data).changeRef === changeRef;
  }
  if (row.event.type === McpInstanceEventType.StopRequested) {
    return mcpInstanceStopSchema.parse(row.event.data).changeRef === changeRef;
  }
  return false;
}
/** Report the saved change and its exact stream position. */
function receipt(row: StoredEvent)
{
  const schema = row.event.type === McpInstanceEventType.StartRequested
    ? mcpInstanceStartSchema : mcpInstanceStopSchema;
  const data = schema.parse(row.event.data);
  return { status: McpInstanceOutcome.Applied, operation: row.event.type, changeRef: data.changeRef,
    sequence: row.sequence, runGeneration: data.runGeneration };
}

type Stop = z.output<typeof mcpInstanceStopSchema>;

/** Compare every checked stop field, including its requester and run, during recovery. */
function sameStop(saved: Stop, attempted: Stop): boolean
{
  for (const field of stopFields.options) {
    if (saved[field] !== attempted[field])
      return false;
  }
  return true;
}

/** Accept an earlier stop only when the saved event matches this request. */
function reconcileStop(saved: StoredEvent, attempted: EventEnvelope)
{
  const event = saved.event;
  if (event.silo !== attempted.silo || event.subject !== attempted.subject ||
      event.commandId !== attempted.commandId || event.type !== attempted.type ||
      event.principal?.kind !== attempted.principal?.kind ||
      event.principal?.id !== attempted.principal?.id) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, differentPayload);
  }
  const savedPayload = mcpInstanceStopSchema.parse(event.data);
  const attemptedPayload = mcpInstanceStopSchema.parse(attempted.data);
  if (!sameStop(savedPayload, attemptedPayload)) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, differentPayload);
  }
}

/** Recover one change for the active owner without sending a new command. */
export async function mcpInstanceChange(store: EventStore, binding: Binding,
  memberId: string, reference: InstanceReference, changeRef: string)
{
  id.parse(changeRef);
  const current = await ownInstance(store, binding, memberId, reference);
  await readActiveMember(store, binding, memberId);
  /** Locate the requested change in the owner’s history. */
  function originalChange(row: StoredEvent)
  {
    return matchesChange(row, changeRef);
  }
  const original = current.rows.find(originalChange);
  if (!original)
    return { status: McpInstanceOutcome.Unknown };
  return receipt(original);
}

/** Verify the active owner and run before accepting a stop request. */
export async function mcpInstanceCommand(store: EventStore, binding: Binding,
  memberId: string, reference: InstanceReference, raw: z.input<typeof commandSchema>)
{
  const input = commandSchema.parse(raw);
  const current = await ownInstance(store, binding, memberId, reference);
  const fresh = await authorityFence(store, performance.now(), [`member-${memberId}`]);
  const authority = { requiredRole: MemberRole.Member, fresh };
  await activeMember(store, binding, memberId, authority);
  // Keep all installation on the shared hosted path until its admission and profiles are usable.
  if (input.action === McpInstanceAction.Wake) {
    throw new McpInstanceRefused(McpInstanceRefusal.Unavailable,
      McpInstanceRefusal.Unavailable);
  }
  const runGeneration = input.runGeneration ?? current.state.start.runGeneration;
  const data = { instanceId: current.state.start.instanceId, runGeneration,
    startChangeRef: current.state.start.changeRef, changeRef: input.changeRef,
    expectedSequence: input.expectedSequence, requestedBy: memberId, reason: McpStopReason.Owner };
  /** Check for a saved result before attempting another write. */
  function originalChange(row: StoredEvent)
  {
    return matchesChange(row, input.changeRef);
  }
  const original = current.rows.find(originalChange);
  if (original) {
    if (original.event.type !== McpInstanceEventType.StopRequested) {
      throw new McpInstanceRefused(McpInstanceRefusal.Conflict, differentPayload);
    }
    const saved = mcpInstanceStopSchema.parse(original.event.data);
    data.startChangeRef = saved.startChangeRef;
    // Derive browser retries from their saved run, even after a later run has started.
    if (input.runGeneration === undefined) {
      data.runGeneration = saved.runGeneration;
    }
    const attempted = mcpInstanceStopSchema.parse(data);
    if (!sameStop(saved, attempted)) {
      throw new McpInstanceRefused(McpInstanceRefusal.Conflict, differentPayload);
    }
    await fresh();
    return receipt(original);
  }
  if (input.expectedSequence !== current.state.sequence ||
      runGeneration !== current.state.start.runGeneration ||
      current.state.phase === McpInstancePhase.Sleeping ||
      current.state.phase === McpInstancePhase.Stopping) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, outdatedRun);
  }
  const subject = `mcp-instance-${current.state.start.instanceId}`;
  const fields = { commandId: input.changeRef,
    silo: binding.silo, subject, type: McpInstanceEventType.StopRequested, data,
    principal: { kind: PrincipalKind.Human, id: memberId } };
  const event = serverEvent(fields);
  const command = { event, expectedSequence: current.state.sequence,
    historyChecked: true as const, deadline: fresh.deadline };
  await fresh();
  const result = await store.append(command);
  if (result.status !== AppendStatus.Appended)
    throw new Error(appendUnconfirmed);
  // Check the saved stop because concurrent recovery can return another request's position.
  const deadline = performance.now() + instanceReadTimeoutMs;
  const saved = await readEventAt(store, subject, result.sequence, deadline);
  if (!saved)
    throw new Error(resultUnavailable);
  reconcileStop(saved, event);
  return receipt(saved);
}

/** Report the saved administrative stop without exposing the member’s account. */
function adminReceipt(row: StoredEvent)
{
  const stop = mcpInstanceStopSchema.parse(row.event.data);
  return { status: McpInstanceOutcome.Applied, changeRef: stop.changeRef,
    sequence: row.sequence, runGeneration: stop.runGeneration, reason: stop.reason };
}

/** Match the saved stop to the administrator and their request. */
function adminChange(rows: StoredEvent[], changeRef: string, adminId: string)
{
  const original = findChange(rows, changeRef);
  if (!original)
    return undefined;
  if (original.event.type !== McpInstanceEventType.StopRequested)
    return undefined;
  const stop = mcpInstanceStopSchema.parse(original.event.data);
  if (stop.reason !== McpStopReason.Admin || stop.requestedBy !== adminId)
    return undefined;
  return original;
}

/** Find an earlier administrative command by its reference. */
function findChange(rows: StoredEvent[], changeRef: string)
{
  /** Check for the supplied change reference in the event data. */
  function hasChange(row: StoredEvent)
  {
    return matchesChange(row, changeRef);
  }
  return rows.find(hasChange);
}

/** Check administrator access before recovering a previous stop. */
export async function mcpAdminInstanceChange(store: EventStore, binding: Binding,
  adminId: string, reference: InstanceReference, changeRef: string)
{
  id.parse(changeRef);
  // Check the role before loading another member's instance history.
  await readActiveMember(store, binding, adminId, MemberRole.Admin);
  const current = await readMcpInstance(store, binding.silo, reference);
  const original = adminChange(current.rows, changeRef, adminId);
  if (!original)
    return { status: McpInstanceOutcome.Unknown };
  return adminReceipt(original);
}

/** Check current administrative authority before stopping the selected run. */
export async function mcpAdminInstanceStop(store: EventStore, binding: Binding,
  adminId: string, reference: InstanceReference, raw: z.input<typeof adminStopSchema>)
{
  const input = adminStopSchema.parse(raw);
  // Check the role before loading another member's instance history.
  await readActiveMember(store, binding, adminId, MemberRole.Admin);
  const current = await readMcpInstance(store, binding.silo, reference);
  const membership = await currentMembership(store, binding.silo, adminId,
    undefined, performance.now() + instanceReadTimeoutMs);
  // Keep ownership current for Owners. An Admin's role changes on their own member stream.
  if (membership.role !== MemberRole.Owner) {
    membership.positions.delete(ownershipSubject(binding.silo));
  }
  const fresh = await authorityFence(store, performance.now(), [`member-${adminId}`]);
  const authority = { requiredRole: MemberRole.Admin, fresh, membership };
  await activeMember(store, binding, adminId, authority);
  const original = findChange(current.rows, input.changeRef);
  if (original) {
    if (original.event.type !== McpInstanceEventType.StopRequested) {
      throw new McpInstanceRefused(McpInstanceRefusal.Conflict, differentPayload);
    }
    const saved = mcpInstanceStopSchema.parse(original.event.data);
    if (saved.reason !== McpStopReason.Admin || saved.requestedBy !== adminId ||
        saved.expectedSequence !== input.expectedSequence) {
      throw new McpInstanceRefused(McpInstanceRefusal.Conflict, differentPayload);
    }
    await fresh();
    return adminReceipt(original);
  }
  if (input.expectedSequence !== current.state.sequence ||
      current.state.phase === McpInstancePhase.Sleeping ||
      current.state.phase === McpInstancePhase.Stopping) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, outdatedRun);
  }
  const data = { instanceId: current.state.start.instanceId,
    runGeneration: current.state.start.runGeneration,
    startChangeRef: current.state.start.changeRef, changeRef: input.changeRef,
    expectedSequence: input.expectedSequence, requestedBy: adminId,
    reason: McpStopReason.Admin };
  const subject = `mcp-instance-${current.state.start.instanceId}`;
  const fields = { commandId: input.changeRef,
    silo: binding.silo, subject, type: McpInstanceEventType.StopRequested, data,
    principal: { kind: PrincipalKind.Human, id: adminId } };
  const event = serverEvent(fields);
  await fresh();
  const command = { event, expectedSequence: current.state.sequence,
    historyChecked: true as const, deadline: fresh.deadline };
  const result = await store.append(command);
  if (result.status !== AppendStatus.Appended)
    throw new Error(appendUnconfirmed);
  const deadline = performance.now() + instanceReadTimeoutMs;
  const saved = await readEventAt(store, subject, result.sequence, deadline);
  if (!saved)
    throw new Error(resultUnavailable);
  reconcileStop(saved, event);
  return adminReceipt(saved);
}
