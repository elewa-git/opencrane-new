/** @file Check and save nightly settings and recover the original receipt. */
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { authorityFence } from '@opencrane/authz-checks/authority';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { AppendResult } from '@opencrane/event-store/models/append-result';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { serverEvent, type ServerEventFields } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  MaintenanceEventType,
  memoryMaintenanceBoundDataSchema,
} from '@opencrane/events-memory-records';
import { parseEventByType } from '@opencrane/events/parse';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { PrincipalKind } from '@opencrane/events-envelope';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { GranteeKind } from '@opencrane/events-grants/recipients';
import { memoryAccessChecks, scopeAccess, readAssistant, MemoryRefused } from '@opencrane/memory';
import { ScopePurpose } from '@opencrane/memory/permissions';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { readCommandBody } from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { MemberAccessStatus } from '@opencrane/people/member-refusal';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import {
  maintenanceDispatch,
  MemoryChangeOutcome,
} from '@opencrane/protocol-memory-receipts/values';

/** Keep the member’s original command available for recovery after a lost reply. */
function pendingBinding()
{
  return {
    outcome: MemoryChangeOutcome.Unconfirmed,
    dispatch: maintenanceDispatch,
  } as const;
}

const assistantUnavailable = 'Assistant permissions unavailable';
const integer = z.int();
const editableFields = {
  assistantId: true,
  payingGroupId: true,
  enabled: true,
  acceptedCapCents: true,
} as const;
const bindingFields = memoryMaintenanceBoundDataSchema.pick(editableFields);
const bindingInput = bindingFields.extend({
  commandId: recordIdSchema,
  expectedRevision: integer.nonnegative(),
});

type BindingInput = z.output<typeof bindingInput>;
type NewSettings = MemoryInput<z.input<typeof bindingInput>>;

/** Recover the original settings and save time without starting any work. */
export function bindingReceipt(row: StoredEvent)
{
  const binding = memoryMaintenanceBoundDataSchema.parse(row.event.data);
  return {
    outcome: MemoryChangeOutcome.Saved, binding, savedAt: row.event.time,
    dispatch: maintenanceDispatch,
  } as const;
}

/** Require the selected assistant and payer to match the scope being maintained. */
function requireMatchingScope(
  scope: Scope,
  input: BindingInput,
  assistant: Awaited<ReturnType<typeof readAssistant>>['assistant'],
)
{
  if (scope.scopeKind === MemoryScopeKind.Group &&
      (assistant.kind !== AssistantKind.Team || assistant.ownerId !== scope.ownerId)) {
    throw new MemoryRefused();
  }
  if (scope.scopeKind === MemoryScopeKind.AssistantNotes && input.assistantId !== scope.ownerId) {
    throw new MemoryRefused();
  }
  if (assistant.payingGroupId && assistant.payingGroupId !== input.payingGroupId) {
    throw new MemoryRefused();
  }
}

/** Check current assistant ownership and permission before enabling maintenance. */
async function requireCompatibleAssistant(
  options: MemoryOptions,
  requester: string,
  scope: Scope,
  input: BindingInput,
  checks: ReturnType<typeof memoryAccessChecks>,
)
{
  checks.watch(`assistant-${input.assistantId}`);
  const { created, assistant } = await readAssistant(options, input.assistantId);
  if (!await checks.applied(created.id)) {
    throw new Error(assistantUnavailable);
  }
  if (assistant.kind === AssistantKind.Team) {
    await checks.group(assistant.ownerId);
  } else if (assistant.ownerId !== requester) {
    throw new MemoryRefused();
  }
  requireMatchingScope(scope, input, assistant);
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.actsFor(requester, input.assistantId);
  if (permission.status === MemberAccessStatus.Unavailable) {
    throw new Error(assistantUnavailable);
  }
  if (!permission.allowed) {
    throw new MemoryRefused();
  }
  await checks.group(input.payingGroupId);
}

/** Match a retry to its saved settings before checking the requested revision. */
function bindingHistory(rows: StoredEvent[], requester: string, input: BindingInput)
{
  let revision = 0;
  for (const row of rows) {
    const original = row.event.commandId === input.commandId &&
      row.event.principal?.kind === PrincipalKind.Human && row.event.principal.id === requester;
    if (original && row.event.type !== MaintenanceEventType.Bound) {
      throw new MemoryConflict();
    }
    if (row.event.type !== MaintenanceEventType.Bound) {
      continue;
    }
    const binding = memoryMaintenanceBoundDataSchema.parse(row.event.data);
    revision = binding.revision;
    if (original) {
      const originalInput = { assistantId: binding.assistantId, payingGroupId: binding.payingGroupId,
        enabled: binding.enabled, acceptedCapCents: binding.acceptedCapCents,
        commandId: input.commandId, expectedRevision: binding.revision - 1 };
      const checkedOriginal = bindingInput.parse(originalInput);
      if (!isDeepStrictEqual(checkedOriginal, input)) {
        throw new MemoryConflict();
      }
      return { revision, original: row };
    }
  }
  return { revision, original: undefined };
}

/** Check access and the saved revision before conditionally appending one settings change. */
export async function bindMaintenance(
  options: MemoryOptions,
  requester: string,
  scope: Scope,
  value: NewSettings,
)
{
  const input = readCommandBody(value, bindingInput);
  // Read content history before starting the short check of who may write.
  const rows = await history(options.store, `scope-${scope.scopeId}`, options.silo,
    performance.now() + 10_000);
  const fresh = await authorityFence(options.store, performance.now(), [`member-${requester}`]);
  const checks = memoryAccessChecks(options, requester, fresh);
  await readActiveMember(options.store, options.binding, requester,
    GranteeKind.Member, checks.applied);
  const access = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights, checks);
  if (!access.canRead || !access.canWrite) {
    throw new MemoryRefused();
  }
  if (input.enabled) {
    await requireCompatibleAssistant(options, requester, scope, input, checks);
  }
  const state = bindingHistory(rows, requester, input);
  if (state.original) {
    await fresh();
    return bindingReceipt(state.original);
  }
  if (state.revision !== input.expectedRevision) {
    throw new MemoryConflict();
  }
  const data = {
    ...scope,
    memberId: requester,
    assistantId: input.assistantId,
    payingGroupId: input.payingGroupId,
    enabled: input.enabled,
    acceptedCapCents: input.acceptedCapCents,
    revision: state.revision + 1,
  };
  const eventId = sha256HexOfJson([options.silo, requester, scope.scopeId, input.commandId]);
  const change: ServerEventFields = {
    id: eventId,
    type: MaintenanceEventType.Bound,
    subject: `scope-${scope.scopeId}`, silo: options.silo,
    commandId: input.commandId,
    principal: { kind: PrincipalKind.Human, id: requester },
    data,
  };
  const event = serverEvent(change);
  if (!parseEventByType(event).success) {
    throw new Error('Invalid binding event');
  }
  await fresh();
  const command = { event, expectedSequence: rows.at(-1)?.sequence ?? 0,
    historyChecked: true as const, deadline: fresh.deadline };
  let result: AppendResult;
  try {
    result = await options.store.append(command);
  } catch {
    return pendingBinding();
  }
  if (result.status === AppendStatus.Unavailable) {
    return pendingBinding();
  }
  if (result.status !== AppendStatus.Appended) {
    throw new MemoryConflict();
  }
  const saved = { event, sequence: result.sequence };
  return bindingReceipt(saved);
}
