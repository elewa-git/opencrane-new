/** @file Describe the settings a member sees and any limits on memory when opening chat. */
import type { z } from 'zod';

import type { chatContextSchema, memoryAdmissionSchema } from './context.ts';

/** Describe the checks that kept memory disabled for the current chat. */
export type MemoryAdmission = z.infer<typeof memoryAdmissionSchema>;

/** Describe the account choices and assistant available to the signed-in member. */
export type ChatContext = z.infer<typeof chatContextSchema>;
