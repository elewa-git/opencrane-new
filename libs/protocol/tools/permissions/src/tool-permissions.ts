/** @file Check a member’s tool choice and the list of their saved choices on one server. */
import { z } from 'zod';

import { personalToolChoiceFieldsSchema } from '@opencrane/events-tools-permissions';

/** Check the command id and the reviewed position without accepting a member or server id. */
export const personalToolChoiceSchema = personalToolChoiceFieldsSchema.extend({
  commandId: z.uuid(),
});

const fields = personalToolChoiceFieldsSchema.shape;
const permissionSchema = z.strictObject({
  toolName: fields.toolName,
  mode: fields.mode.nullable(),
  sequence: fields.expectedSequence,
});

/** Check the member’s saved choices and the sequence for each later change. */
export const personalToolPermissionsSchema = z.strictObject({ rows: z.array(permissionSchema) });
/** Describe one personal choice or an unset mode for a named tool. */
export type PersonalToolPermission = z.infer<typeof permissionSchema>;
