/** @file Check recorded routine definitions, controls and the evidence for each run. */
import { z } from 'zod';
import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { conversationProseSchema } from '@opencrane/events-conversations-prose';

/** Name the saved changes that routine writers and readers share. */
export const RoutineEventType = {
  /** A member saved the original routine and its owner. */
  Created: 'routine.created',
  /** A member changed the definition or schedule. */
  Updated: 'routine.updated',
  /** A manual request or loss of access paused further runs. */
  Paused: 'routine.paused',
  /** The owner resumed a paused routine. */
  Resumed: 'routine.resumed',
  /** The owner permanently ended the routine. */
  Retired: 'routine.retired',
  /** An administrator transferred a paused routine to another owner. */
  Reassigned: 'routine.reassigned',
  /** A worker claimed an occurrence for the recorded slot. */
  Due: 'routine.due',
  /** A clock change or overlap prevented a run for this slot. */
  OccurrenceSkipped: 'routine.occurrence_skipped',
  /** A period of downtime left a range of slots unclaimed. */
  OccurrencesMissed: 'routine.occurrences_missed',
  /** A worker admitted one sender attempt for the claimed occurrence. */
  ActivationAdmitted: 'routine.run_activation_admitted',
  /** A sender checked the company account before using its credential. */
  SendAuthorised: 'routine.run_send_authorised',
  /** The credential version and permissions matched at release. */
  SendReleaseAuthorised: 'routine.run_send_release_authorised',
  /** A stop was requested for this run. Termination still needs confirmation. */
  StopRequested: 'routine.run_stop_requested',
  /** A checked outcome released the occupied occurrence. */
  Finished: 'routine.run_finished',
} as const;

const id = z.string().min(1).max(300);
const revision = z.int().positive();
const instant = z.iso.datetime({ offset: true });
const localTime = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u);
const zone = z.string().min(1).max(100);
const reason = z.string().regex(/^[a-z][a-z0-9_]{1,63}$/u);
const daily = z.object({ frequency: z.literal('daily'), localTime, zone }).strict();
const weekly = daily.extend({ frequency: z.literal('weekly'), weekday: z.int().min(1).max(7) });
/** Validate a daily or weekly schedule in the selected time zone. */
export const routineScheduleSchema = z.discriminatedUnion('frequency', [daily, weekly]);
const slot = z.object({ localDate: z.iso.date(), localTime, zone, at: instant,
  offsetMinutes: z.int().min(-840).max(840) }).strict();
const reference = z.object({ eventId: id, position: revision }).strict();
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const companyTool = z.object({ name: id, revision: digest, schemaDigest: digest,
  destinationDigest: digest, policyRevision: revision,
  costCents: z.int().nonnegative().max(0) }).strict();

/** Read the routine identifier shared by current and legacy records. */
export const routineRecordIdentitySchema = z.object({ routineId: z.string().min(1),
  version: z.literal(1).optional() });

/** Check the owner, assistant, paying group, tool and instructions for future runs. */
export const routineDefinitionSchema = z.object({
  name: z.string().min(1).max(200), ownerId: id, ownerAdmissionId: id,
  assistantId: id, assistantKind: z.literal('team'), payingGroupId: id,
  assistantPayingGroupId: id, serverId: id.optional(), connectionId: id,
  connectionKind: z.literal('company'),
  profileId: id, profileRevision: revision, connectionRevision: revision,
  companyAccountId: id, scopes: z.array(id).max(32),
  tool: companyTool.optional(),
  instructions: conversationProseSchema,
  schedule: routineScheduleSchema,
}).strict().refine(hasAssistantPayer, 'The payer must equal the assistant payer');

type AssistantPayer = { payingGroupId: string; assistantPayingGroupId: string };

/** Prevent a saved routine from charging a group other than its assistant’s payer. */
function hasAssistantPayer(data: AssistantPayer)
{
  return data.payingGroupId === data.assistantPayingGroupId;
}
const identity = z.object({ version: z.literal(1), routineId: id,
  definitionRevision: revision, scheduleRevision: revision, controlRevision: revision }).strict();
/** Record a definition with its revisions, state and next slot. */
export const routineDefinitionEventSchema = identity.extend({ definition: routineDefinitionSchema,
  status: z.enum(['active', 'paused']), actorId: id, effectiveAt: instant,
  next: slot.nullable(), cursor: slot.nullable() });
/** Identify the change, its initiator and the run affected by it. */
export const routineControlSchema = identity.extend({ actorId: id,
  reason,
  source: z.enum(['owner', 'admin', 'access']), affectedRun: id.nullable(), next: slot.nullable(),
  cause: reference.optional() });
const run = { occurrenceId: id, rootId: id, conversationId: id, messageId: id, turnId: id };
/** Bind a claimed slot to its definition and the last time it may start. */
export const routineDueSchema = identity.extend({ ...run,
  source: z.enum(['scheduled', 'manual']), definition: routineDefinitionSchema,
  slot, firedAt: instant, startBy: instant });
/** Require an administrator and a replacement definition when ownership changes. */
export const routineReassignedSchema = routineControlSchema.extend({ source: z.literal('admin'),
  definition: routineDefinitionSchema });
