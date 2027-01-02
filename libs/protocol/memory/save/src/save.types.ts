/** @file Give the Web draft and the Memory service the same checked command. */
import type { z } from 'zod';
import type { commandInput } from './save.ts';

/** Record a new fact for the selected collection. */
export type MemorySaveCommand = z.infer<typeof commandInput>;
