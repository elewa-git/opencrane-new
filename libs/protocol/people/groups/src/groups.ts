/** @file Check group members, access and the status of a change in the directory. */
import { recordIdSchema } from '@opencrane/events/ids';
import { z } from 'zod';

const id = recordIdSchema;
/** Reject names that cannot be saved as text. */
function hasNoNul(value: string): boolean {
  return !value.includes('\0');
}
const grantSchema = z.object({
  resourceType: z.string().min(1),
  resourceId: z.string().min(1),
  relation: z.enum(['use', 'acts_for']),
});
const memberSchema = z.object({
  memberId: id,
  displayName: z.string().min(1),
  membershipSource: z.enum(['local', 'identity_provider']),
});
/** Keep each group’s members and grants separate from access to private messages. */
export const groupRowSchema = z.object({
  groupId: id,
  name: z.string().min(1),
  membershipSource: z.enum(['local', 'identity_provider']),
  position: z.int().nonnegative(),
  payingGroupId: id,
  members: z.array(memberSchema),
  access: z.object({
    source: z.literal('group_membership'),
    // Refuse rows that claim group membership can reveal private conversations or memory.
    conversationAccess: z.literal(false),
    personalMemoryAccess: z.literal(false),
    grants: z.array(grantSchema),
  }),
});
/** Read the list returned for either the directory or a single group. */
export const groupsResponseSchema = z.object({ rows: z.array(groupRowSchema) });
/** Identify the saved group change even while access is still updating. */
export const groupReceiptSchema = z.object({
  status: z.literal('appended'),
  groupId: id,
  sequence: z.int().nonnegative(),
  changeId: z.string().min(1),
});
/** Check directory and permission updates independently for the same change. */
export const groupChangeSchema = groupReceiptSchema.extend({
  projection: z.object({
    content: z.enum(['current', 'applying']),
    iam: z.enum(['current', 'applying']),
  }),
});
/** Accept only the new group identifier, name and original request identifier. */
export const createGroupCommandSchema = z.object({
  commandId: id,
  groupId: id,
  name: z.string().trim().min(1).max(200).refine(hasNoNul),
}).strict();
/** Remove one member from the group named by the request path. */
export const removeMemberCommandSchema = z.object({
  action: z.literal('remove'),
  commandId: id,
  memberId: id,
}).strict();
/** Add one member without allowing the body to replace the group in the path. */
export const addMemberCommandSchema = z.object({
  action: z.literal('add'),
  commandId: id,
  memberId: id,
}).strict();
/** Describe one checked group and the access it explains. */
export type GroupRow = z.infer<typeof groupRowSchema>;
