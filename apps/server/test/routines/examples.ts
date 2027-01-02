/** @file Keep routine management examples separate from production decisions. */

import { z } from 'zod';

import { savedEventFields } from '@opencrane/events-envelope/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';

/** Keep the expected routine event names independent of the running service. */
export const RoutineRecord = {
  /** Claim a scheduled occurrence. */
  Due: 'routine.due',
  /** Prevent new runs until the owner resumes the routine. */
  Paused: 'routine.paused',
  /** End the routine permanently. */
  Retired: 'routine.retired',
  /** Give ownership to another member. */
  Reassigned: 'routine.reassigned',
  /** Register the initial schedule, owner and tool. */
  Created: 'routine.created',
  /** Replace the schedule or definition. */
  Updated: 'routine.updated',
  /** Record a terminal result after settlement. */
  Finished: 'routine.run_finished',
  /** Record what happened to a tool request. */
  Dispatch: 'tool.dispatch_recorded',
} as const;

/** Check the public reply and saved facts against the expected wire values. */
export const RoutineExample = {
  /** Start with a routine that can be paused or retired. */
  Active: 'active',
  /** Keep the recorded schedule after a pause. */
  Paused: 'paused',
  /** Expect no further slot after retirement. */
  Retired: 'retired',
  /** Record a change initiated by Server. */
  System: 'system',
  /** Identify a request from a signed-in member. */
  Human: 'human',
  /** Identify an explicit request by the owner. */
  OwnerRequested: 'owner_requested',
  /** Identify an administrator’s request. */
  AdminRequested: 'admin_requested',
  /** Explain an automatic pause after loss of membership. */
  OwnerRemoved: 'owner_removed',
  /** Acknowledge that the intended change was saved. */
  Confirmed: 'confirmed',
  /** Ask for the first page again after the supplied token no longer matches the view. */
  Restart: 'restart',
  /** Identify the occupied slot in the original claim. */
  Occurrence: 'occurrence',
  /** Supply an identity that differs from the saved record. */
  Other: 'other',
  /** Use the test organisation for local requests. */
  Silo: 'test',
  /** Follow the saved orders routine. */
  RoutineStream: 'routine-orders',
  /** Watch for a change in the owner’s membership. */
  MemberStream: 'member-alice',
  /** Read the organisation’s current administrators. */
  OwnershipStream: 'ownership-test',
  /** Use the assistant that the order check belongs to. */
  AssistantId: 'sales-assistant',
  /** Attribute automatic pauses to Server. */
  Server: 'opencrane-server',
  /** Expect no action while the feature is off. */
  Disabled: 'disabled',
  /** Refuse further work after an assistant is deactivated. */
  Inactive: 'assistant_inactive',
  /** Refuse new reservations against a stopped routine. */
  Stopped: 'routine_stop',
  /** Confirm that the final amount has been recorded. */
  Settled: 'settled',
  /** Identify the provider receipt supporting the settled amount. */
  Receipt: 'provider_receipt',
} as const;

/** Name the change each test introduces before the next command or replay. */
export const RefusalCase = {
  /** Use the owner without administrator access. */
  OrdinaryOwner: 'ordinary owner',
  /** Use another active member. */
  OrdinaryMember: 'ordinary member',
  /** End the requester’s membership. */
  Removed: 'removed',
  /** Remove the requester’s administrator role. */
  Demoted: 'demoted',
  /** Remove proof that the role change was saved. */
  MissingRoleReceipt: 'missing role receipt',
  /** Remove proof that the routine command was saved. */
  MissingRoutineReceipt: 'missing routine receipt',
  /** Let the write check expire. */
  Expired: 'expired',
  /** Delay the history read before admission. */
  SlowHistory: 'slow history',
  /** Change the owner of the routine. */
  Owner: 'owner',
  /** Change the saved revision before writing. */
  Revision: 'revision',
  /** Use another member’s removal as the cause. */
  Member: 'member',
  /** Change the expected stream position. */
  Position: 'position',
  /** Change the referenced event identifier. */
  Id: 'id',
  /** Remove the routine owner before the command. */
  RemovedOwner: 'removed owner',
  /** Fail an access lookup. */
  Outage: 'outage',
  /** Make identity and access checks unavailable. */
  AccessOutage: 'IAM outage',
  /** Use evidence from an earlier membership. */
  OlderAdmission: 'older admission',
  /** Provide a cause for a member outside the routine. */
  ForeignMember: 'foreign member',
  /** Provide a cause from another organisation. */
  ForeignSilo: 'foreign silo',
  /** Retry without a matching receipt. */
  MissingReceipt: 'missing receipt',
  /** Pass the deadline before publishing. */
  Expiry: 'expiry',
  /** Remove the owner during the operation. */
  Removal: 'removal',
  /** Transfer ownership during the operation. */
  Reassignment: 'reassignment',
  /** Test a cause belonging to a different assistant. */
  Assistant: 'assistant',
  /** Test a cause belonging to a different installation. */
  SiloField: 'silo',
  /** Supply a cause that predates the current occurrence. */
  TooEarly: 'before due',
} as const;

/** Read a checked example before changing the fields relevant to the test. */
export function routineFields(type: string)
{
  const definition = getEventDefinition(type);
  if (!definition)
    throw new Error('Missing Routine event example');
  return savedEventFields.parse(definition.example);
}

/** Permit only the restart status in a rejected page, with no rows or saved positions. */
export const restartReply = z.strictObject({ status: z.literal(RoutineExample.Restart) });
