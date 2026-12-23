import type { z } from 'zod';
import type {
  memoryCorrectionResultSchema,
  memoryForgetResultSchema,
  memorySaveResultSchema,
} from './changes.ts';
import type { inputSchema } from './correct.ts';
import type { forgetInput } from './forget.ts';
import type { commandInput } from './save.ts';

export type MemorySaveCommand = z.infer<typeof commandInput>;
export type MemoryCorrectionCommand = z.infer<typeof inputSchema>;
export type MemoryForgetCommand = z.infer<typeof forgetInput>;

export type MemorySaveResult = z.infer<typeof memorySaveResultSchema>;
export type MemoryCorrectionResult = z.infer<typeof memoryCorrectionResultSchema>;
export type MemoryForgetResult = z.infer<typeof memoryForgetResultSchema>;
