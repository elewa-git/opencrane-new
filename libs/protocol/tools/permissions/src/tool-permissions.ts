/** @file Check a member’s tool choice and the list of their saved choices on one server. */
import { z } from 'zod';
import { personalToolChoiceSchema } from '@opencrane/events-tools-permissions';
export { personalToolChoiceSchema };

const choiceFields = personalToolChoiceSchema.pick({ toolName: true, mode: true });
const permissionSchema = choiceFields.extend({
  mode: personalToolChoiceSchema.shape.mode.nullable(),
  sequence: z.int().nonnegative(),
});
/** Check the member’s saved choices and the sequence for each later change. */
export const personalToolPermissionsSchema = z.strictObject({ rows: z.array(permissionSchema) });
/** Describe one personal choice or an unset mode for a named tool. */
export type PersonalToolPermission = z.infer<typeof permissionSchema>;
