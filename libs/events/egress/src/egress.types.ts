/** @file Describe a checked destination for the policy projection and its readers. */
import type { z } from 'zod';

import type { egressRuleSchema } from './egress.ts';

/** Describe one destination and the subject it applies to after validation. */
export type EgressRule = z.infer<typeof egressRuleSchema>;
