/** @file Read the public fields of one routine without revealing its instructions. */
import { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { routineControlSchema } from '@opencrane/events-routines-records';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';

const id = z.string().min(1).max(300);
const revision = z.int().positive();
/** Describe the routine metadata a permitted member may see while execution is off. */
export const routineMetadataSchema = z.object({
  routineId: id, name: z.string().min(1).max(200), ownerId: id,
  assistantId: id, payingGroupId: id, status: z.enum(['active', 'paused', 'retired']),
  definitionRevision: revision, scheduleRevision: revision, controlRevision: revision,
  next: routineControlSchema.shape.next, executionAvailable: z.literal(false),
}).strict();

/** Check the member’s current access before returning the saved definition’s public fields. */
export async function readRoutineMetadata(store: EventStore, binding: Binding,
  memberId: string, routineId: string) {
  const auth = memberAuthorisation(binding, store);
  const saved = await auth.loadRoutineAccess(memberId, routineId);
  const permission = await saved.check('read_metadata');
  if (permission.status === 'unavailable') {
    throw new Error('Routine metadata unavailable');
  }
  if (!permission.allowed) {
    throw new MemberAccessRefused('Routine metadata refused');
  }
  const state = saved.state;
  const record = state?.definition;
  if (!state || !record) {
    throw new Error('Routine metadata unavailable');
  }
  const definition = record.definition;
  // Select public facts explicitly; keep the private instructions and run links out.
  const metadata = { routineId: state.routineId, name: definition.name,
    ownerId: definition.ownerId, assistantId: definition.assistantId,
    payingGroupId: definition.payingGroupId, status: state.status,
    definitionRevision: record.definitionRevision, scheduleRevision: record.scheduleRevision,
    controlRevision: record.controlRevision, next: record.next, executionAvailable: false };
  return routineMetadataSchema.parse(metadata);
}
