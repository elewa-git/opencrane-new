/** @file Describe the reply sent to a directory subscriber after Server checks access. */
import type { z } from 'zod';

import type { realtimeMessageSchema } from './realtime.ts';

/** Describe a checked reply including its position and projection generation. */
export type RealtimeMessage = z.infer<typeof realtimeMessageSchema>;
