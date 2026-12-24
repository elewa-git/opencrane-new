/** @file Share the rule for offering organisation setup links in chat and the main menu. */

import { type OverviewReply } from '@opencrane/protocol-organisation-overview/types';
import { memberHeaderSchema } from '@opencrane/protocol-people-members';

/** Offer organisation navigation only to an owner or administrator. */
export function isOwnerOrAdmin(role: NonNullable<OverviewReply['viewer']>['role']): boolean
{
  const roles = memberHeaderSchema.shape.role.enum;
  return role === roles.owner || role === roles.admin;
}
