/** @file Describe the data that readers receive after checking a posted message. */
import type { z } from 'zod';
import type { messagePostedDataSchema } from './messages.ts';

/** Describe the saved message that readers can use after validation. */
export type MessagePostedData = z.infer<typeof messagePostedDataSchema>;
