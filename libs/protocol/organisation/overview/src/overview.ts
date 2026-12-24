/** @file Check the overview reply before Web shows tasks or offers organisation links. */

import { z } from 'zod';
import { memberRoleSchema } from '@opencrane/events-people-membership';
import {
  OverviewAction, OverviewPriority, OverviewSourceName, OverviewSourceStatus,
} from './overview-values.types.ts';

/** Validate the fields Web displays or uses to select a destination. */
const taskSchema = z.object({
  id: z.string(),
  source: z.enum(OverviewSourceName),
  priority: z.enum(OverviewPriority),
  eventAt: z.string().nullable(),
  action: z.enum(OverviewAction),
  href: z.string(),
  affectedPeople: z.string().optional(),
});

/** Leave date interpretation to the page so an invalid time cannot confirm a result. */
const sourceSchema = z.object({
  name: z.enum(OverviewSourceName),
  status: z.enum(OverviewSourceStatus),
  checkedAt: z.string(),
});

/** Treat a missing or malformed permission as unavailable without losing other valid flags. */
const readFlag = z.boolean().optional().catch(false);
const pageRead = z.object({ read: readFlag }).optional().catch(undefined);
const routineRead = z.object({ readOwn: readFlag }).optional().catch(undefined);

/** Check only the permissions used by the menu. Management rights never imply read access. */
const menuPermissions = z.object({
  people: pageRead,
  providers: pageRead,
  spending: pageRead,
  integrations: pageRead,
  routines: routineRead,
  changeHistory: pageRead,
});

/** Keep an unrecognised viewer out of the administrator menu. */
const suppliedRole = memberRoleSchema.optional();
const recognisedRole = suppliedRole.catch(undefined);
const viewer = z.object({ role: recognisedRole });

/** Require both menu fields, even when a reply carries no permitted destinations. */
export const overviewReplySchema = z.object({
  rows: z.array(taskSchema),
  next: z.string().nullable(),
  allClear: z.boolean().optional(),
  sources: z.array(sourceSchema),
  viewer: viewer.nullable(),
  capabilities: menuPermissions.nullable(),
});
