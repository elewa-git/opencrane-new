/** @file Derive Memory change inputs from the same validators Server uses. */
import type { z } from 'zod';
import type { memoryChangeTargetSchema } from './changes.ts';
import type { inputSchema, memoryAgentCorrectionCommandSchema } from './correct.ts';
import type { forgetInput } from './forget.ts';
import type { commandInput } from '@opencrane/protocol-memory-save';

/** Record a new fact for the selected collection. */
export type MemorySaveCommand = z.infer<typeof commandInput>;
/** Identify the scope and fact whose access Server must check. */
export type MemoryChangeTarget = z.infer<typeof memoryChangeTargetSchema>;
/** Require the references an assistant used in preparing its correction. */
export type MemoryAgentCorrectionCommand = z.infer<typeof memoryAgentCorrectionCommandSchema>;
/** Change the reviewed revision without accepting fields reserved for assistants. */
export type MemoryCorrectionCommand = z.infer<typeof inputSchema>;
/** Name the command and expected revision before requesting removal. */
export type MemoryForgetCommand = z.infer<typeof forgetInput>;
