/** @file Share the rule for offering organisation setup links in chat and the main menu. */

import type { OverviewReply } from '@opencrane/protocol-organisation-overview/types';
import { memberStateSchema } from '@opencrane/protocol-people-updates';

/** Offer organisation navigation only to an owner or administrator. */
export function isOwnerOrAdmin(role: NonNullable<OverviewReply['viewer']>['role']): boolean
{
  const roles = memberStateSchema.shape.role.enum;
  return role === roles.owner || role === roles.admin;
}
