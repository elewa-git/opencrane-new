import { z } from 'zod';
import { personalToolChoiceSchema } from '@opencrane/events';
export { personalToolChoiceSchema };
export { appendReceiptSchema as personalToolChoiceReceiptSchema } from './append-receipt.ts';

const choiceFields = personalToolChoiceSchema.pick({ toolName: true, mode: true });
const permissionSchema = choiceFields.extend({
  mode: personalToolChoiceSchema.shape.mode.nullable(),
  sequence: z.int().nonnegative(),
});
export const personalToolPermissionsSchema = z.strictObject({ rows: z.array(permissionSchema) });
export type PersonalToolPermission = z.infer<typeof permissionSchema>;
