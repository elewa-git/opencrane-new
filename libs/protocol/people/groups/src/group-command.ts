/** @file Check which parts of a group change come from the request path and from its body. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

import {
  GroupAction, addMemberCommandSchema, createGroupCommandSchema, removeMemberCommandSchema,
} from './groups.ts';

const create = createGroupCommandSchema.extend({ action: z.literal(GroupAction.Create) });
const target = { groupId: recordIdSchema };
const add = addMemberCommandSchema.extend(target);
const remove = removeMemberCommandSchema.extend(target);

/** Require a complete, strict command before People checks the actor and saved history. */
export const groupCommandSchema = z.discriminatedUnion('action', [create, add, remove]);

const changes = z.discriminatedUnion('action', [addMemberCommandSchema, removeMemberCommandSchema]);

/** Only the route without a group identifier can create a new group. */
function createCommand(
  body: z.output<typeof createGroupCommandSchema>,
): z.output<typeof groupCommandSchema>
{
  return { ...body, action: GroupAction.Create };
}

const creation = createGroupCommandSchema.transform(createCommand);

/** Select the strict body check for this path before reading fields from the request. */
export function groupRequestSchema(groupId?: string)
{
  if (groupId === undefined)
    return creation;
  const targetId = recordIdSchema.parse(groupId);

  /** Use the group in the path for either membership change. */
  function membership(body: z.output<typeof changes>): z.output<typeof groupCommandSchema>
  {
    return { ...body, groupId: targetId };
  }
  return changes.transform(membership);
}
