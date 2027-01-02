/** @file Describe the built-in Memory operations that a turn can offer. */
import type {
  correctTool, forgetTool, memoryRecallTool as recallTool, rememberTool,
} from '@opencrane/events-memory-catalogue';

/** One of the fixed operations to recall, save, correct or forget a fact. */
export type MemoryTool = typeof recallTool | typeof rememberTool | typeof correctTool | typeof forgetTool;
