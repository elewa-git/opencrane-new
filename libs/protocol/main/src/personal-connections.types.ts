import type { z } from 'zod';
import type { personalProfileDetailSchema, personalProfileListSchema } from './personal-connections.ts';

/** A single checked account with only the fields available for review. */
export type PersonalProfileDetail = z.infer<typeof personalProfileDetailSchema>;

/** A personal profile in a list, including the last confirmed account selection. */
export type PersonalProfileRow = z.infer<typeof personalProfileListSchema>['rows'][number];
