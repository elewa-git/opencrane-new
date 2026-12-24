/** @file Describe the saved assistant fields used to identify a session owner and payer. */
import type { z } from 'zod';

import type { sessionAssistantSchema } from './assistant.ts';

/** Describe the assistant identity a session reader needs from a saved creation record. */
export type SessionAssistant = z.infer<typeof sessionAssistantSchema>;
