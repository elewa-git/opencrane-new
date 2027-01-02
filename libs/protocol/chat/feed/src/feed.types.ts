/** @file Describe a row and the computer status used in chat history and live updates. */
import type { z } from 'zod';

import type { chatRowSchema, computerStateSchema } from './feed.ts';

/** Describe the computer state shown beside an open conversation. */
export type ComputerState = z.infer<typeof computerStateSchema>;

/** Describe one displayable event in a chat page or live update. */
export type ChatRow = z.infer<typeof chatRowSchema>;
