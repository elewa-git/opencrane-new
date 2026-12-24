import type { z } from 'zod';
import type {
  memoryChangeTargetSchema,
  memoryCorrectionResultSchema,
  memoryForgetResultSchema,
  memorySaveResultSchema,
} from './changes.ts';
import type { inputSchema, memoryAgentCorrectionCommandSchema } from './correct.ts';
import type { forgetInput } from './forget.ts';
import type { commandInput } from './save.ts';

export type MemorySaveCommand = z.infer<typeof commandInput>;
export type MemoryChangeTarget = z.infer<typeof memoryChangeTargetSchema>;
export type MemoryAgentCorrectionCommand = z.infer<typeof memoryAgentCorrectionCommandSchema>;
export type MemoryCorrectionCommand = z.infer<typeof inputSchema>;
export type MemoryForgetCommand = z.infer<typeof forgetInput>;

export type MemorySaveResult = z.infer<typeof memorySaveResultSchema>;
export type MemoryCorrectionResult = z.infer<typeof memoryCorrectionResultSchema>;
export type MemoryForgetResult = z.infer<typeof memoryForgetResultSchema>;
