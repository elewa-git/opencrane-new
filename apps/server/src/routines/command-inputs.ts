/** @file Validate the routine revisions, claims and evidence supplied to Server commands. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { AssistantKind } from '@opencrane/events-agents/kinds';

const integer = z.int();
const revision = integer.positive();
const text = z.string();
const nonemptyText = text.min(1);
const eventId = nonemptyText.max(300);
const changeId = text.regex(/^[\w-]{1,200}:[\w-]{1,200}$/u);

const expected = {
  expectedPosition: integer.nonnegative(),
  expectedDefinitionRevision: revision,
  expectedScheduleRevision: revision,
  expectedControlRevision: revision,
};

/** Locate the saved event that proves a change in access or execution. */
export const evidenceReference = z.strictObject({ eventId, position: revision });

/** Match a pause or retirement to the revisions the caller saw. */
export const changeRoutineInput = z.strictObject({ changeId, routineId: recordIdSchema, ...expected });

/** Require a named successor as well as an unchanged routine. */
export const reassignRoutineInput = z.strictObject({
  changeId, routineId: recordIdSchema, ownerId: recordIdSchema, ...expected,
});

/** Match the owner’s request to the run that must stop. */
export const stopRoutineInput = z.strictObject({
  routineId: recordIdSchema, occurrenceId: recordIdSchema, changeId, ...expected,
});

/** Bind an internal pause or stop to the saved event that required it. */
export const restrictRoutineInput = z.strictObject({
  routineId: recordIdSchema,
  occurrenceId: recordIdSchema,
  ...expected,
  cause: evidenceReference,
});

/** Accept the longer occurrence and approval identifiers stored with a claim. */
export const claimId = text.regex(/^[\w-]{1,300}$/u);

/** Check the saved shared assistant and the group paying for its use. */
export const assistantSchema = z.object({ kind: z.literal(AssistantKind.Team), payingGroupId: text });

/** Read only a change to the assistant’s availability. */
export const settingsSchema = z.object({ active: z.optional(z.boolean()) });

/** Require the exact generation when matching a prepared Computer with a saved turn. */
export const readyComputer = z.object({ computerId: text, generation: revision });
