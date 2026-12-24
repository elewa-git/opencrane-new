import { recordIdSchema as identifier } from '@opencrane/events-fields/ids';
import { z } from 'zod';

const forgetInput = z.strictObject({ commandId: identifier, expectedRevision: z.int().positive() });

export { forgetInput };
