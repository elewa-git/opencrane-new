/** @file Describe which private reply a live reader is asking for. */
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';

/** Identify one reply, including the computer and private input generations. */
export type ReplyIdentity = Pick<MemoryContextRecord,
  'conversationId' | 'turnId' | 'threadId' | 'generation' | 'inputGeneration'>;
