import { z } from 'zod';
import { recordIdSchema } from './ids.ts';

export const personalToolChoiceSchema = z.strictObject({
  toolName: z.string().min(1).max(200),
  mode: z.enum(['allow', 'ask', 'block']),
  expectedSequence: z.int().nonnegative(),
  commandId: z.uuid(),
});
const savedChoiceSchema = personalToolChoiceSchema.omit({ commandId: true });
export const personalToolChoiceDataSchema = savedChoiceSchema.extend({
  memberId: recordIdSchema, serverId: recordIdSchema,
});

export function effectiveToolMode(adminMode: 'allow' | 'ask' | 'block',
  personalMode?: 'allow' | 'ask' | 'block' | null): 'allow' | 'ask' | 'block' {
  if (adminMode === 'block' || personalMode === 'block') {
    return 'block';
  }
  if (adminMode === 'ask' || personalMode === 'ask') {
    return 'ask';
  }
  return 'allow';
}
