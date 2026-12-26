import type { MemoryContextRecord } from '@opencrane/events/memory-context';

/** Identify one reply, including the computer and private input generations. */
export type ReplyIdentity = Pick<MemoryContextRecord,
  'conversationId' | 'turnId' | 'threadId' | 'generation' | 'inputGeneration'>;
