/** @file Record control refusals and recognise retries without changing the saved outcome. */
import { ControlFailure } from '@opencrane/computers-control-leases/types';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import {
  TakeoverEvent, TakeoverRefusal, takeoverRefusedDataSchema,
} from '@opencrane/events-computers-control/control';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { refusalDigest } from '@opencrane/people-invitations/refusals';

import { RequesterOnly, ControlConflict, requesterOnlyMessage } from './takeover-errors.ts';
import type { Attempt, ControlWriteCheck, Refusal } from './control.types.ts';

const auditUnavailable = 'Control audit unavailable';
const readRefusalLimitMs = 2_000;

/** Bind the refusal to this actor and the exact request being retried. */
function refusalBinding(silo: string, actorId: string, input: Attempt)
{
  const fields = [silo, actorId, input.commandId, input.conversationId,
    input.requesterEventId, input.generation];
  return { attemptId: input.commandId, actorId, conversationId: input.conversationId,
    inputDigest: refusalDigest(fields) };
}

/** Return the original refusal without repeating the request. */
export function throwControlRefusal(reason: Refusal['reason']): never
{
  if (reason === TakeoverRefusal.RequesterOnly)
    throw new RequesterOnly(requesterOnlyMessage);
  throw new ControlConflict(ControlFailure.Conflict);
}

/** Check the audit event and its actor before trusting a saved refusal. */
function refusalData(event: EventEnvelope, silo: string, attemptId: string)
{
  const parsed = takeoverRefusedDataSchema.safeParse(event.data);
  if (event.type !== TakeoverEvent.Refused || event.silo !== silo ||
      event.subject !== `view-${attemptId}` || event.source !== EventSource.Server ||
      !parsed.success || event.principal?.kind !== PrincipalKind.Human ||
      event.principal.id !== parsed.data.actorId || parsed.data.attemptId !== attemptId) {
    throw new Error(auditUnavailable);
  }
  return parsed.data;
}

/** Reject changes to a command that already has a recorded refusal. */
export async function savedControlRefusal(options: ChatOptions, actorId: string,
  input: Attempt, deadline = performance.now() + readRefusalLimitMs)
{
  const subject = `view-${input.commandId}`;
  const expected = refusalBinding(options.silo, actorId, input);
  let saved: Refusal | undefined;
  try {
    for await (const row of options.store.readStream(subject, 1, deadline)) {
      if (saved)
        throw new Error(auditUnavailable);
      saved = refusalData(row.event, options.silo, input.commandId);
    }
  } catch {
    // Keep storage errors and rejected event data out of replies and logs.
    throw new Error(auditUnavailable);
  }
  if (saved && (saved.actorId !== expected.actorId || saved.conversationId !== expected.conversationId ||
      saved.inputDigest !== expected.inputDigest)) {
    throw new ControlConflict(ControlFailure.Conflict);
  }
  return saved?.reason;
}

/** Record a refusal once without changing the computer stream. */
export async function recordControlRefusal(options: ChatOptions, actorId: string,
  input: Attempt, reason: Refusal['reason'],
  fresh: ControlWriteCheck)
{
  const binding = refusalBinding(options.silo, actorId, input);
  const attempted = { ...binding, reason };
  const parsed = takeoverRefusedDataSchema.safeParse(attempted);
  if (!parsed.success)
    throw new Error(auditUnavailable);
  const subject = `view-${input.commandId}`;
  const event = envelope(options.silo, subject, TakeoverEvent.Refused, parsed.data);
  event.id = refusalDigest([options.silo, subject, TakeoverEvent.Refused]);
  event.commandId = event.id;
  event.source = EventSource.Server;
  event.principal = { kind: PrincipalKind.Human, id: actorId };
  await fresh();
  const deadline = fresh.deadline;
  const command = { event, expectedSequence: 0, historyChecked: true as const,
    deadline, checkAccess: fresh };
  try {
    await options.store.append(command);
  } catch {
    // Read back even a lost reply: the append may already have committed.
  }
  const saved = await savedControlRefusal(options, actorId, input, deadline);
  if (!saved) {
    await fresh();
    throw new Error(auditUnavailable);
  }
  return throwControlRefusal(saved);
}
