/** @file Describe the member's choice that an approval reader can recover from a saved event. */
import type { z } from 'zod';

import type { approvalDecidedDataSchema } from './approval-decision.ts';

/** Keep the reviewed choice available for typed replay and test examples. */
export type ApprovalDecidedData = z.infer<typeof approvalDecidedDataSchema>;
