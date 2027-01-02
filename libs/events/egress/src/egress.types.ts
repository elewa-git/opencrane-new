/** @file Describe outbound rules and safe refusal codes for checked HTTPS requests. */
import type { z } from 'zod';

import type { egressRuleSchema, RemoteRefusal } from './egress.ts';

/** Describe one destination and the subject it applies to after validation. */
export type EgressRule = z.infer<typeof egressRuleSchema>;

/** Restrict refused replies to recognised transport failures. */
export type RemoteRefusal = typeof RemoteRefusal[keyof typeof RemoteRefusal];
