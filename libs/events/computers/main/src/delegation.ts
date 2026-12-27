/** @file Check delegated Computer turns as Server saves them and Projections replay them. */
import { z } from 'zod';

import { turnSharingClassSchema, TurnStatus } from '@opencrane/events-conversations-turns/fields';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Identify the records linking a child task to its eventual outcome. */
export const DelegationEventType = {
  /** Save who requested and paid for the child turn. */
  Started: 'delegation.started',
  /** Record how that task ended and where to find its result. */
  Completed: 'delegation.completed',
} as const;

/** Track when the Computer accepts and releases a turn, including a delegated turn. */
export const ComputerTurnEventType = {
  /** Keep a Computer available while the accepted turn runs. */
  Started: 'computer.turn_started',
  /** Release the turn once it has finished or failed. */
  Closed: 'computer.turn_closed',
} as const;

/** Describe how a child turn ended, including cancellation by its parent. */
export const DelegationOutcome = {
  /** The child finished successfully. */
  Completed: TurnStatus.Completed,
  /** The child stopped with an error. */
  Failed: TurnStatus.Failed,
  /** The child stopped before finishing the task. */
  Cancelled: 'cancelled',
} as const;

/** Check the outcome on both the delegation and the corresponding native turn. */
export const delegationOutcomeSchema = z.enum(Object.values(DelegationOutcome));

const earlierOutcomes = {
  Success: 'success',
  Failure: 'failure',
} as const;

/** Identify the conversation data a delegated turn may use. */
export const DelegationDataClass = {
  /** Use the material shared in the child conversation. */
  Shared: 'shared',
  /** Keep the request within the member's private session. */
  Private: 'private',
} as const;

/** Recognise the Computer task that records a delegated child instead of a chat turn. */
export const nativeDelegationTask = 'native_descendant';

/** Identify the native task on saved Computer turns and their incoming envelopes. */
export const nativeDelegationTaskSchema = z.literal(nativeDelegationTask);

const delegationPrefix = 'delegation.';
const maximumScopeEntries = 32;
const text = z.string();
const integer = z.int();
const id = text.min(1);
const referenceList = z.array(id);
const references = referenceList.max(maximumScopeEntries);
const eventReference = z.strictObject({ eventId: id, position: integer.positive() });
const scopes = z.strictObject({
  models: references,
  tools: references,
  resources: references,
  operations: references,
  destinations: references,
  connectionIds: references,
  profileIds: references,
});

/** Identify the child and its ancestors when checking that a record cannot refer to itself. */
type DelegationLineage = {
  delegationId: string;
  parentDelegationId?: string | undefined;
  parentTurnId: string;
  turnId: string;
  parentThreadId: string;
  threadId: string;
  rootTurnId: string;
  rootThreadId: string;
};

/** Reject a child that reuses its parent’s identity or the root turn or thread. */
export function hasDistinctDelegationChild(data: DelegationLineage): boolean
{
  return data.parentDelegationId !== data.delegationId &&
    data.parentTurnId !== data.turnId &&
    data.parentThreadId !== data.threadId &&
    data.rootTurnId !== data.turnId &&
    data.rootThreadId !== data.threadId;
}

/** Report a self-reference consistently on Computer turns and delegation starts. */
export const repeatedDelegationChild = 'A child cannot be its own parent or root';

const childTurn = z.strictObject({
  delegationId: id,
  rootId: id,
  rootTurnId: id,
  rootThreadId: id,
  assistantId: id,
  computerId: id,
  generation: integer.positive(),
  conversationId: id,
  requesterId: id,
  payingGroupId: id,
  parentDelegationId: id.optional(),
  parentTurnId: id,
  parentThreadId: id,
  turnId: id,
  threadId: id,
  spawnItemId: id,
  dataClass: z.enum(Object.values(DelegationDataClass)),
  sharingClass: turnSharingClassSchema.optional(),
  scopes,
});

/** Identify the child turn, its parent and the permissions carried over from the root. */
export const nativeDelegationBindingSchema = childTurn.refine(
  hasDistinctDelegationChild,
  repeatedDelegationChild,
);

const modernStarted = nativeDelegationBindingSchema.safeExtend({
  version: z.literal(1),
  computerAdmission: eventReference,
});
const legacyStarted = z.strictObject({
  delegationId: id,
  parentComputerId: id,
  childComputerId: id,
  rootBudgetId: id,
});

/** Read a versioned start with its admission or an earlier pair of Computers. */
export const delegationStartedDataSchema = z.union([modernStarted, legacyStarted]);

// Earlier records use Zod’s regular expression message for a malformed reason.
const reasonCode = text.regex(/^[a-z][a-z0-9_]{1,63}$/u);
const modernCompleted = z.strictObject({
  version: z.literal(1),
  delegationId: id,
  outcome: delegationOutcomeSchema,
  reason: reasonCode.optional(),
  terminalEvidence: eventReference,
  resultReference: eventReference.optional(),
});
const legacyCompleted = z.strictObject({
  delegationId: id,
  outcome: z.enum(Object.values(earlierOutcomes)),
});

/** Read the final outcome in the same format that its writer used. */
export const delegationCompletedDataSchema = z.union([modernCompleted, legacyCompleted]);

const versionedIdentity = z.object({ version: z.literal(1), delegationId: id });
const nativeIdentity = z.object({ task: nativeDelegationTaskSchema, assistantId: id });

/** Require the matching stream and Server identity for versioned and native records. */
export function checkDelegationEvent(event: EventEnvelope, context: z.RefinementCtx): void
{
  let expectedSubject: string;
  if (event.type.startsWith(delegationPrefix)) {
    const data = versionedIdentity.safeParse(event.data);
    if (!data.success)
      return;
    expectedSubject = `delegation-${data.data.delegationId}`;
  } else if (event.type === ComputerTurnEventType.Started ||
    event.type === ComputerTurnEventType.Closed) {
    const data = nativeIdentity.safeParse(event.data);
    if (!data.success)
      return;
    expectedSubject = `computer-${data.data.assistantId}`;
  } else {
    return;
  }

  if (event.subject !== expectedSubject ||
    event.source !== EventSource.Server ||
    event.principal?.kind !== PrincipalKind.System ||
    event.principal.id !== EventSource.Server) {
    context.addIssue({ code: 'custom', message: 'Modern delegation requires its server stream' });
  }
}

/** Show a checked child turn and its admission when the catalogue tests a delegation. */
export const modernDelegationExample = {
  version: 1,
  delegationId: 'child',
  rootId: 'root',
  rootTurnId: 'root-turn',
  rootThreadId: 'root-thread',
  assistantId: 'assistant',
  computerId: 'computer',
  generation: 1,
  conversationId: 'chat',
  requesterId: 'alice',
  payingGroupId: 'sales',
  parentTurnId: 'root-turn',
  parentThreadId: 'root-thread',
  turnId: 'child-turn',
  threadId: 'child-thread',
  spawnItemId: 'spawn',
  dataClass: DelegationDataClass.Private,
  scopes: {
    models: ['gpt-6-luna'],
    tools: [],
    resources: [],
    operations: [],
    destinations: [],
    connectionIds: [],
    profileIds: [],
  },
  computerAdmission: { eventId: 'admission', position: 1 },
} satisfies z.infer<typeof modernStarted>;