/** Record a slot skipped because the clock changed or a previous run was active. */
export const routineSkippedSchema = identity.extend({ occurrenceId: id,
  localDate: z.iso.date(), localTime, zone,
  reason: z.enum(['dst', 'overlap']), cursor: slot.nullable(), next: slot.nullable() });
/** Describe the range of slots missed during downtime. */
export const routineMissedSchema = identity.extend({ firstLocalDate: z.iso.date(),
  lastLocalDate: z.iso.date(), count: revision, reason: z.literal('downtime'),
  cursor: slot.nullable(), next: slot.nullable() });
/** Bind the admitted sender attempt to a recorded occurrence. */
export const routineActivationSchema = identity.extend({ ...run, senderAttemptId: id,
  admission: reference });
/** Check which configuration and credential version permitted delivery. */
export const routineSendAuthorisationSchema = routineActivationSchema.extend({
  configurationDigest: digest, custodyRecordVersion: z.string().min(1),
});
/** Record who requested a stop for the selected run. */
export const routineStopSchema = routineControlSchema.extend({ ...run,
  source: z.enum(['owner', 'admin', 'approval', 'delivery']) });
/** Validate the recorded outcome and its evidence before releasing a run. */
export const routineFinishedSchema = identity.extend({ ...run,
  outcome: z.enum(['succeeded', 'failed', 'cancelled', 'interrupted']),
  reason, terminalEvidence: reference, resultReference: reference.optional(),
  heldCents: z.int().nonnegative().optional(),
  settledCents: z.int().nonnegative().optional() });

// Keep the old records exact so replay cannot guess a governed definition from cron text.
const legacyCreated = z.object({ routineId: z.string().min(1), assistantId: z.string().min(1),
  schedule: z.string().min(1), createdBy: z.string().min(1) }).strict();
const legacyUpdated = z.object({ routineId: z.string().min(1), schedule: z.string().min(1),
  updatedBy: z.string().min(1) }).strict();
const legacyPaused = z.object({ routineId: z.string().min(1), pausedBy: z.string().min(1) }).strict();
const legacyResumed = z.object({ routineId: z.string().min(1), resumedBy: z.string().min(1) }).strict();
const legacyRetired = z.object({ routineId: z.string().min(1), retiredBy: z.string().min(1) }).strict();
const legacyDue = z.object({ routineId: z.string().min(1), firedAt: instant }).strict();
/** Accept a complete creation record or the exact earlier schedule format during replay. */
export const routineCreatedSchema = z.union([routineDefinitionEventSchema, legacyCreated]);
/** Keep an earlier schedule edit distinct from a complete definition update. */
export const routineUpdatedSchema = z.union([routineDefinitionEventSchema, legacyUpdated]);
/** Read both current and earlier pause records during replay. */
export const routinePausedSchema = z.union([routineControlSchema, legacyPaused]);
const resumedControl = routineControlSchema.extend({ source: z.literal('owner') });
/** Require an owner for a current resume and retain earlier records for replay. */
export const routineResumedSchema = z.union([resumedControl, legacyResumed]);
/** Keep both retirement formats readable without inventing new permissions. */
export const routineRetiredSchema = z.union([routineControlSchema, legacyRetired]);
/** Read a claimed slot or an earlier due record that predates execution checks. */
export const routineDueDataSchema = z.union([routineDueSchema, legacyDue]);

const modernIdentity = z.object({ version: z.literal(1), routineId: id,
  actorId: id.optional(), definition: routineDefinitionSchema.optional(),
  source: z.string().optional(), cause: reference.optional() });
/** Reject a modern event if its stream, command or actor conflicts with the payload. */
export function checkRoutineEvent(event: EventEnvelope, context: z.RefinementCtx): void
{
  if (!event.type.startsWith('routine.')) {
    return;
  }
  const parsed = modernIdentity.safeParse(event.data);
  if (!parsed.success) {
    return;
  }
  const data = parsed.data;
  const actorId = data.actorId ?? EventSource.Server;
  const kind = actorId === EventSource.Server ? PrincipalKind.System : PrincipalKind.Human;
  let valid = event.subject === `routine-${data.routineId}` &&
    event.source === EventSource.Server && event.principal?.kind === kind &&
    event.principal.id === actorId && typeof event.commandId === 'string';
  valid = valid && validDefinitionOwner(event.type, data, actorId);
  valid = valid && validAccessCause(event.type, data);
  if (!valid) {
    context.addIssue({ code: 'custom', message: 'Routine record requires its bound server stream' });
  }
}

/** Require the person changing a definition to be its recorded owner. */
function validDefinitionOwner(type: string, data: z.infer<typeof modernIdentity>, actorId: string)
{
  if (type === RoutineEventType.Created || type === RoutineEventType.Updated) {
    return data.definition?.ownerId === actorId;
  }
  return true;
}

/** Accept a saved cause only for a system pause or a stop due to approval or delivery. */
function validAccessCause(type: string, data: z.infer<typeof modernIdentity>)
{
  if (data.source === 'approval' || data.source === 'delivery') {
    return type === RoutineEventType.StopRequested && data.actorId === EventSource.Server &&
      data.cause !== undefined;
  }
  if (data.source === 'access') {
    return type === RoutineEventType.Paused && data.actorId === EventSource.Server &&
      data.cause !== undefined;
  }
  return data.cause === undefined;
}
