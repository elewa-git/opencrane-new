/**
 * @file
 * Decide whether delegated work still fits inside the turn that started it.
 *
 * Delegated work may never outlive its root turn, gain permissions its parent lacks or exceed the
 * limits on how much may run. These rules use records already read and change nothing.
 */
import { z } from 'zod';

import { DelegationDataClass } from '@opencrane/events-computers/delegation';
import { computerReady } from '@opencrane/events-computers/lifecycle';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { sharedOnly, TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { EventSource } from '@opencrane/events-envelope';
import { chatTask } from '@opencrane/events-models-providers/turn-binding';
import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { closesDecisionTurn } from '@opencrane/conversations-turns';
import type { decisionActivity } from '@opencrane/models-decisions-activity';

import type { AdmissionSummary, Descendant, TurnStart } from './native-call.types.ts';

const parentRefusedMessage = 'Parent refused';

const rootBindingRefusedMessage = 'Root binding refused';

const rootConflictMessage = 'Root identity conflict';

const inactiveRootMessage = 'Root is not active';

const maximumDescendants = 8;

const maximumActiveDescendants = 4;

const maximumSiblings = 4;

/** Check that the computer and conversation still allow work for this root turn. */
export function requireRootActivity(activity: Awaited<ReturnType<typeof decisionActivity>>,
  binding: Descendant, ready: StoredEvent | undefined)
{
  if (activity.computer.firstClose || activity.computer.control ||
      activity.computer.lifecycle?.sequence !== ready?.sequence) {
    throw new Error(inactiveRootMessage);
  }
  let matchingSession = false;
  for (const row of activity.conversation) {
    if (row.event.type === ConversationEventType.Closed ||
        closesDecisionTurn(row.event, binding.rootTurnId)) {
      throw new Error(inactiveRootMessage);
    }
    if (row.event.type !== ConversationEventType.Created) {
      continue;
    }
    const created = conversationCreatedDataSchema.parse(row.event.data);
    matchingSession = matchesRootConversation(created, binding);
  }
  if (!matchingSession) {
    throw new Error('Root conversation refused');
  }
}

/** Match a shared session by assistant and payer or a private one by requester. */
function matchesRootConversation(created: z.infer<typeof conversationCreatedDataSchema>,
  binding: Descendant)
{
  if (binding.dataClass === DelegationDataClass.Shared) {
    return 'contextKind' in created && created.contextKind === sharedChildContext &&
      created.assistantId === binding.assistantId &&
      created.payingGroupId === binding.payingGroupId;
  }
  return created.mode === ConversationMode.Assistant && !('contextKind' in created) &&
    created.createdBy === binding.requesterId;
}

/** Reject a takeover or a replacement computer before using its saved turns. */
function requireComputerGeneration(computer: ComputerSummary, binding: Descendant)
{
  const claim = computer.claim;
  const ready = computer.lifecycle;
  if (computer.control || ready?.event.type !== computerReady || !claim) {
    throw new Error('Computer is not ready');
  }
  const identity = z.object({ computerId: z.string(), generation: z.number() });
  const claimed = identity.parse(claim.event.data);
  const current = identity.parse(ready.event.data);
  if (claimed.computerId !== binding.computerId || current.computerId !== binding.computerId ||
      claimed.generation !== binding.generation || current.generation !== binding.generation) {
    throw new Error('Computer generation refused');
  }
  return claim.sequence;
}

const rootFields = ['assistantId', 'computerId', 'conversationId', 'requesterId',
  'payingGroupId', 'model', 'providerId', 'bindingSequence', 'executionMode',
  'sharingClass'] as const;

/** Keep work within the model and permissions saved on the original turn. */
export function requireRoot(summary: AdmissionSummary, binding: Descendant)
{
  const claimPosition = requireComputerGeneration(summary.computer, binding);
  const root = summary.computer.turns.get(binding.rootTurnId);
  const recorded = root?.firstStart;
  if (!recorded || root.firstClose || recorded.sequence < claimPosition ||
      recorded.event.source !== EventSource.Server) {
    throw new Error(inactiveRootMessage);
  }
  const start = computerTurnStartedDataSchema.parse(recorded.event.data);
  if (start.task !== chatTask || start.threadId !== binding.rootThreadId || !start.model) {
    throw new Error(rootBindingRefusedMessage);
  }
  requireRootClass(start, binding);
  for (const field of rootFields) {
    if (start[field] !== binding[field]) {
      throw new Error(rootBindingRefusedMessage);
    }
  }
  // Require a saved model choice. Older root records cannot supply an immutable maximum.
  const maximum = { models: [start.model], tools: [], resources: [], operations: [],
    destinations: [], connectionIds: [], profileIds: [] };
  requireNarrowScopes(binding.scopes, maximum);
}

/** Require restricted mode for shared work and no Memory for private work. */
function requireRootClass(start: TurnStart, binding: Descendant)
{
  const sharedRoot = start.sharingClass === sharedOnly &&
    start.executionMode === TurnExecutionMode.Restricted && binding.dataClass === DelegationDataClass.Shared;
  const privateRoot = start.sharingClass === undefined &&
    start.executionMode === TurnExecutionMode.MemoryFree && binding.dataClass === DelegationDataClass.Private;
  if (!sharedRoot && !privateRoot) {
    throw new Error(rootBindingRefusedMessage);
  }
}

const scopeFields = ['models', 'tools', 'resources', 'operations', 'destinations',
  'connectionIds', 'profileIds'] as const;

/** Refuse any permission the parent could not exercise. */
function requireNarrowScopes(scopes: Descendant['scopes'], maximum: Descendant['scopes'])
{
  for (const field of scopeFields) {
    for (const value of scopes[field]) {
      if (!maximum[field].includes(value)) {
        throw new Error('Descendant scope refused');
      }
    }
  }
}

const parentFields = [...rootFields, 'rootId', 'rootTurnId', 'rootThreadId',
  'generation', 'dataClass'] as const;

/** Check the named parent and prevent delegation beyond a grandchild. */
export function requireParent(summary: AdmissionSummary, binding: Descendant)
{
  if (!binding.parentDelegationId) {
    if (binding.parentTurnId !== binding.rootTurnId ||
        binding.parentThreadId !== binding.rootThreadId) {
      throw new Error(parentRefusedMessage);
    }
    return;
  }
  const parent = summary.descendants.get(binding.parentDelegationId);
  if (!parent || parent.closed || parent.binding.parentDelegationId ||
      parent.binding.turnId !== binding.parentTurnId ||
      parent.binding.threadId !== binding.parentThreadId) {
    throw new Error(parentRefusedMessage);
  }
  for (const field of parentFields) {
    if (parent.binding[field] !== binding[field]) {
      throw new Error(parentRefusedMessage);
    }
  }
  requireNarrowScopes(binding.scopes, parent.binding.scopes);
}

/** Keep spawn, thread and turn ids unique and tied to one root. */
function requireNewBinding(previous: Descendant, binding: Descendant)
{
  if (previous.threadId === binding.threadId || previous.turnId === binding.turnId ||
      previous.spawnItemId === binding.spawnItemId) {
    throw new Error('Thread or spawn already bound');
  }
  if (previous.rootTurnId === binding.rootTurnId && previous.rootId !== binding.rootId) {
    throw new Error(rootConflictMessage);
  }
  if (previous.rootId === binding.rootId && previous.rootTurnId !== binding.rootTurnId) {
    throw new Error(rootConflictMessage);
  }
}

/** Count closed children in the lifetime and sibling limits, but only open ones as active. */
export function requireParentAndLimits(summary: AdmissionSummary, binding: Descendant)
{
  requireParent(summary, binding);
  let total = 0;
  let active = 0;
  let siblings = 0;
  if (summary.computer.turns.has(binding.turnId) || summary.computer.threads.has(binding.threadId)) {
    throw new Error('Thread or turn already bound');
  }
  for (const task of summary.descendants.values()) {
    const previous = task.binding;
    requireNewBinding(previous, binding);
    if (previous.rootId !== binding.rootId) {
      continue;
    }
    total++;
    if (!task.closed) {
      active++;
    }
    if (previous.parentTurnId === binding.parentTurnId) {
      siblings++;
    }
  }
  if (total >= maximumDescendants || active >= maximumActiveDescendants ||
      siblings >= maximumSiblings) {
    throw new Error('Descendant limit reached');
  }
}
