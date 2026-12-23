import { z } from 'zod';
import { personalToolChoiceSchema } from '@opencrane/events';
export { personalToolChoiceSchema };
export const personalToolChoiceReceiptSchema = z.object({
  status: z.literal('appended'), sequence: z.int().positive(),
});

const choiceFields = personalToolChoiceSchema.pick({ toolName: true, mode: true });
const permissionSchema = choiceFields.extend({
  mode: personalToolChoiceSchema.shape.mode.nullable(),
  sequence: z.int().nonnegative(),
});
export const personalToolPermissionsSchema = z.strictObject({ rows: z.array(permissionSchema) });
export type PersonalToolPermission = z.infer<typeof permissionSchema>;
