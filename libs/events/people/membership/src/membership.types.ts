/** @file Describe the accepted invitation read from a member's history. */
import type { z } from 'zod';

import type { memberJoinedDataSchema } from './membership.ts';

/** Describe the fields available after a saved acceptance passes validation. */
export type MemberJoinedData = z.infer<typeof memberJoinedDataSchema>;
