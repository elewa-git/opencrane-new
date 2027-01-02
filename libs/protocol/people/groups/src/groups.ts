/** @file Check group members, access and the status of a change in the directory. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { hasNoNul } from '@opencrane/events-fields';
import { membershipSourceSchema } from '@opencrane/events-people-membership';
import {
  appendStatusSchema, projectionProgressSchema,
} from '@opencrane/protocol-record-receipts/progress';

/** Bound a group name after removing leading and trailing whitespace. */
export const maximumGroupNameLength = 200;
/** A group can grant resource use or permission to act for an assistant. */
const relations = ['use', 'acts_for'] as const;
/** Only the membership grant belongs in a group reply. */
const accessSource = 'group_membership';
/** Distinguish creating a group from changing its membership. */
export const GroupAction = {
  /** Create the new group identified in the body. */
  Create: 'create',
  /** Make the person a member. */
  Add: 'add',
  /** End the person's membership. */
  Remove: 'remove',
} as const;

const text = z.string();
const nonEmpty = text.min(1);
const integer = z.int();
const position = integer.nonnegative();

const grantSchema = z.object({
  resourceType: nonEmpty,
  resourceId: nonEmpty,
  relation: z.enum(relations),
});
const memberSchema = z.object({
  memberId: recordIdSchema,
  displayName: nonEmpty,
  membershipSource: membershipSourceSchema,
});
const access = z.object({
  source: z.literal(accessSource),
  conversationAccess: z.literal(false),
  personalMemoryAccess: z.literal(false),
  grants: z.array(grantSchema),
});

/** Keep each group's members and grants separate from access to private messages. */
export const groupRowSchema = z.object({
  groupId: recordIdSchema,
  name: nonEmpty,
  membershipSource: membershipSourceSchema,
  position,
  payingGroupId: recordIdSchema,
  members: z.array(memberSchema),
  access,
});

/** Read the list returned for either the directory or a single group. */
export const groupsResponseSchema = z.object({ rows: z.array(groupRowSchema) });

/** Identify the saved group change even while access is still updating. */
export const groupReceiptSchema = z.object({
  status: appendStatusSchema,
  groupId: recordIdSchema,
  sequence: position,
  changeId: nonEmpty,
});

/** Check directory and permission updates independently for the same change. */
export const groupChangeSchema = groupReceiptSchema.extend({
  projection: projectionProgressSchema,
});

const trimmed = text.trim();
const requiredName = trimmed.min(1);
const boundedName = requiredName.max(maximumGroupNameLength);

/** Accept only the new group identifier, name and original request identifier. */
export const createGroupCommandSchema = z.strictObject({
  commandId: recordIdSchema,
  groupId: recordIdSchema,
  name: boundedName.refine(hasNoNul),
});

/** Remove one member from the group named by the request path. */
export const removeMemberCommandSchema = z.strictObject({
  action: z.literal(GroupAction.Remove),
  commandId: recordIdSchema,
  memberId: recordIdSchema,
});

/** Add one member without allowing the body to replace the group in the path. */
export const addMemberCommandSchema = z.strictObject({
  action: z.literal(GroupAction.Add),
  commandId: recordIdSchema,
  memberId: recordIdSchema,
});
