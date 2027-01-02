/** @file Check that a private Memory request comes from the open turn that Server recorded. */
import { computerStream } from '@opencrane/events-computers/lifecycle';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { EventSource } from '@opencrane/events-envelope';
import { memoryRevisionIdentitySchema } from '@opencrane/events-memory-records';
import { chatTask } from '@opencrane/models-routing';
import type {
  PrivateMemoryInput, PersonalMemoryInput, PrivateMemoryGrant,
} from './models/private-memory-request.model.ts';

const personalScope = memoryRevisionIdentitySchema.shape.scopeKind.enum.person;

/** Accept only a matching, open personal turn recorded by Server. */
function recordedPrivateTurn(input: PrivateMemoryInput)
{
  const row = input.turn?.firstStart;
  if (!row || input.turn?.firstClose || row.event.source !== EventSource.Server
    || row.event.type !== ComputerTurnEventType.Started || row.event.silo !== input.silo
    || row.event.subject !== `${computerStream}-${input.assistantId}`) {
    return undefined;
  }
  const parsed = computerTurnStartedDataSchema.safeParse(row.event.data);
  if (!parsed.success || parsed.data.task !== chatTask) {
    return undefined;
  }
  const turn = parsed.data;
  if (turn.executionMode !== TurnExecutionMode.Restricted || turn.sharingClass !== undefined
    || turn.requesterId !== input.requesterId || turn.assistantId !== input.assistantId) {
    return undefined;
  }
  return turn;
}

/** Require a current caller and grant for the same member, scope and computer. */
export function hasPrivateBinding(input: PrivateMemoryInput)
{
  const scopeId = memoryScopeId(input.silo, personalScope, input.requesterId);
  if (input.scopeId !== scopeId) {
    return false;
  }
  const turn = recordedPrivateTurn(input);
  const grant = input.grant;
  if (!turn || !grant || !input.caller || !Number.isSafeInteger(grant.expires)
    || grant.expires <= Date.now()) {
    return false;
  }
  if (!matchesRecordedGrant(input, turn, grant)) {
    return false;
  }
  const callerTurn = input.callers.identify(`Bearer ${input.caller}`);
  if (!callerTurn || !input.callers.permits(callerTurn, grant.turnId, grant.thread)) {
    return false;
  }
  try {
    // Reuse the proxy's checks for a live registration, generations and bound thread.
    const grantFields = { ...grant };
    return input.callers.check(grantFields);
  } catch {
    return false;
  }
}

/** Prevent a grant for another thread or assistant from authorising this offer. */
function matchesRecordedGrant(input: PersonalMemoryInput,
  turn: NonNullable<ReturnType<typeof recordedPrivateTurn>>, grant: PrivateMemoryGrant)
{
  return grant.silo === input.silo && grant.requesterId === turn.requesterId
    && grant.assistantId === turn.assistantId && grant.computerId === turn.computerId
    && grant.turnId === turn.turnId && grant.conversation === turn.conversationId
    && grant.thread === turn.threadId;
}
