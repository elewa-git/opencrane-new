/** @file Describe the personal choice a member can submit for the current tool server. */
import type { z } from 'zod';

import type { personalToolChoiceSchema, personalToolPermissionsSchema } from './tool-permissions.ts';

/** Describe a member’s choice without accepting a member or server id from the body. */
export type PersonalToolChoice = z.infer<typeof personalToolChoiceSchema>;

/** Describe one personal choice or an unset mode for a named tool. */
export type PersonalToolPermission = z.infer<typeof personalToolPermissionsSchema>['rows'][number];
