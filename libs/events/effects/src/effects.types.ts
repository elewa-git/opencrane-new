/** @file Share the checked gateway receipt with the budget settlement code. */
import type { z } from 'zod';

import type { effectObservedDataSchema, effectUncertainDataSchema } from './effects.ts';
import type { gatewayUsageReport } from './gateway-usage.ts';

/** Carry provider counts or failure evidence for a single permit without a price or amount. */
export type GatewayUsageReport = z.infer<typeof gatewayUsageReport>;

/** Describe one completed call after the gateway report has passed validation. */
export type EffectObservedData = z.infer<typeof effectObservedDataSchema>;

/** Keep the reason a charge is uncertain alongside the Computer and its permit. */
export type EffectUncertainData = z.infer<typeof effectUncertainDataSchema>;
